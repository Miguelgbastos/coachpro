import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

const getAuthHeaders = async (): Promise<HeadersInit> => {
  if (!supabase) return { "Content-Type": "application/json" };
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return { "Content-Type": "application/json" };
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
};

export const registerInstanceOnServer = async (payload: {
  instanceId: string;
  name?: string;
  phoneNumber?: string;
  status?: "connected" | "disconnected";
}): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `${API_BASE}/api/instances/${encodeURIComponent(payload.instanceId)}/register`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: payload.name,
          phoneNumber: payload.phoneNumber,
          status: payload.status ?? "connected",
        }),
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      console.warn(
        "[instances-api] register failed:",
        (body as { error?: string }).error || res.status,
      );
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[instances-api] register error:", error);
    return false;
  }
};
