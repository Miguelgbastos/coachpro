import { supabaseAdmin } from "../supabase-admin.js";
import type {
  AutomationPolicy,
  AITransitionMetrics,
  PipelineStage,
  AIStageSuggestion,
} from "./types.js";
import { getStageById } from "./kanban-stage-service.js";

const db = (): any => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  return supabaseAdmin;
};

export const getPolicy = async (
  userId: string,
  fromStageId: string,
  toStageId: string,
): Promise<AutomationPolicy | null> => {
  const { data, error } = await db()
    .from("automation_policies")
    .select("*")
    .eq("user_id", userId)
    .eq("from_stage_id", fromStageId)
    .eq("to_stage_id", toStageId)
    .eq("active", true)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as AutomationPolicy) ?? null;
};

export const getMetrics = async (
  userId: string,
  fromStageId: string,
  toStageId: string,
): Promise<AITransitionMetrics | null> => {
  const { data, error } = await db()
    .from("ai_transition_metrics")
    .select("*")
    .eq("user_id", userId)
    .eq("from_stage_id", fromStageId)
    .eq("to_stage_id", toStageId)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as AITransitionMetrics) ?? null;
};

export type TransitionDecision = {
  allowed: boolean;
  autoApply: boolean;
  reason: string;
};

export const evaluateTransition = async (
  suggestion: AIStageSuggestion,
): Promise<TransitionDecision> => {
  const toStage = await getStageById(suggestion.suggested_stage_id);
  if (!toStage) {
    return { allowed: false, autoApply: false, reason: "Estágio destino não encontrado" };
  }

  if (toStage.terminal_type === "won") {
    return {
      allowed: true,
      autoApply: false,
      reason: 'Transição para "ganhou" requer confirmação humana',
    };
  }

  const fromStage = await getStageById(suggestion.current_stage_id);
  if (fromStage && toStage.position < fromStage.position && !toStage.is_terminal) {
    return {
      allowed: true,
      autoApply: false,
      reason: "Regressão de estágio requer confirmação humana",
    };
  }

  const policy = await getPolicy(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
  );

  if (!policy) {
    return { allowed: true, autoApply: false, reason: "Sem política configurada — modo sugestão" };
  }

  if (policy.mode === "manual_only") {
    return { allowed: false, autoApply: false, reason: "Transição é apenas manual" };
  }

  if (policy.always_require_human) {
    return { allowed: true, autoApply: false, reason: "Política exige revisão humana" };
  }

  if (policy.mode === "suggestion_only") {
    return { allowed: true, autoApply: false, reason: "Modo sugestão apenas" };
  }

  if (suggestion.confidence < policy.min_confidence_threshold) {
    return {
      allowed: true,
      autoApply: false,
      reason: `Confiança (${suggestion.confidence}) abaixo do threshold (${policy.min_confidence_threshold})`,
    };
  }

  if (policy.mode === "fully_auto") {
    return { allowed: true, autoApply: true, reason: "Modo automação total" };
  }

  if (policy.mode === "auto_when_eligible") {
    const metrics = await getMetrics(
      suggestion.user_id,
      suggestion.current_stage_id,
      suggestion.suggested_stage_id,
    );

    if (!metrics || !metrics.automation_eligible) {
      return {
        allowed: true,
        autoApply: false,
        reason: "Transição ainda não elegível para automação",
      };
    }

    if (!metrics.automation_enabled) {
      return {
        allowed: true,
        autoApply: false,
        reason: "Automação elegível mas não habilitada",
      };
    }

    return { allowed: true, autoApply: true, reason: "Automação autorizada e elegível" };
  }

  return { allowed: true, autoApply: false, reason: "Fallback para sugestão" };
};

export const getAllPolicies = async (
  userId: string,
): Promise<AutomationPolicy[]> => {
  const { data, error } = await db()
    .from("automation_policies")
    .select("*")
    .eq("user_id", userId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as AutomationPolicy[];
};

export const upsertPolicy = async (params: {
  userId: string;
  fromStageId: string;
  toStageId: string;
  updates: Partial<
    Pick<
      AutomationPolicy,
      | "mode"
      | "min_confidence_threshold"
      | "min_review_count"
      | "min_approval_rate"
      | "max_reversal_rate"
      | "always_require_human"
      | "active"
    >
  >;
}): Promise<AutomationPolicy> => {
  const existing = await getPolicy(params.userId, params.fromStageId, params.toStageId);

  if (existing) {
    const { data, error } = await db()
      .from("automation_policies")
      .update(params.updates)
      .eq("id", existing.id)
      .select()
      .single();
    if (error) throw error;
    return data as AutomationPolicy;
  }

  const { data, error } = await db()
    .from("automation_policies")
    .insert({
      user_id: params.userId,
      from_stage_id: params.fromStageId,
      to_stage_id: params.toStageId,
      ...params.updates,
    })
    .select()
    .single();
  if (error) throw error;
  return data as AutomationPolicy;
};
