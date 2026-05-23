import dns from "node:dns";
import { supabaseAdmin } from "./supabase-admin.js";
import { getKommoConfig } from "./kommo-api.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";
import {
  getKommoLeadsSyncState,
  isKommoLeadsSyncComplete,
  saveKommoLeadsSyncState,
  type KommoLeadsSyncState,
} from "./kommo-leads-sync-state.js";

const SYNC_TRACE =
  String(process.env.KOMMO_SYNC_VERBOSE ?? "").trim() === "1";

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

/**
 * Importa leads Kommo para `conversations` (upsert sem duplicar).
 * - Corre até completar todas as páginas OU até MAX_PAGES_PER_RUN por request.
 * - Guarda progresso em `kommo_leads_sync_state`; quando completo, não volta a importar.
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

  const state = await getKommoLeadsSyncState(userId);
  if (isKommoLeadsSyncComplete(state)) {
    return {
      ok: true,
      synced: 0,
      pages: 0,
      skipped: true,
      completed: true,
      hasMore: false,
      message: "Importação de leads já concluída.",
      totalSynced: state.total_synced,
      nextPage: state.next_page,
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

  if (SYNC_TRACE) {
    console.log(
      `[kommo-leads-sync] resume user=${userId} page=${state.next_page} totalSoFar=${state.total_synced}`,
    );
  }

  const db = supabaseAdmin as any;
  let page = state.next_page;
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
      const nextState: KommoLeadsSyncState = {
        ...state,
        next_page: page,
        total_synced: state.total_synced + batchSynced,
        last_sync_at: new Date().toISOString(),
        last_error: detail,
      };
      await saveKommoLeadsSyncState(nextState);
      return {
        ok: false,
        synced: batchSynced,
        pages: pagesProcessed,
        error: `Falha ao contactar API Kommo (${detail}).`,
        completed: false,
        hasMore: true,
        totalSynced: nextState.total_synced,
        nextPage: page,
      };
    }

    if (!res.ok) {
      const text = await res.text();
      const errMsg = `Kommo API ${res.status}: ${text.slice(0, 400)}`;
      await saveKommoLeadsSyncState({
        ...state,
        next_page: page,
        total_synced: state.total_synced + batchSynced,
        last_sync_at: new Date().toISOString(),
        last_error: errMsg,
      });
      return {
        ok: false,
        synced: batchSynced,
        pages: pagesProcessed,
        error: errMsg,
        hasMore: true,
        totalSynced: state.total_synced + batchSynced,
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

    if (SYNC_TRACE || page === state.next_page) {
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
        await saveKommoLeadsSyncState({
          ...state,
          next_page: page,
          total_synced: state.total_synced + batchSynced,
          last_sync_at: new Date().toISOString(),
          last_error: error.message,
        });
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

  const totalSynced = state.total_synced + batchSynced;
  const nextPage = completed ? page : page + 1;
  const hasMore = !completed && nextPage <= MAX_PAGES;

  await saveKommoLeadsSyncState({
    user_id: userId,
    completed_at: completed ? new Date().toISOString() : null,
    next_page: completed ? nextPage : nextPage,
    total_synced: totalSynced,
    last_sync_at: new Date().toISOString(),
    last_error: null,
  });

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
      ? `Importação concluída (${totalSynced} leads processados).`
      : `Importação em progresso (${totalSynced} leads). Continuará automaticamente.`,
  };
};
