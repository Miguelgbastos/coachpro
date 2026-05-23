import { supabase } from "../lib/supabase";
import { isKommoSyncDebug, kommoSyncLog } from "../utils/kommo-sync-debug";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

const newRequestId = (): string => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
};

export type SyncKommoLeadsResult = {
  ok: boolean;
  synced?: number;
  pages?: number;
  error?: string;
  requestId?: string;
  httpStatus?: number;
  skipped?: boolean;
  completed?: boolean;
  hasMore?: boolean;
  totalSynced?: number;
  nextPage?: number;
  message?: string;
};

export type KommoLeadsSyncStatus = {
  completed: boolean;
  hasMore: boolean;
  nextPage: number;
  totalSynced: number;
  lastSyncAt: string | null;
  lastError: string | null;
};

const authHeaders = async (): Promise<Record<string, string> | null> => {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return null;
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "X-CoachPro-Client": "1",
  };
};

export const fetchKommoLeadsSyncStatus = async (): Promise<KommoLeadsSyncStatus | null> => {
  const headers = await authHeaders();
  if (!headers) return null;
  const base = apiBase();
  const url = `${base}/api/kommo/sync-leads/status`;
  try {
    const res = await fetch(url, { method: "GET", headers });
    if (!res.ok) return null;
    return (await res.json()) as KommoLeadsSyncStatus;
  } catch {
    return null;
  }
};

/**
 * Processa um lote da importação Kommo (upsert, sem duplicar).
 */
export const syncKommoLeads = async (): Promise<SyncKommoLeadsResult> => {
  const requestId = newRequestId();
  const base = apiBase();
  const url = `${base}/api/kommo/sync-leads`;
  const urlForLog = base
    ? `${base.replace(/\/+$/, "")}/api/kommo/sync-leads`
    : "(same-origin)/api/kommo/sync-leads";

  try {
    const headers = await authHeaders();
    if (!headers) {
      kommoSyncLog("sync-leads abortado: sem access_token Supabase", {
        requestId,
      });
      return { ok: false, error: "Sessão não encontrada.", requestId };
    }
    headers["X-Request-Id"] = requestId;

    kommoSyncLog("POST sync-leads", {
      requestId,
      url: urlForLog,
      apiBaseSet: Boolean(base),
    });

    const res = await fetch(url, {
      method: "POST",
      headers,
    });

    const headerKommo = res.headers.get("X-CoachPro-Kommo-Sync");
    const headerReqEcho = res.headers.get("X-CoachPro-Request-Id");

    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (isKommoSyncDebug()) {
      kommoSyncLog("resposta sync-leads", {
        requestId,
        httpStatus: res.status,
        headerXCoachProKommoSync: headerKommo,
        headerXCoachProRequestId: headerReqEcho,
        bodyOk: body.ok,
        synced: body.synced,
        pages: body.pages,
        completed: body.completed,
        hasMore: body.hasMore,
        error: body.error,
      });
    }

    if (!res.ok) {
      return {
        ok: false,
        synced: Number(body.synced) || 0,
        pages: Number(body.pages) || 0,
        error:
          typeof body.error === "string"
            ? body.error
            : `Erro HTTP ${res.status}`,
        requestId,
        httpStatus: res.status,
      };
    }

    return {
      ok: Boolean(body.ok),
      synced: Number(body.synced) || 0,
      pages: Number(body.pages) || 0,
      error: typeof body.error === "string" ? body.error : undefined,
      skipped: body.skipped === true,
      completed: body.completed === true,
      hasMore: body.hasMore === true,
      totalSynced: Number(body.totalSynced) || 0,
      nextPage: Number(body.nextPage) || undefined,
      message: typeof body.message === "string" ? body.message : undefined,
      requestId,
      httpStatus: res.status,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Falha na rede.";
    kommoSyncLog("sync-leads excepção de rede", { requestId, message: msg });
    return { ok: false, error: msg, requestId };
  }
};

/** Retoma importação em lotes até concluir ou falhar. */
export const resumeKommoLeadsSyncUntilDone = async (): Promise<SyncKommoLeadsResult> => {
  const status = await fetchKommoLeadsSyncStatus();
  if (status?.completed) {
    return {
      ok: true,
      skipped: true,
      completed: true,
      hasMore: false,
      totalSynced: status.totalSynced,
      message: "Importação de leads já concluída.",
    };
  }

  let result = await syncKommoLeads();
  let guard = 0;
  const maxBatches = 200;

  while (
    result.ok &&
    result.hasMore &&
    !result.completed &&
    !result.skipped &&
    guard < maxBatches
  ) {
    guard += 1;
    result = await syncKommoLeads();
  }

  return result;
};
