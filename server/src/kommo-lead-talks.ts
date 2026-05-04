/**
 * Resolve chat_id (conversation_id Amojo) para um lead via API v4 talks + eventos talk_created.
 */
import { getKommoConfig } from "./kommo-api.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";

const FETCH_TIMEOUT_MS = Math.min(
  Math.max(Number(process.env.KOMMO_FETCH_TIMEOUT_MS ?? 120_000) || 120_000, 10_000),
  600_000,
);

type TalkPayload = {
  talk_id?: number;
  chat_id?: string;
  entity_id?: number;
  entity_type?: string;
};

type EmbeddedTalks = {
  _embedded?: { talks?: TalkPayload[] };
};

const parseTalkIdFromTalkCreatedEvent = (ev: unknown): number | null => {
  if (!ev || typeof ev !== "object") return null;
  const e = ev as Record<string, unknown>;
  if (String(e.type) !== "talk_created") return null;
  const va = e.value_after;
  if (!Array.isArray(va)) return null;
  for (const block of va) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    const talk = b.talk;
    if (talk && typeof talk === "object") {
      const id = (talk as { id?: number }).id;
      if (typeof id === "number" && id > 0) return id;
    }
    if (typeof b.talk_id === "number" && b.talk_id > 0) return b.talk_id;
  }
  return null;
};

const fetchJson = async (
  url: string,
  bearerToken: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; status: number; data: unknown; text: string }> => {
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      Accept: "application/hal+json, application/json",
    },
    ...(signal ? { signal } : {}),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, text };
};

/**
 * GET /api/v4/talks/{talkId} → chat_id.
 */
const fetchTalkById = async (
  baseUrl: string,
  bearerToken: string,
  talkId: number,
  signal?: AbortSignal,
): Promise<string | null> => {
  const url = `${baseUrl}/api/v4/talks/${talkId}`;
  const { ok, data } = await fetchJson(url, bearerToken, signal);
  if (!ok || !data || typeof data !== "object") return null;
  const chatId = String((data as TalkPayload).chat_id ?? "").trim();
  return chatId || null;
};

/**
 * Lista talks com filtros comuns; fallback paginação sem filtro.
 */
export const findKommoChatIdForLead = async (
  leadId: number,
): Promise<
  | { ok: true; chatId: string; talkId: number | null; source: string }
  | { ok: false; error: string }
> => {
  const config = getKommoConfig();
  if (!config) {
    return {
      ok: false,
      error:
        "Kommo API não configurada (KOMMO_BEARER_TOKEN + KOMMO_SUBDOMAIN).",
    };
  }

  const signal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
      : undefined;

  const filterQueries = [
    `filter[entity_id]=${leadId}&filter[entity_type]=lead`,
    `filter[entity_id]=${leadId}&filter[entity_type]=leads`,
  ];

  for (const fq of filterQueries) {
    let page = 1;
    const limit = 250;
    const maxPages = 15;
    while (page <= maxPages) {
      const url = `${config.baseUrl}/api/v4/talks?${fq}&limit=${limit}&page=${page}`;
      try {
        const { ok, status, data } = await fetchJson(url, config.bearerToken, signal);
        if (!ok && (status === 400 || status === 404)) break;
        if (!ok) {
          return {
            ok: false,
            error: `Kommo talks ${status}: lista filtrada falhou.`,
          };
        }
        const emb = data as EmbeddedTalks;
        const talks = emb._embedded?.talks ?? [];
        for (const t of talks) {
          const eid = Number(t.entity_id);
          const cid = String(t.chat_id ?? "").trim();
          if (Number.isFinite(eid) && eid === leadId && cid) {
            const tid = Number(t.talk_id);
            return {
              ok: true,
              chatId: cid,
              talkId: Number.isFinite(tid) ? tid : null,
              source: "talks_list_filter",
            };
          }
        }
        if (talks.length < limit) break;
        page += 1;
      } catch (e) {
        return { ok: false, error: describeNodeFetchError(e) };
      }
    }
  }

  /** Eventos talk_created — referência ao ID da conversa na API REST. */
  try {
    const evUrl = new URL(`${config.baseUrl}/api/v4/events`);
    evUrl.searchParams.set("limit", "250");
    evUrl.searchParams.set("page", "1");
    evUrl.searchParams.set("filter[entity]", "lead");
    evUrl.searchParams.set("filter[entity_id]", String(leadId));
    evUrl.searchParams.set("filter[type]", "talk_created");
    const { ok, data } = await fetchJson(evUrl.toString(), config.bearerToken, signal);
    if (ok && data && typeof data === "object") {
      const events = (data as { _embedded?: { events?: unknown[] } })._embedded
        ?.events ?? [];
      for (const ev of events) {
        const tid = parseTalkIdFromTalkCreatedEvent(ev);
        if (tid && tid > 0) {
          const chatId = await fetchTalkById(
            config.baseUrl,
            config.bearerToken,
            tid,
            signal,
          );
          if (chatId) {
            return {
              ok: true,
              chatId,
              talkId: tid,
              source: "talk_created_event",
            };
          }
        }
      }
    }
  } catch {
    /* continuar */
  }

  /** Fallback: paginar talks sem filtro e procurar entity_id (último recurso). */
  try {
    let page = 1;
    const limit = 250;
    const maxPages = 20;
    while (page <= maxPages) {
      const url = `${config.baseUrl}/api/v4/talks?limit=${limit}&page=${page}`;
      const { ok, data } = await fetchJson(url, config.bearerToken, signal);
      if (!ok) break;
      const talks = (data as EmbeddedTalks)._embedded?.talks ?? [];
      for (const t of talks) {
        const eid = Number(t.entity_id);
        const cid = String(t.chat_id ?? "").trim();
        if (Number.isFinite(eid) && eid === leadId && cid) {
          const tid = Number(t.talk_id);
          return {
            ok: true,
            chatId: cid,
            talkId: Number.isFinite(tid) ? tid : null,
            source: "talks_list_scan",
          };
        }
      }
      if (talks.length < limit) break;
      page += 1;
    }
  } catch (e) {
    return { ok: false, error: describeNodeFetchError(e) };
  }

  return {
    ok: false,
    error:
      "Não foi encontrada conversa (talk) com chat_id para este lead. Verifique se existe chat WhatsApp ligado ao lead no Kommo.",
  };
};
