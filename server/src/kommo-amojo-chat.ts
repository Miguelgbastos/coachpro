/**
 * Chats API (Amojo) — histórico de mensagens com assinatura HMAC.
 * @see https://developers.kommo.com/reference/chat-history
 */
import { createHash, createHmac } from "node:crypto";
import { describeNodeFetchError } from "./kommo-network-errors.js";

const md5HexLower = (s: string): string =>
  createHash("md5").update(s, "utf8").digest("hex");

/** Data no estilo RFC2822 com +0000 (válida ~15 min para assinatura). */
export const rfc2822DateUtc = (): string =>
  new Date().toUTCString().replace("GMT", "+0000");

/**
 * Linha de assinatura Amojo (ordem: método, MD5 corpo, Content-Type, Date, path sem query).
 */
export const buildAmojoSignature = (
  channelSecret: string,
  method: string,
  contentMd5Lower: string,
  contentType: string,
  date: string,
  pathWithoutQuery: string,
): string => {
  const payload = [
    method.toUpperCase(),
    contentMd5Lower,
    contentType,
    date,
    pathWithoutQuery,
  ].join("\n");
  return createHmac("sha1", channelSecret).update(payload).digest("hex");
};

export type AmojoHistoryMessage = {
  timestamp?: number;
  msec_timestamp?: number;
  sender?: Record<string, unknown>;
  receiver?: Record<string, unknown>;
  message?: Record<string, unknown>;
};

export type AmojoHistoryRow = {
  eventId: string;
  text: string;
  rawTs: number;
  sender: "client" | "agent";
};

const senderLooksLikeClient = (sender: Record<string, unknown> | undefined): boolean => {
  if (!sender) return false;
  if (typeof sender.client_id === "string" && sender.client_id.trim().length > 0) {
    return true;
  }
  if (typeof sender.phone === "string" && sender.phone.trim().length > 0) {
    return true;
  }
  return false;
};

const mapAmojoMessageToRow = (m: AmojoHistoryMessage): AmojoHistoryRow | null => {
  const msg = m.message;
  if (!msg || typeof msg !== "object") return null;
  const id = String(msg.id ?? "").trim();
  if (!id) return null;
  const text =
    typeof msg.text === "string"
      ? msg.text.trim()
      : typeof msg.caption === "string"
        ? msg.caption.trim()
        : "";
  const media = typeof msg.media === "string" ? msg.media.trim() : "";
  const type = typeof msg.type === "string" ? msg.type : "";
  const display =
    text ||
    (type && type !== "text" ? `[${type}]${media ? ` ${media}` : ""}` : "") ||
    "";
  if (!display) return null;

  const tsSec = Number(m.timestamp) || 0;
  const ms = Number(m.msec_timestamp) || 0;
  const rawTs =
    ms > 0 ? ms : tsSec > 0 ? tsSec * 1000 : Date.now();

  const fromClient = senderLooksLikeClient(m.sender as Record<string, unknown> | undefined);
  return {
    eventId: `amojo-${id}`,
    text: display,
    rawTs,
    sender: fromClient ? "client" : "agent",
  };
};

export const getAmojoChatConfigFromEnv = (): {
  baseUrl: string;
  scopeId: string;
  channelSecret: string;
} | null => {
  const channelSecret = (process.env.KOMMO_CHAT_CHANNEL_SECRET || "").trim();
  const scopeId = (process.env.KOMMO_CHAT_SCOPE_ID || "").trim();
  const baseUrl = (
    process.env.KOMMO_AMOJO_BASE_URL || "https://amojo.kommo.com"
  )
    .trim()
    .replace(/\/+$/, "");
  if (!channelSecret || !scopeId) return null;
  return { baseUrl, scopeId, channelSecret };
};

/**
 * Obtém todo o histórico (pagina offset até esgotar, máx. 80 páginas × 50).
 */
export const fetchAmojoChatHistoryAll = async (
  conversationId: string,
  fetchTimeoutMs: number,
): Promise<
  | { ok: true; rows: AmojoHistoryRow[] }
  | { ok: false; error: string }
> => {
  const cfg = getAmojoChatConfigFromEnv();
  if (!cfg) {
    return {
      ok: false,
      error:
        "Defina KOMMO_CHAT_CHANNEL_SECRET e KOMMO_CHAT_SCOPE_ID no servidor (canal Chats API / integração Kommo).",
    };
  }

  const limit = 50;
  const maxPages = 80;
  const contentType = "application/json";
  const rows: AmojoHistoryRow[] = [];
  const seen = new Set<string>();

  let offset = 0;
  for (let page = 0; page < maxPages; page++) {
    const path = `/v2/origin/custom/${cfg.scopeId}/chats/${encodeURIComponent(
      conversationId,
    )}/history`;
    const query = `?limit=${limit}&offset=${offset}`;
    const date = rfc2822DateUtc();
    const bodyMd5 = md5HexLower("");
    const sig = buildAmojoSignature(
      cfg.channelSecret,
      "GET",
      bodyMd5,
      contentType,
      date,
      path,
    );

    const url = `${cfg.baseUrl}${path}${query}`;
    let res: Response;
    try {
      const signal =
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(fetchTimeoutMs)
          : undefined;
      res = await fetch(url, {
        method: "GET",
        headers: {
          Date: date,
          "Content-Type": contentType,
          "Content-MD5": bodyMd5,
          "X-Signature": sig,
          Accept: "application/json",
        },
        ...(signal ? { signal } : {}),
      });
    } catch (e) {
      return { ok: false, error: describeNodeFetchError(e) };
    }

    if (res.status === 403) {
      return {
        ok: false,
        error:
          "Amojo recusou a assinatura (403). Verifique KOMMO_CHAT_CHANNEL_SECRET e o scope do canal.",
      };
    }
    if (res.status === 204) {
      break;
    }
    if (!res.ok) {
      const t = await res.text();
      return {
        ok: false,
        error: `Amojo history ${res.status}: ${t.slice(0, 400)}`,
      };
    }

    const raw = await res.text();
    let data: { messages?: AmojoHistoryMessage[] } = {};
    try {
      data = raw ? (JSON.parse(raw) as { messages?: AmojoHistoryMessage[] }) : {};
    } catch {
      return { ok: false, error: "Amojo: resposta history não é JSON válido." };
    }

    const batch = data.messages ?? [];
    if (batch.length === 0) break;

    for (const item of batch) {
      const row = mapAmojoMessageToRow(item);
      if (!row || seen.has(row.eventId)) continue;
      seen.add(row.eventId);
      rows.push(row);
    }

    if (batch.length < limit) break;
    offset += limit;
  }

  rows.sort((a, b) => a.rawTs - b.rawTs);
  return { ok: true, rows };
};
