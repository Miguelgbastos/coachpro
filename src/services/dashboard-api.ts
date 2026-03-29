import type { DashboardDataForInsights, DashboardInsightsResult } from "@/types";

function getApiBaseUrl(): string {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (typeof window !== "undefined" && window.location?.hostname)
    return `${window.location.protocol}//${window.location.hostname}:3000`;
  return "http://localhost:3000";
}
const API_BASE_URL = getApiBaseUrl();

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
