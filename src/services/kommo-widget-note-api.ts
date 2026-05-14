import { supabase } from "../lib/supabase";
import type { AnalysisEntry } from "@/types";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

export type KommoWidgetNoteSyncResult = {
  ok: boolean;
  found: boolean;
  analysisEntry?: AnalysisEntry;
  noteCreatedAt?: string | null;
  error?: string;
};

export const syncKommoWidgetNoteByLead = async (
  leadId: number,
): Promise<KommoWidgetNoteSyncResult> => {
  try {
    if (!supabase) {
      return { ok: false, found: false, error: "Supabase não configurado." };
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      return { ok: false, found: false, error: "Sessão expirada." };
    }

    const response = await fetch(
      `${apiBase()}/api/kommo/leads/${encodeURIComponent(String(leadId))}/widget-analysis-note`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      },
    );
    const json = (await response.json().catch(() => ({}))) as Record<string, any>;
    if (!response.ok) {
      return {
        ok: false,
        found: false,
        error: String(json.error || `Erro HTTP ${response.status}`),
      };
    }

    const found = Boolean(json.found);
    if (!found) return { ok: true, found: false };

    const entry = json.analysis_entry as AnalysisEntry | undefined;
    if (!entry || !entry.id) {
      return { ok: false, found: false, error: "Nota encontrada sem payload válido." };
    }
    return {
      ok: true,
      found: true,
      analysisEntry: entry,
      noteCreatedAt:
        typeof json.note_created_at === "string" ? String(json.note_created_at) : null,
    };
  } catch (error) {
    return {
      ok: false,
      found: false,
      error: error instanceof Error ? error.message : "Falha ao buscar nota no Kommo.",
    };
  }
};
