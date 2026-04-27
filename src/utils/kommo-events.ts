import type { ChatSession, Message } from "@/types";
import type { KommoWebhookEventRow } from "@/src/services/supabase-persistence";

const SYSTEM_LINE_PATTERNS = [
  /^conversa/i,
  /^№\s*/i,
  /^carregar mais$/i,
  /^busca e filtro$/i,
  /^expandir$/i,
  /^resumir$/i,
  /^fechar conversa$/i,
  /^participantes:/i,
  /^nenhuma tarefa planejada/i,
  /^movido para:/i,
  /^campo alterado:/i,
  /^usu[aá]rio respons[aá]vel foi alterado:/i,
  /^download$/i,
  /^ler$/i,
  /^fixar$/i,
  /^excluir$/i,
  /^editar$/i,
  /^entregue$/i,
  /^de:\s/i,
  /^para:\s/i,
  /^mais \d+ do \d+/i,
  /^compartilhar acesso$/i,
];

const cleanLine = (line: string) =>
  line
    .replace(/\u00a0/g, " ")
    .replace(/\u200b/g, "")
    .trim();

const isSystemLine = (line: string) => {
  if (!line) return true;
  return SYSTEM_LINE_PATTERNS.some((rx) => rx.test(line));
};

const isDateTimeLine = (line: string) =>
  /^(Hoje|Ontem|\d{2}\/\d{2}\/\d{4})\s+\d{2}:\d{2}$/.test(line);

const parseDateTimeToMs = (line: string, fallbackIso: string): number => {
  const m = line.match(/^(Hoje|Ontem|\d{2}\/\d{2}\/\d{4})\s+(\d{2}):(\d{2})$/);
  if (!m) return new Date(fallbackIso).getTime();
  const dayToken = m[1];
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  const base = new Date();
  if (dayToken === "Ontem") {
    base.setDate(base.getDate() - 1);
  } else if (dayToken !== "Hoje") {
    const [dd, mo, yy] = dayToken.split("/").map(Number);
    base.setFullYear(yy, mo - 1, dd);
  }
  base.setHours(hh, mm, 0, 0);
  return base.getTime();
};

const parseBody = (rawBody: unknown): { leadId: string; historicoBruto: string } | null => {
  const bodyObj =
    typeof rawBody === "string"
      ? (() => {
          try {
            return JSON.parse(rawBody) as Record<string, unknown>;
          } catch {
            return null;
          }
        })()
      : rawBody && typeof rawBody === "object"
        ? (rawBody as Record<string, unknown>)
        : null;

  if (!bodyObj) return null;
  const leadIdRaw = bodyObj.lead_id ?? bodyObj.leadId ?? bodyObj.id;
  const historicoRaw = bodyObj.historico_bruto ?? bodyObj.history ?? bodyObj.payload;
  const leadId = String(leadIdRaw ?? "").trim();
  const historicoBruto = String(historicoRaw ?? "").trim();
  if (!leadId || !historicoBruto) return null;
  return { leadId, historicoBruto };
};

const parseHistoricoMessages = (
  eventId: string,
  historicoBruto: string,
  receivedAt: string,
): Message[] => {
  const lines = historicoBruto
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line.length > 0);

  const out: Message[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!isDateTimeLine(line)) {
      i++;
      continue;
    }

    const rawTs = parseDateTimeToMs(line, receivedAt);
    let j = i + 1;
    while (j < lines.length && !lines[j]) j++;

    const senderLabel = lines[j] || "Contato";
    const senderLine = cleanLine(senderLabel);
    const deliveredLine = cleanLine(lines[j + 1] || "");
    const delivered = deliveredLine.toLowerCase() === "entregue";
    const sender =
      delivered || /salesbot|robot|n8n|clawbot|administrador/i.test(senderLine)
        ? "agent"
        : "client";

    j += delivered ? 2 : 1;
    const textLines: string[] = [];
    while (j < lines.length && !isDateTimeLine(lines[j])) {
      const current = cleanLine(lines[j]);
      if (!isSystemLine(current)) {
        textLines.push(current);
      }
      j++;
    }

    const text = textLines.join("\n").trim();
    if (text) {
      out.push({
        id: `${eventId}-${out.length}`,
        sender,
        text,
        timestamp: new Date(rawTs).toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        rawTimestamp: rawTs,
        contactName: senderLine || "Contato",
      });
    }

    i = j;
  }

  if (out.length > 0) {
    return out.sort((a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0));
  }

  // Fallback: se não conseguir extrair bolhas, expõe o payload cru em 1 mensagem.
  return [
    {
      id: `${eventId}-raw`,
      sender: "client",
      text: historicoBruto.slice(0, 5000),
      timestamp: new Date(receivedAt).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      rawTimestamp: new Date(receivedAt).getTime(),
      contactName: "Lead Kommo",
    },
  ];
};

const mergeMessages = (base: Message[], incoming: Message[]): Message[] => {
  const key = (m: Message) => `${m.sender}|${m.rawTimestamp || 0}|${m.text}`;
  const map = new Map<string, Message>();
  for (const msg of [...base, ...incoming]) {
    map.set(key(msg), msg);
  }
  return Array.from(map.values()).sort(
    (a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0),
  );
};

export const buildKommoSessionsFromEvents = (
  events: KommoWebhookEventRow[],
): ChatSession[] => {
  const byLead = new Map<string, ChatSession>();

  for (const event of events) {
    const parsed = parseBody(event.body);
    if (!parsed) continue;
    const { leadId, historicoBruto } = parsed;
    const messages = parseHistoricoMessages(event.id, historicoBruto, event.received_at);
    const sessionId = `kommo-${leadId}`;
    const existing = byLead.get(sessionId);

    if (!existing) {
      const merged = mergeMessages([], messages);
      const last = merged[merged.length - 1];
      byLead.set(sessionId, {
        id: sessionId,
        contactName: `Lead ${leadId}`,
        lastMessage: last?.text ?? "",
        timestamp: last
          ? new Date(last.rawTimestamp || Date.now()).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "",
        lastMessageTimestamp: last?.rawTimestamp ?? new Date(event.received_at).getTime(),
        messages: merged,
        analysisHistory: [],
        heatmapHistory: [],
        contactJid: `kommo:${leadId}`,
        profilePicture: undefined,
      });
      continue;
    }

    const merged = mergeMessages(existing.messages, messages);
    const last = merged[merged.length - 1];
    byLead.set(sessionId, {
      ...existing,
      messages: merged,
      lastMessage: last?.text ?? existing.lastMessage,
      timestamp: last
        ? new Date(last.rawTimestamp || Date.now()).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          })
        : existing.timestamp,
      lastMessageTimestamp: last?.rawTimestamp ?? existing.lastMessageTimestamp,
    });
  }

  return Array.from(byLead.values()).sort(
    (a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0),
  );
};
