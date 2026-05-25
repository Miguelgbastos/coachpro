import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

export interface UserPlan {
  channelsLimit: number;
  analysesPerMonth: number;
  analysesUsedThisMonth: number;
  currentUsages: number;
  periodEnd: string | null;
  hasPlan: boolean;
}

async function getAuthHeaders(): Promise<HeadersInit> {
  if (!supabase) return {};
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export async function fetchPlan(): Promise<UserPlan | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/me/plan`, { headers });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      console.warn("[plan-api] GET /api/me/plan falhou:", res.status, body);
      return null;
    }
    const data = await res.json();
    return {
      channelsLimit: data.channelsLimit ?? 0,
      analysesPerMonth: data.analysesPerMonth ?? 0,
      analysesUsedThisMonth: data.analysesUsedThisMonth ?? 0,
      currentUsages:
        data.currentUsages ??
        Math.max(
          Number(data.analysesPerMonth ?? 0) -
            Number(data.analysesUsedThisMonth ?? 0),
          0,
        ),
      periodEnd: data.periodEnd ?? null,
      hasPlan: data.hasPlan ?? false,
    };
  } catch {
    return null;
  }
}

type IncrementUsageParams = {
  source?: "app_classic" | "app_heatmap" | "app_full_analysis" | "kommo_widget" | "kommo_note";
  conversationId?: string;
  leadId?: string | number;
  instanceId?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
};

export async function incrementAnalysisUsage(
  params?: IncrementUsageParams,
): Promise<number | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/usage/increment`, {
      method: "POST",
      headers,
      body: JSON.stringify(params || {}),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.analysesUsedThisMonth ?? null;
  } catch {
    return null;
  }
}

export async function claimPendingSubscription(): Promise<boolean> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/me/claim-pending`, {
      method: "POST",
      headers,
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data.claimed === true;
  } catch {
    return false;
  }
}

export async function createCheckout(
  channels: number,
  analysesPerMonth: number
): Promise<{ initPoint: string } | null> {
  try {
    const headers = await getAuthHeaders();
    console.log("[v0] Enviando checkout request:", {
      API_BASE,
      channels,
      analysesPerMonth,
    });
    const res = await fetch(`${API_BASE}/api/checkout/create`, {
      method: "POST",
      headers,
      body: JSON.stringify({ channels, analysesPerMonth }),
    });
    console.log("[v0] Resposta do servidor:", { status: res.status, statusText: res.statusText });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.log("[v0] Erro response:", err);
      throw new Error(err.error || "Erro ao criar checkout");
    }
    const data = await res.json();
    console.log("[v0] Checkout data:", data);
    return data.initPoint ? { initPoint: data.initPoint } : null;
  } catch (err: any) {
    console.log("[v0] Catch error:", err.message);
    throw err;
  }
}
