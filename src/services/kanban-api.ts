import { supabase } from "../lib/supabase";

const API_BASE = import.meta.env.VITE_API_URL || "";

async function getAuthHeaders(): Promise<HeadersInit> {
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
}

async function api<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/kanban${path}`, {
    ...options,
    headers: { ...headers, ...(options?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Erro ${res.status}`);
  }
  return res.json();
}

// ── Types ──

export interface PipelineStage {
  id: string;
  pipeline_id: string;
  name: string;
  slug: string;
  color: string;
  position: number;
  is_terminal: boolean;
  terminal_type: "won" | "lost" | null;
}

export interface Lead {
  id: string;
  user_id: string;
  conversation_id: string | null;
  pipeline_id: string;
  stage_id: string;
  contact_name: string;
  contact_jid: string | null;
  instance_id: string | null;
  value_cents: number;
  notes: string | null;
  expected_close_date: string | null;
  lost_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIStageSuggestion {
  id: string;
  lead_id: string;
  conversation_id: string | null;
  current_stage_id: string;
  suggested_stage_id: string;
  confidence: number;
  reasons: string[];
  objections: string[];
  closing_score: number | null;
  next_best_action: string | null;
  risk_flags: string[];
  model_name: string | null;
  status: string;
  created_at: string;
}

export interface AITransitionMetrics {
  id: string;
  from_stage_id: string;
  to_stage_id: string;
  total_suggestions: number;
  total_approved: number;
  total_rejected: number;
  total_corrected: number;
  total_auto_applied: number;
  total_reverted_after_auto: number;
  average_confidence: number;
  approval_rate: number;
  correction_rate: number;
  reversal_rate: number;
  automation_eligible: boolean;
  automation_enabled: boolean;
}

export interface AutomationPolicy {
  id: string;
  from_stage_id: string;
  to_stage_id: string;
  mode: string;
  min_confidence_threshold: number;
  min_review_count: number;
  min_approval_rate: number;
  max_reversal_rate: number;
  always_require_human: boolean;
  active: boolean;
}

export interface KanbanChangeLog {
  id: string;
  lead_id: string;
  from_stage_id: string;
  to_stage_id: string;
  change_source: string;
  suggestion_id: string | null;
  reason: string | null;
  created_at: string;
  changed_by_user_id: string | null;
}

// ── Pipeline ──

export const ensurePipeline = () =>
  api<{ pipelineId: string; stages: PipelineStage[] }>("/pipeline/ensure", {
    method: "POST",
  });

export const syncConversationsToLeads = () =>
  api<{ created: number; total: number }>("/leads/sync-conversations", {
    method: "POST",
  });

export const getPipeline = () =>
  api<{ pipeline: { id: string; name: string } | null; stages: PipelineStage[] }>(
    "/pipeline",
  );

// ── Leads ──

export const getLeads = (pipelineId: string) =>
  api<Lead[]>(`/leads?pipelineId=${pipelineId}`);

export const getLead = (id: string) => api<Lead>(`/leads/${id}`);

export const createLead = (params: {
  pipelineId: string;
  stageId: string;
  conversationId?: string;
  contactName: string;
  contactJid?: string;
  instanceId?: string;
}) =>
  api<Lead>("/leads", {
    method: "POST",
    body: JSON.stringify(params),
  });

export const moveLead = (id: string, toStageId: string, reason?: string) =>
  api<{ lead: Lead; log: KanbanChangeLog }>(`/leads/${id}/move`, {
    method: "POST",
    body: JSON.stringify({ toStageId, reason }),
  });

export const getLeadHistory = (id: string) =>
  api<KanbanChangeLog[]>(`/leads/${id}/history`);

// ── AI Suggestions ──

export const analyzeStageSuggestion = (params: {
  leadId: string;
  conversationId: string;
  messages: Array<{ sender: string; text: string }>;
  criteriaContext?: string;
}) =>
  api<{
    suggestion: AIStageSuggestion;
    autoApplied: boolean;
    automationReason: string;
  }>("/ai/stage-suggestions/analyze", {
    method: "POST",
    body: JSON.stringify(params),
  });

export const getSuggestions = (leadId: string) =>
  api<AIStageSuggestion[]>(`/ai/stage-suggestions?leadId=${leadId}`);

export const getPendingSuggestion = (leadId: string) =>
  api<AIStageSuggestion | null>(`/ai/stage-suggestions/${leadId}/pending`);

export const getPendingSuggestionsBatch = (leadIds: string[]) =>
  api<Record<string, AIStageSuggestion>>("/ai/stage-suggestions/pending-batch", {
    method: "POST",
    body: JSON.stringify({ leadIds }),
  });

export const approveSuggestion = (id: string, note?: string) =>
  api<{ feedback: unknown; suggestion: AIStageSuggestion }>(
    `/ai/stage-suggestions/${id}/approve`,
    { method: "POST", body: JSON.stringify({ note }) },
  );

export const rejectSuggestion = (id: string, reason: string) =>
  api<{ feedback: unknown; suggestion: AIStageSuggestion }>(
    `/ai/stage-suggestions/${id}/reject`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );

export const correctSuggestion = (
  id: string,
  finalStageId: string,
  reason: string,
) =>
  api<{ feedback: unknown; suggestion: AIStageSuggestion }>(
    `/ai/stage-suggestions/${id}/correct`,
    { method: "POST", body: JSON.stringify({ finalStageId, reason }) },
  );

// ── Metrics & Policies ──

export const getTransitionMetrics = () =>
  api<AITransitionMetrics[]>("/ai/transition-metrics");

export const getAutomationPolicies = () =>
  api<AutomationPolicy[]>("/ai/automation-policies");

export const updateAutomationPolicy = (params: {
  fromStageId: string;
  toStageId: string;
  mode?: string;
  min_confidence_threshold?: number;
  min_review_count?: number;
  min_approval_rate?: number;
  max_reversal_rate?: number;
  always_require_human?: boolean;
}) =>
  api<AutomationPolicy>("/ai/automation-policies", {
    method: "PATCH",
    body: JSON.stringify(params),
  });
