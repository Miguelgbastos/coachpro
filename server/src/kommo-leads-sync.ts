import dns from "node:dns";
import { supabaseAdmin } from "./supabase-admin.js";
import { getKommoConfig } from "./kommo-api.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";

const SYNC_TRACE =
  String(process.env.KOMMO_SYNC_VERBOSE ?? "").trim() === "1";

/** Linha interna em `conversations` — indica importação inicial concluída. */
export const KOMMO_SYNC_COMPLETE_JID = "kommo:__sync_complete__";

/** IPv6 quebrado em alguns VPS → forçar IPv4 primeiro (Node 17+). */
if (String(process.env.KOMMO_DNS_IPV4_FIRST ?? "").trim() === "1") {
  try {
    dns.setDefaultResultOrder("ipv4first");
    console.log("[kommo-leads-sync] DNS ipv4first (KOMMO_DNS_IPV4_FIRST=1)");
  } catch {
    // ignorar
  }
}

const FETCH_TIMEOUT_MS = Math.min(
  Math.max(Number(process.env.KOMMO_FETCH_TIMEOUT_MS ?? 120_000) || 120_000, 10_000),
  600_000,
);

type KommoLeadEmbedded = {
  id: number;
  name?: string | null;
  updated_at?: number | null;
};

type KommoLeadsResponse = {
  _embedded?: { leads?: KommoLeadEmbedded[] };
};

const PAGE_SIZE = 250;
/** Proteção contra loop infinito (≈125k leads). */
const MAX_PAGES = 600;

/** Páginas processadas por chamada HTTP (evita timeout; retoma na próxima). */
const MAX_PAGES_PER_RUN = Math.min(
  Math.max(Number(process.env.KOMMO_SYNC_PAGES_PER_RUN ?? 20) || 20, 1),
  50,
);

export const KOMMO_BULK_SYNC_PLACEHOLDER = "Kommo · lead (metadados da API)";

export type KommoLeadsSyncStatus = {
  completed: boolean;
  hasMore: boolean;
  nextPage: number;
  totalSynced: number;
  lastSyncAt: string | null;
};

export type SyncKommoLeadsResult = {
  ok: boolean;
  synced: number;
  pages: number;
  error?: string;
  skipped?: boolean;
  completed?: boolean;
  hasMore?: boolean;
  message?: string;
  totalSynced?: number;
  nextPage?: number;
};

const countKommoLeadRows = async (
  db: any,
  userId: string,
): Promise<number> => {
  const { count, error } = await db
    .from("conversations")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("instance_id", "kommo")
    .neq("contact_jid", KOMMO_SYNC_COMPLETE_JID);

  if (error) {
    console.warn("[kommo-leads-sync] count leads:", error.message);
    return 0;
  }
  return typeof count === "number" ? count : 0;
};

export const isKommoLeadsSyncComplete = async (userId: string): Promise<boolean> => {
  if (!supabaseAdmin) return false;
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("conversations")
    .select("id")
    .eq("user_id", userId)
    .eq("instance_id", "kommo")
    .eq("contact_jid", KOMMO_SYNC_COMPLETE_JID)
    .maybeSingle();

  if (error) {
    console.warn("[kommo-leads-sync] check complete:", error.message);
    return false;
  }
  return Boolean(data);
};

export const getKommoLeadsSyncStatus = async (
  userId: string,
): Promise<KommoLeadsSyncStatus> => {
  const completed = await isKommoLeadsSyncComplete(userId);
  const totalSynced = supabaseAdmin
    ? await countKommoLeadRows(supabaseAdmin as any, userId)
    : 0;
  const nextPage = completed
    ? totalSynced > 0
      ? Math.max(1, Math.floor(totalSynced / PAGE_SIZE) + 1)
      : 1
    : Math.max(1, Math.floor(totalSynced / PAGE_SIZE) + 1);

  let lastSyncAt: string | null = null;
  if (completed && supabaseAdmin) {
    const db = supabaseAdmin as any;
    const { data } = await db
      .from("conversations")
      .select("updated_at")
      .eq("user_id", userId)
      .eq("instance_id", "kommo")
      .eq("contact_jid", KOMMO_SYNC_COMPLETE_JID)
      .maybeSingle();
    lastSyncAt = data?.updated_at ?? null;
  }

  return {
    completed,
    hasMore: !completed,
    nextPage,
    totalSynced,
    lastSyncAt,
  };
};

const markKommoLeadsSyncComplete = async (
  db: any,
  userId: string,
  totalSynced: number,
): Promise<void> => {
  const { error } = await db.from("conversations").upsert(
    {
      user_id: userId,
      instance_id: "kommo",
      contact_jid: KOMMO_SYNC_COMPLETE_JID,
      contact_name: "",
      last_message: "Kommo · importação concluída",
      last_message_timestamp: Date.now(),
    },
    { onConflict: "user_id,instance_id,contact_jid" },
  );
  if (error) {
    console.error(
      `[kommo-leads-sync] falha ao marcar concluído user=${userId} total=${totalSynced}:`,
      error.message,
    );
  }
};

/**
 * Importa leads Kommo para `conversations` (upsert sem duplicar).
 * Estado guardado apenas em `conversations`: contagem para retomar + linha sentinel quando concluído.
 */
