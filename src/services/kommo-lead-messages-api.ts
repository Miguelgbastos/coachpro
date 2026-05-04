import { supabase } from "../lib/supabase";
import { isKommoSyncDebug } from "../utils/kommo-sync-debug";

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

  const url = `${apiBase()}/api/kommo/leads/${leadId}/messages`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  const rawText = await res.text();
  let body: {
    ok?: boolean;
    count?: number;
    messages?: Array<{
      id: string;
      sender: string;
      body: string;
      timestamp: number;
    }>;
    error?: string;
  } = {};

  try {
    body = rawText ? (JSON.parse(rawText) as typeof body) : {};
  } catch {
    body = {};
  }

  const list = body.messages ?? [];
  const count = typeof body.count === "number" ? body.count : list.length;
  const traceHeader = res.headers.get("X-CoachPro-Kommo-Messages");

  console.info("[CoachPro:Kommo:GET /messages]", {
    url,
    leadId,
    httpStatus: res.status,
    httpOk: res.ok,
    bodyOk: body.ok,
    messageCount: count,
    headerXCoachProKommoMessages: traceHeader ?? null,
    error: typeof body.error === "string" ? body.error : null,
  });

  if (isKommoSyncDebug()) {
    console.info("[CoachPro:Kommo:GET /messages:detalhe]", {
      rawPreview: rawText.slice(0, 2500),
      firstIds: list.slice(0, 3).map((m) => m.id),
    });
  }

  if (!res.ok) {
    throw new Error(
      typeof body.error === "string" ? body.error : `Erro HTTP ${res.status}`,
    );
  }

  return list.map((m) => ({
    id: m.id,
    sender: m.sender === "agent" ? "agent" : "client",
    text: m.body ?? "",
    rawTimestamp: Number(m.timestamp) || 0,
  }));
};
