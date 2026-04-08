import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

export interface UserPlan {
  channelsLimit: number;
  leadsPerMonth: number;
  leadsAuditedThisMonth: number;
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
      leadsPerMonth: data.leadsPerMonth ?? 0,
      leadsAuditedThisMonth: data.leadsAuditedThisMonth ?? 0,
      periodEnd: data.periodEnd ?? null,
      hasPlan: data.hasPlan ?? false,
    };
  } catch {
    return null;
  }
}

export async function incrementLeadUsage(): Promise<number | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/usage/increment`, {
      method: "POST",
      headers,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.leadsAuditedThisMonth ?? null;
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
  leadsPerMonth: number
): Promise<{ initPoint: string } | null> {
  try {
    const headers = await getAuthHeaders();
    console.log("[v0] Enviando checkout request:", { API_BASE, channels, leadsPerMonth });
    const res = await fetch(`${API_BASE}/api/checkout/create`, {
      method: "POST",
      headers,
      body: JSON.stringify({ channels, leadsPerMonth }),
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
