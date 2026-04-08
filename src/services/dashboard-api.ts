import type { DashboardDataForInsights, DashboardInsightsResult } from "@/types";
import { supabase } from "@/src/lib/supabase";

function getApiBaseUrl(): string {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (typeof window !== "undefined" && window.location?.hostname)
    return `${window.location.protocol}//${window.location.hostname}:3000`;
  return "http://localhost:3000";
}
const API_BASE_URL = getApiBaseUrl();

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
export async function fetchDashboardInsights(
  data: DashboardDataForInsights,
): Promise<DashboardInsightsResult> {
  const res = await fetch(`${API_BASE_URL}/api/dashboard/insights`, {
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
  const res = await fetch(`${API_BASE_URL}/api/dashboard/generate-embed-link`, {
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
  const res = await fetch(`${API_BASE_URL}/api/dashboard/embed-link`, {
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
  const res = await fetch(`${API_BASE_URL}/api/dashboard/embed-link`, {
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
