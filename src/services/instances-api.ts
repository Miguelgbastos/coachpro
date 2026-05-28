import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

export type DbInstanceRow = {
  id?: string;
  user_id: string;
  instance_id: string;
  name?: string;
  status?: string;
  phone_number?: string | null;
  connected_at?: string | null;
  updated_at?: string | null;
};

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

const parseError = async (res: Response): Promise<string> => {
  const body = await res.json().catch(() => ({}));
  return (body as { error?: string }).error || `HTTP ${res.status}`;
};

export const listInstancesOnServer = async (): Promise<DbInstanceRow[]> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/instances/records`, {
      method: "GET",
      headers,
    });
    if (!res.ok) {
      console.warn("[instances-api] list failed:", await parseError(res));
      return [];
    }
    const body = (await res.json()) as { instances?: DbInstanceRow[] };
    return body.instances ?? [];
  } catch (error) {
    console.warn("[instances-api] list error:", error);
    return [];
  }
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
      console.warn("[instances-api] register failed:", await parseError(res));
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[instances-api] register error:", error);
    return false;
  }
};

export const updateInstanceStatusOnServer = async (payload: {
  instanceId: string;
  status: "connected" | "disconnected";
}): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `${API_BASE}/api/instances/${encodeURIComponent(payload.instanceId)}/status`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status: payload.status }),
      },
    );
    if (!res.ok) {
      console.warn(
        "[instances-api] status update failed:",
        await parseError(res),
      );
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[instances-api] status update error:", error);
    return false;
  }
};

export const removeInstanceOnServer = async (
  instanceId: string,
): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `${API_BASE}/api/instances/${encodeURIComponent(instanceId)}/record`,
      {
        method: "DELETE",
        headers,
      },
    );
    if (!res.ok) {
      console.warn("[instances-api] delete failed:", await parseError(res));
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[instances-api] delete error:", error);
    return false;
  }
};
