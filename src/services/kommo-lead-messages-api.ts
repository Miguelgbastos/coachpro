import { supabase } from "../lib/supabase";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

export type KommoMsgRow = {
  id: string;
  sender: "client" | "agent";
  text: string;
  rawTimestamp: number;
};

/**
 * Obtém mensagens de chat do lead via Kommo API (eventos) e grava no Supabase no servidor.
 */
export const fetchKommoLeadMessagesForLead = async (
  leadId: number,
): Promise<KommoMsgRow[]> => {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error("Sessão não encontrada.");
  }

  const res = await fetch(
    `${apiBase()}/api/kommo/leads/${leadId}/messages`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    },
  );

  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messages?: Array<{
      id: string;
      sender: string;
      body: string;
      timestamp: number;
    }>;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(
      typeof body.error === "string" ? body.error : `Erro HTTP ${res.status}`,
    );
  }

  const list = body.messages ?? [];
  return list.map((m) => ({
    id: m.id,
    sender: m.sender === "agent" ? "agent" : "client",
    text: m.body ?? "",
    rawTimestamp: Number(m.timestamp) || 0,
  }));
};
