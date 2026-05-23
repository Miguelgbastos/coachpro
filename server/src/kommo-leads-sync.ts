import dns from "node:dns";
import { supabaseAdmin } from "./supabase-admin.js";
import { getKommoConfig } from "./kommo-api.js";
import { describeNodeFetchError } from "./kommo-network-errors.js";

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

const KOMMO_BULK_SYNC_PLACEHOLDER = "Kommo · lead (metadados da API)";

const isFullKommoLeadsSyncAllowed = (): boolean =>
  String(process.env.KOMMO_ALLOW_FULL_LEADS_SYNC ?? "").trim() === "1";

/**
 * Importação em massa de TODOS os leads Kommo — desativada por padrão.
 * Conversas devem ser criadas sob demanda (análise, webhook, interação).
 * Para reativar temporariamente: KOMMO_ALLOW_FULL_LEADS_SYNC=1 no servidor.
 */
export const syncKommoLeadsForUser = async (
  userId: string,
): Promise<{
  ok: boolean;
  synced: number;
  pages: number;
  error?: string;
  skipped?: boolean;
  message?: string;
}> => {
  if (!isFullKommoLeadsSyncAllowed()) {
    console.warn(
      `[kommo-leads-sync] sync em massa bloqueado user=${userId} — defina KOMMO_ALLOW_FULL_LEADS_SYNC=1 para forçar (não recomendado).`,
    );
    return {
      ok: true,
      synced: 0,
      pages: 0,
      skipped: true,
      message:
        "Sync em massa desativado. Leads são gravados apenas ao analisar ou interagir (sem duplicar).",
    };
  }

  return syncKommoLeadsForUserBulk(userId);
};

const syncKommoLeadsForUserBulk = async (
  userId: string,
): Promise<{
  ok: boolean;
  synced: number;
  pages: number;
  error?: string;
}> => {
  if (!supabaseAdmin) {
    return {
      ok: false,
      synced: 0,
      pages: 0,
      error: "Supabase admin não configurado.",
    };
  }

  const config = getKommoConfig();
  if (!config) {
    console.warn("[kommo-leads-sync] getKommoConfig() null — KOMMO_* em falta");
    return {
      ok: false,
      synced: 0,
      pages: 0,
      error:
        "Kommo API não configurada no servidor. Defina KOMMO_BEARER_TOKEN e KOMMO_SUBDOMAIN (ou KOMMO_BASE_URL).",
    };
  }

  if (SYNC_TRACE) {
    console.log(
      `[kommo-leads-sync] start user=${userId} baseUrl=${config.baseUrl.replace(/\/+$/, "")}`,
    );
  }

  const db = supabaseAdmin as any;

  let page = 1;
  let totalSynced = 0;

  while (page <= MAX_PAGES) {
    const url = new URL(`${config.baseUrl}/api/v4/leads`);
    url.searchParams.set("limit", String(PAGE_SIZE));
    url.searchParams.set("page", String(page));
    const urlStr = url.toString();

    let res: Response;
    try {
      const signal =
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
          : undefined;

      res = await fetch(urlStr, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.bearerToken}`,
          Accept: "application/hal+json, application/json",
        },
        ...(signal ? { signal } : {}),
      });
    } catch (err) {
      const detail = describeNodeFetchError(err);
      console.error(
        `[kommo-leads-sync] fetch falhou page=${page} host=${url.hostname} → ${detail}`,
      );
      return {
        ok: false,
        synced: totalSynced,
        pages: page - 1,
        error:
          `Não foi possível contactar a API Kommo a partir deste servidor (${detail}). ` +
          `No VPS teste: curl -sI \"https://${url.hostname}/\" ; confirme firewall de saída (HTTPS 443), DNS e defina KOMMO_DNS_IPV4_FIRST=1 se a rede IPv6 estiver incorrecta.`,
      };
    }

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        synced: totalSynced,
        pages: page - 1,
        error: `Kommo API ${res.status}: ${text.slice(0, 400)}`,
      };
    }

    let data: KommoLeadsResponse;
    try {
      data = (await res.json()) as KommoLeadsResponse;
    } catch (jsonErr) {
      const detail = describeNodeFetchError(jsonErr);
      return {
        ok: false,
        synced: totalSynced,
        pages: page - 1,
        error: `Resposta Kommo não é JSON válido: ${detail}`,
      };
    }
    const leads = data._embedded?.leads ?? [];

    if (SYNC_TRACE || page === 1) {
      console.log(
        `[kommo-leads-sync] page=${page} leadsInPage=${leads.length} totalSyncedSoFar=${totalSynced}`,
      );
    }

    if (leads.length === 0) {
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
      });
      if (error) {
        return {
          ok: false,
          synced: totalSynced,
          pages: page,
          error: error.message || "Erro ao gravar conversas.",
        };
      }
      totalSynced += chunk.length;
    }

    if (leads.length < PAGE_SIZE) {
      break;
    }
    page += 1;
  }

  console.log(
    `[kommo-leads-sync] done user=${userId} synced=${totalSynced} lastPage=${page}`,
  );
  return { ok: true, synced: totalSynced, pages: page };
};
