import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

const getAuthHeaders = async (): Promise<HeadersInit> => {
  if (!supabase) return {};
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
};

type SessionMetaPayload = {
  contactName?: string;
  lastMessage?: string;
  lastMessageTimestamp?: number;
  profilePicture?: string | null;
  markedAsSale?: boolean;
  customPrompt?: string | null;
};

export const persistHeatmapViaApi = async (params: {
  sessionId: string;
  heatmap: Record<string, unknown>;
  session?: SessionMetaPayload;
}): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/conversations/metrics/heatmap`, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      console.warn("[metrics-api] heatmap:", res.status, body);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[metrics-api] heatmap:", err);
    return false;
  }
};

export const persistAnalysisViaApi = async (params: {
  sessionId: string;
  analysis: Record<string, unknown>;
  session?: SessionMetaPayload;
}): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/conversations/metrics/analysis`, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      console.warn("[metrics-api] analysis:", res.status, body);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[metrics-api] analysis:", err);
    return false;
  }
};
