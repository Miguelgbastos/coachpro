/**
 * Histórico de chat por lead: Chats API (Amojo) + fallback eventos v4.
 * @see https://developers.kommo.com/reference/chat-history
 * @see https://developers.kommo.com/reference/events-list
 * @see https://developers.kommo.com/reference/events-filtration
 */
import { getKommoConfig } from "./kommo-api.js";
import {
  fetchAmojoChatHistoryAll,
  getAmojoChatConfigFromEnv,
} from "./kommo-amojo-chat.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";
import { findKommoChatIdForLead } from "./kommo-lead-talks.js";
import { supabaseAdmin } from "./supabase-admin.js";

export type KommoParsedChatLine = {
  eventId: string;
  text: string;
  rawTs: number;
  sender: "client" | "agent";
};

const isLikelyUuid = (s: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    s.trim(),
  );

/**
 * A documentação Kommo mostra só `message.id` em value_after para chat;
 * algumas contas podem devolver texto aninhado — percorremos a árvore.
 */
const collectHumanTextFromTree = (node: unknown, depth = 0): string => {
  if (depth > 14) return "";
  if (typeof node === "string") {
    const t = node.trim();
    if (t.length === 0 || isLikelyUuid(t)) return "";
    return t;
  }
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) {
    for (const el of node) {
      const t = collectHumanTextFromTree(el, depth + 1);
      if (t) return t;
    }
    return "";
  }
  const o = node as Record<string, unknown>;
  for (const key of ["text", "body", "caption"]) {
    const v = o[key];
    if (typeof v === "string") {
      const t = v.trim();
      if (t.length > 0 && !isLikelyUuid(t)) return t;
    }
  }
  for (const v of Object.values(o)) {
    const t = collectHumanTextFromTree(v, depth + 1);
    if (t) return t;
  }
  return "";
};

const extractChatTextFromEvent = (ev: Record<string, unknown>): string => {
  const va = ev.value_after;
  if (!Array.isArray(va) || va.length === 0) return "";

  for (const block of va) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;

    if (typeof b.text === "string" && b.text.trim()) {
      return b.text.trim();
    }

    const tryMsg = (m: unknown): string => {
      if (!m || typeof m !== "object") return "";
      const msg = m as Record<string, unknown>;
      if (typeof msg.text === "string" && msg.text.trim()) return msg.text.trim();
      const content = msg.content;
      if (content && typeof content === "object") {
        const t = (content as Record<string, unknown>).text;
        if (typeof t === "string" && t.trim()) return t.trim();
      }
      return "";
    };

    const t1 = tryMsg(b.message);
    if (t1) return t1;
    const t2 = tryMsg(b.chat_message);
    if (t2) return t2;
    const t3 = tryMsg(b.leads_message);
    if (t3) return t3;

    const note = b.note as Record<string, unknown> | undefined;
    if (note && typeof note.text === "string" && note.text.trim()) return note.text.trim();
  }

  const deep = collectHumanTextFromTree(va);
  return deep || "";
};

const FETCH_TIMEOUT_MS = Math.min(
  Math.max(Number(process.env.KOMMO_FETCH_TIMEOUT_MS ?? 120_000) || 120_000, 10_000),
  600_000,
);

type KommoEventsPayload = {
  _embedded?: { events?: Record<string, unknown>[] };
};

const parseKommoEventsResponseBody = (
  raw: string,
  context: { leadId: number; page: number },
):
  | { ok: true; data: KommoEventsPayload }
  | { ok: false; error: string } => {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, data: { _embedded: { events: [] } } };
  }
  try {
    const data = JSON.parse(trimmed) as unknown;
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      console.warn(
        `[kommo-lead-chat-events] events JSON não é objeto (lead=${context.leadId} page=${context.page})`,
        trimmed.slice(0, 500),
      );
      return {
        ok: false,
        error: "Resposta events: JSON não é um objecto.",
      };
    }
    return { ok: true, data: data as KommoEventsPayload };
  } catch {
    console.warn(
      `[kommo-lead-chat-events] events JSON inválido (lead=${context.leadId} page=${context.page}):`,
      trimmed.slice(0, 500),
    );
    return {
      ok: false,
      error: `Resposta events não é JSON válido. Pré-visualização: ${trimmed.slice(0, 160)}`,
    };
  }
};

/**
 * Eventos incoming/outgoing_chat_message (texto costuma faltar — só id da mensagem).
 */
