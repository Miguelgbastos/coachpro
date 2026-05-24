import type {
  ChatSession,
  DashboardDataForInsights,
  DashboardInsightsResult,
} from "@/types";
import type { ConnectionInstance } from "@/components/sidebar/types";
import { supabase } from "@/src/lib/supabase";

const apiBase = (): string =>
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

/**
 * Get auth token from Supabase session
 */
async function getAuthToken(): Promise<string> {
  if (!supabase) throw new Error("Supabase não configurado");
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error("Não autenticado");
  return data.session.access_token;
}

/**
 * Gera insights do dashboard via backend (chave Gemini só no servidor).
 */
export type UsageBySource = {
  heatmaps: number;
  classicAnalyses: number;
  widgetAnalyses: number;
  totalAnalyses: number;
};

export type HeatmapAverage = {
  estrutura: number;
  spiced: number;
  solucao: number;
  objeções: number;
  rapport: number;
  nota_final: number;
};

export type DashboardSummary = {
  totalSessions: number;
  totalAnalyses: number;
  totalHeatmaps: number;
  analysesUsedThisMonth: number;
  sessionsBySource: Record<string, number>;
  usageBySource: Record<string, UsageBySource>;
  averageHeatmapBySource: Record<string, HeatmapAverage>;
  overallAverageHeatmap: number | null;
};

export type DashboardDataPayload = {
  userId: string;
  sessions: ChatSession[];
  connections: ConnectionInstance[];
  hasKommoWebhook: boolean;
  summary: DashboardSummary;
};

export async function fetchConversationStats(): Promise<{
  total: number;
  kommo: number;
} | null> {
  try {
    const token = await getAuthToken();
    const base = apiBase();
    const res = await fetch(`${base}/api/conversations/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return (await res.json()) as { total: number; kommo: number };
  } catch {
    return null;
  }
}

export async function searchConversations(
  query: string,
): Promise<ChatSession[]> {
  const term = query.trim();
  if (!term) return [];
  try {
    const token = await getAuthToken();
    const base = apiBase();
    const res = await fetch(
      `${base}/api/conversations/search?q=${encodeURIComponent(term)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) return [];
    const body = (await res.json()) as {
      results?: Array<{
        instance_id: string;
        contact_jid: string;
        contact_name: string;
        last_message: string | null;
        last_message_timestamp: number | null;
      }>;
    };
    return (body.results || []).map((row) => {
      const ts = Number(row.last_message_timestamp || 0) || 0;
      const canonicalId =
        row.instance_id === "kommo" && /^kommo:\d+$/i.test(row.contact_jid)
          ? `kommo-kommo:${row.contact_jid.replace(/^kommo:/i, "")}`
          : `${row.instance_id}-${row.contact_jid}`;
      return {
        id: canonicalId,
        contactName: row.contact_name || "",
        lastMessage: row.last_message || "",
        timestamp: ts
          ? new Date(ts).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "",
        lastMessageTimestamp: ts,
        messages: [],
        analysisHistory: [],
        heatmapHistory: [],
        contactJid: row.contact_jid,
      } satisfies ChatSession;
    });
  } catch {
    return [];
  }
}

export async function fetchDashboardData(): Promise<DashboardDataPayload | null> {
  try {
    const token = await getAuthToken();
    const base = apiBase();
    const url = `${base}/api/dashboard/data`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as DashboardDataPayload;
  } catch {
    return null;
  }
}

export async function fetchDashboardInsights(
  data: DashboardDataForInsights,
): Promise<DashboardInsightsResult> {
  const base = apiBase();
  const res = await fetch(`${base}/api/dashboard/insights`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
  return res.json();
}

/**
 * Generates a new embed link for the dashboard
 */
export async function generateDashboardEmbedLink(): Promise<{ embed_token: string; id: string }> {
  const token = await getAuthToken();
  const base = apiBase();
  const res = await fetch(`${base}/api/generate-embed-link`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
  return res.json();
}

/**
 * Gets the current embed link for the user
 */
export async function getDashboardEmbedLink(): Promise<{ embed_token: string; id: string } | null> {
  const token = await getAuthToken();
  const base = apiBase();
  const res = await fetch(`${base}/api/embed-link`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    if (res.status === 401) return null;
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
  const data = await res.json();
  return Object.keys(data).length > 0 ? data : null;
}

/**
 * Revokes the current embed link
 */
export async function revokeDashboardEmbedLink(): Promise<void> {
  const token = await getAuthToken();
  const base = apiBase();
  const res = await fetch(`${base}/api/embed-link`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
}
