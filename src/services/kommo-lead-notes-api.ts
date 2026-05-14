import { supabase } from "../lib/supabase";
import type { Message } from "@/types";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

type KommoLeadNotesResponse = {
  ok?: boolean;
  notes?: Array<{
    id?: string;
    created_at?: string | null;
    text?: string;
  }>;
  error?: string;
};

export const fetchKommoLeadNotesAsMessages = async (
  leadId: number,
  contactName: string,
): Promise<Message[]> => {
  if (!supabase) return [];
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return [];

  const response = await fetch(
    `${apiBase()}/api/kommo/leads/${encodeURIComponent(String(leadId))}/notes`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    },
  );

  const body = (await response.json().catch(() => ({}))) as KommoLeadNotesResponse;
  if (!response.ok || !body?.ok) {
    if (import.meta.env.DEV) {
      console.warn("[coachpro-kommo] Falha ao carregar notas do lead:", {
        leadId,
        status: response.status,
        error: body?.error,
      });
    }
    return [];
  }

  const rows = Array.isArray(body.notes) ? body.notes : [];
  return rows
    .map((row) => {
      const text = String(row?.text || "").trim();
      if (!text) return null;
      const createdMs = row?.created_at ? new Date(String(row.created_at)).getTime() : 0;
      const rawTimestamp = Number.isFinite(createdMs) && createdMs > 0 ? createdMs : Date.now();
      const id = String(row?.id || `${leadId}-${rawTimestamp}`);
      return {
        id: `kommo-note-${id}`,
        sender: "agent" as const,
        text,
        timestamp: new Date(rawTimestamp).toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        rawTimestamp,
        contactName: contactName || `Lead ${leadId}`,
      } satisfies Message;
    })
    .filter((m): m is Message => Boolean(m))
    .sort((a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0));
};
