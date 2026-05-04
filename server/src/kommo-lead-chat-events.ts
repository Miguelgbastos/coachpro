/**
 * Histórico de chat por lead via API Kommo v4 — eventos.
 * @see https://developers.kommo.com/reference/events-list
 * @see https://developers.kommo.com/reference/events-types
 */
import { getKommoConfig } from "./kommo-api.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";
import { supabaseAdmin } from "./supabase-admin.js";

export type KommoParsedChatLine = {
  eventId: string;
  text: string;
  rawTs: number;
  sender: "client" | "agent";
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

  return "";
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
 * Obtém mensagens de chat associadas ao lead (eventos CRM).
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
