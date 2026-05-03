import { supabase } from "../lib/supabase";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

export type SyncKommoLeadsResult = {
  ok: boolean;
  synced?: number;
  pages?: number;
  error?: string;
};

/**
 * Chama o backend para listar todos os leads na API Kommo e gravar em `conversations`.
 */
export const syncKommoLeads = async (): Promise<SyncKommoLeadsResult> => {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      return { ok: false, error: "Sessão não encontrada." };
    }

    const res = await fetch(`${apiBase()}/api/kommo/sync-leads`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!res.ok) {
      return {
        ok: false,
        synced: Number(body.synced) || 0,
        pages: Number(body.pages) || 0,
        error:
          typeof body.error === "string"
            ? body.error
            : `Erro HTTP ${res.status}`,
      };
    }

    return {
      ok: Boolean(body.ok),
      synced: Number(body.synced) || 0,
      pages: Number(body.pages) || 0,
      error:
        typeof body.error === "string" ? body.error : undefined,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Falha na rede.";
    return { ok: false, error: msg };
  }
};