const fetchKommoChatLinesFromEvents = async (
  leadId: number,
): Promise<{ ok: boolean; lines: KommoParsedChatLine[]; error?: string }> => {
  const config = getKommoConfig();
  if (!config) {
    return {
      ok: false,
      lines: [],
      error:
        "Kommo API não configurada no servidor (KOMMO_BEARER_TOKEN + KOMMO_SUBDOMAIN).",
    };
  }

  const lines: KommoParsedChatLine[] = [];
  const seen = new Set<string>();
  let page = 1;
  const limit = 250;
  const maxPages = 40;

  while (page <= maxPages) {
    const url = new URL(`${config.baseUrl}/api/v4/events`);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("page", String(page));
    url.searchParams.set("filter[entity]", "lead");
    url.searchParams.set("filter[entity_id]", String(leadId));
    url.searchParams.set(
      "filter[type]",
      "incoming_chat_message,outgoing_chat_message",
    );

    let res: Response;
    try {
      const signal =
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
          : undefined;
      res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.bearerToken}`,
          Accept: "application/hal+json, application/json",
        },
        ...(signal ? { signal } : {}),
      });
    } catch (e) {
      return {
        ok: false,
        lines,
        error: describeNodeFetchError(e),
      };
    }

    if (!res.ok) {
      const txt = await res.text();
      return {
        ok: false,
        lines,
        error: `Kommo events ${res.status}: ${txt.slice(0, 400)}`,
      };
    }

    const rawBody = await res.text();
    const parsed = parseKommoEventsResponseBody(rawBody, {
      leadId,
      page,
    });
    if (!parsed.ok) {
      return { ok: false, lines, error: parsed.error };
    }
    const data = parsed.data;

    const events = data._embedded?.events ?? [];
    for (const ev of events) {
      const id = String(ev.id ?? "");
      const typ = String(ev.type ?? "");
      if (!id || seen.has(id)) continue;
      const text = extractChatTextFromEvent(ev);
      if (!text) continue;
      const sender: "client" | "agent" =
        typ === "outgoing_chat_message" ? "agent" : "client";
      const createdAt = Number(ev.created_at);
      const rawTs =
        Number.isFinite(createdAt) && createdAt > 0
          ? createdAt * 1000
          : Date.now();
      seen.add(id);
      lines.push({ eventId: id, text, rawTs, sender });
    }

    if (events.length < limit) break;
    page += 1;
  }

  lines.sort((a, b) => a.rawTs - b.rawTs);
  return { ok: true, lines };
};

/**
 * Histórico real via Chats API (Amojo) quando há scope + secret; senão tenta eventos.
 */
export const fetchKommoLeadChatMessages = async (
  leadId: number,
): Promise<{ ok: boolean; lines: KommoParsedChatLine[]; error?: string }> => {
  const config = getKommoConfig();
  if (!config) {
    return {
      ok: false,
      lines: [],
      error:
        "Kommo API não configurada no servidor (KOMMO_BEARER_TOKEN + KOMMO_SUBDOMAIN).",
    };
  }

  const resolved = await findKommoChatIdForLead(leadId);
  const amojoCfg = getAmojoChatConfigFromEnv();

  if (resolved.ok) {
    if (amojoCfg) {
      const hist = await fetchAmojoChatHistoryAll(
        resolved.chatId,
        FETCH_TIMEOUT_MS,
      );
      if (!hist.ok) {
        return { ok: false, lines: [], error: hist.error };
      }
      if (hist.rows.length > 0) {
        return {
          ok: true,
          lines: hist.rows.map((r) => ({
            eventId: r.eventId,
            text: r.text,
            rawTs: r.rawTs,
            sender: r.sender,
          })),
        };
      }
    } else {
      const earlyEv = await fetchKommoChatLinesFromEvents(leadId);
      if (earlyEv.ok && earlyEv.lines.length > 0) {
        return { ok: true, lines: earlyEv.lines };
      }
      return {
        ok: false,
        lines: [],
        error:
          "A conversa foi encontrada no Kommo (chat_id), mas faltam no servidor as variáveis " +
          "KOMMO_CHAT_CHANNEL_SECRET e KOMMO_CHAT_SCOPE_ID — secret e scope do canal de chat na integração Kommo " +
          "(Doc: Get chat history / Chats API). Sem isto, a API só devolve o ID da mensagem nos eventos, não o texto.",
      };
    }
  }

  const fromEv = await fetchKommoChatLinesFromEvents(leadId);
  if (!fromEv.ok) {
    const parts = [
      fromEv.error || "Falha nos eventos.",
      !resolved.ok ? resolved.error : null,
    ].filter(Boolean);
    return {
      ok: false,
      lines: [],
      error: parts.join(" "),
    };
  }

  if (fromEv.lines.length > 0) {
    return { ok: true, lines: fromEv.lines };
  }

  const hint =
    resolved.ok && amojoCfg
      ? " Histórico Amojo devolveu 0 mensagens e os eventos não tinham texto."
      : !resolved.ok
        ? ` ${resolved.error}`
        : "";

  return {
    ok: false,
    lines: [],
    error:
      "Nenhuma mensagem com texto encontrada para este lead." +
      hint +
      " Configure KOMMO_CHAT_CHANNEL_SECRET + KOMMO_CHAT_SCOPE_ID (Chats API), ou confirme o WhatsApp no lead.",
  };
};

/**
 * Grava mensagens na tabela `messages` (service role) para o cliente poder usar getMessagesForConversation depois.
 */
export const persistKommoChatLines = async (
  userId: string,
  leadId: number,
  lines: KommoParsedChatLine[],
  contactName: string,
): Promise<{ ok: boolean; error?: string }> => {
  if (!supabaseAdmin || lines.length === 0) return { ok: true };

  const db = supabaseAdmin as any;

  const contact_jid = `kommo:${leadId}`;
  const { data: conv, error: cErr } = await db
    .from("conversations")
    .select("id")
    .eq("user_id", userId)
    .eq("instance_id", "kommo")
    .eq("contact_jid", contact_jid)
    .maybeSingle();

  if (cErr) {
    return { ok: false, error: cErr.message };
  }
  if (!conv?.id) {
    return {
      ok: false,
      error:
        "Conversa não encontrada no Supabase. Execute sincronização de leads primeiro.",
    };
  }

  const rows = lines.map((l) => ({
    conversation_id: conv.id,
    user_id: userId,
    message_id: l.eventId,
    sender: l.sender,
    body: l.text,
    timestamp: Math.round(l.rawTs),
    contact_name: contactName || "",
  }));

  const chunkSize = 80;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await db.from("messages").upsert(chunk, {
      onConflict: "conversation_id,message_id",
    });
    if (error) {
      return { ok: false, error: error.message || "Erro ao gravar mensagens." };
    }
  }

  return { ok: true };
};