export const syncKommoLeadsForUser = async (
  userId: string,
): Promise<SyncKommoLeadsResult> => {
  if (!supabaseAdmin) {
    return {
      ok: false,
      synced: 0,
      pages: 0,
      error: "Supabase admin não configurado.",
    };
  }

  if (await isKommoLeadsSyncComplete(userId)) {
    const status = await getKommoLeadsSyncStatus(userId);
    return {
      ok: true,
      synced: 0,
      pages: 0,
      skipped: true,
      completed: true,
      hasMore: false,
      message: "Importação de leads já concluída.",
      totalSynced: status.totalSynced,
      nextPage: status.nextPage,
    };
  }

  const config = getKommoConfig();
  if (!config) {
    return {
      ok: false,
      synced: 0,
      pages: 0,
      error:
        "Kommo API não configurada no servidor. Defina KOMMO_BEARER_TOKEN e KOMMO_SUBDOMAIN.",
    };
  }

  const db = supabaseAdmin as any;
  const totalBefore = await countKommoLeadRows(db, userId);
  let page = Math.max(1, Math.floor(totalBefore / PAGE_SIZE) + 1);

  if (SYNC_TRACE) {
    console.log(
      `[kommo-leads-sync] resume user=${userId} page=${page} totalSoFar=${totalBefore}`,
    );
  }

  let batchSynced = 0;
  let pagesProcessed = 0;
  let completed = false;

  while (page <= MAX_PAGES && pagesProcessed < MAX_PAGES_PER_RUN) {
    const url = new URL(`${config.baseUrl}/api/v4/leads`);
    url.searchParams.set("limit", String(PAGE_SIZE));
    url.searchParams.set("page", String(page));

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
    } catch (err) {
      const detail = describeNodeFetchError(err);
      return {
        ok: false,
        synced: batchSynced,
        pages: pagesProcessed,
        error: `Falha ao contactar API Kommo (${detail}).`,
        completed: false,
        hasMore: true,
        totalSynced: totalBefore + batchSynced,
        nextPage: page,
      };
    }

    if (!res.ok) {
      const text = await res.text();
      const errMsg = `Kommo API ${res.status}: ${text.slice(0, 400)}`;
      return {
        ok: false,
        synced: batchSynced,
        pages: pagesProcessed,
        error: errMsg,
        hasMore: true,
        totalSynced: totalBefore + batchSynced,
        nextPage: page,
      };
    }

    let data: KommoLeadsResponse;
    try {
      data = (await res.json()) as KommoLeadsResponse;
    } catch (jsonErr) {
      const detail = describeNodeFetchError(jsonErr);
      return {
        ok: false,
        synced: batchSynced,
        pages: pagesProcessed,
        error: `Resposta Kommo inválida: ${detail}`,
        hasMore: true,
      };
    }

    const leads = data._embedded?.leads ?? [];

    if (SYNC_TRACE || pagesProcessed === 0) {
      console.log(
        `[kommo-leads-sync] page=${page} leadsInPage=${leads.length} batchSynced=${batchSynced}`,
      );
    }

    if (leads.length === 0) {
      completed = true;
      break;
    }

    const rows = leads.map((lead) => {
      const tsMs =
        typeof lead.updated_at === "number" && lead.updated_at > 0
          ? lead.updated_at * 1000
          : Date.now();
      const name =
        lead.name != null && String(lead.name).trim()
          ? String(lead.name).trim()
          : `Lead ${lead.id}`;

      return {
        user_id: userId,
        instance_id: "kommo",
        contact_jid: `kommo:${lead.id}`,
        contact_name: name,
        last_message: KOMMO_BULK_SYNC_PLACEHOLDER,
        last_message_timestamp: Math.round(tsMs),
      };
    });

    const chunkSize = 80;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const { error } = await db.from("conversations").upsert(chunk, {
        onConflict: "user_id,instance_id,contact_jid",
        ignoreDuplicates: true,
      });
      if (error) {
        return {
          ok: false,
          synced: batchSynced,
          pages: pagesProcessed,
          error: error.message || "Erro ao gravar conversas.",
          hasMore: true,
          nextPage: page,
        };
      }
      batchSynced += chunk.length;
    }

    pagesProcessed += 1;

    if (leads.length < PAGE_SIZE) {
      completed = true;
      break;
    }
    page += 1;
  }

  const totalSynced = await countKommoLeadRows(db, userId);
  const nextPage = completed ? page : page + 1;
  const hasMore = !completed && nextPage <= MAX_PAGES;

  if (completed) {
    await markKommoLeadsSyncComplete(db, userId, totalSynced);
  }

  console.log(
    `[kommo-leads-sync] batch done user=${userId} batchSynced=${batchSynced} totalSynced=${totalSynced} completed=${completed} nextPage=${nextPage}`,
  );

  return {
    ok: true,
    synced: batchSynced,
    pages: pagesProcessed,
    completed,
    hasMore,
    skipped: false,
    totalSynced,
    nextPage,
    message: completed
      ? `Importação concluída (${totalSynced} leads).`
      : `Importação em progresso (${totalSynced} leads). Continuará automaticamente.`,
  };
};
