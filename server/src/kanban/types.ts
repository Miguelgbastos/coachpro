export type SuggestionStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "corrected"
  | "auto_applied"
  | "expired";

export type FeedbackAction = "approved" | "rejected" | "corrected";

export type ChangeSource =
  | "human_manual"
  | "ai_suggestion_approved"
  | "ai_auto"
  | "system_rule"
  | "integration";

export type AutomationMode =
  | "manual_only"
  | "suggestion_only"
  | "auto_when_eligible"
  | "fully_auto";

export type TerminalType = "won" | "lost";

export interface PipelineStage {
  id: string;
  pipeline_id: string;
  user_id: string;
  name: string;
  slug: string;
  color: string;
  position: number;
  is_terminal: boolean;
  terminal_type: TerminalType | null;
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
  user_id: string;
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
  raw_payload: Record<string, unknown> | null;
  status: SuggestionStatus;
  created_at: string;
  updated_at: string;
}

export interface AIStageFeedback {
  id: string;
  suggestion_id: string;
  lead_id: string;
  previous_stage_id: string;
  suggested_stage_id: string;
  final_stage_id: string;
  action: FeedbackAction;
  feedback_reason: string | null;
  acted_by_user_id: string | null;
  acted_at: string;
}

export interface AITransitionMetrics {
  id: string;
  user_id: string;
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
  last_evaluated_at: string | null;
  automation_eligible: boolean;
  automation_enabled: boolean;
}

export interface AutomationPolicy {
  id: string;
  user_id: string;
  from_stage_id: string;
  to_stage_id: string;
  mode: AutomationMode;
  min_confidence_threshold: number;
  min_review_count: number;
  min_approval_rate: number;
  max_reversal_rate: number;
  always_require_human: boolean;
  active: boolean;
}

export interface KanbanStageChangeLog {
  id: string;
  lead_id: string;
  conversation_id: string | null;
  from_stage_id: string;
  to_stage_id: string;
  change_source: ChangeSource;
  suggestion_id: string | null;
  feedback_id: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  changed_by_user_id: string | null;
  created_at: string;
}

export interface AISuggestionPayload {
  suggested_stage: string;
  confidence: number;
  reasons: string[];
  closing_score: number;
  objections: string[];
  next_best_action: string;
  risk_flags: string[];
}
