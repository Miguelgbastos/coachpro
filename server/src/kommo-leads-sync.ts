import { supabaseAdmin } from "./supabase-admin.js";
import { getKommoConfig } from "./kommo-api.js";

const SYNC_TRACE =
  String(process.env.KOMMO_SYNC_VERBOSE ?? "").trim() === "1";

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

/**
 * Lista todos os leads via API Kommo (paginação) e faz upsert em `conversations`
 * para o utilizador Coach Pro (`instance_id = kommo`, `contact_jid = kommo:<lead_id>`).
 *
 * Requer `KOMMO_BEARER_TOKEN` + `KOMMO_SUBDOMAIN` no servidor (mesmo token usado para notas).
 */
export const syncKommoLeadsForUser = async (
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

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.bearerToken}`,
        Accept: "application/hal+json, application/json",
      },
    });

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        synced: totalSynced,
        pages: page - 1,
        error: `Kommo API ${res.status}: ${text.slice(0, 400)}`,
      };
    }

    const data = (await res.json()) as KommoLeadsResponse;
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
        last_message: "Kommo · lead (metadados da API)",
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
