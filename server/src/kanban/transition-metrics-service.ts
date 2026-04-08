import { supabaseAdmin } from "../supabase-admin.js";
import type { AITransitionMetrics, AutomationPolicy } from "./types.js";
import { getPolicy } from "./stage-transition-policy-service.js";

const db = (): any => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  return supabaseAdmin;
};

export const getOrCreateMetrics = async (
  userId: string,
  fromStageId: string,
  toStageId: string,
): Promise<AITransitionMetrics> => {
  const { data: existing, error: fetchError } = await db()
    .from("ai_transition_metrics")
    .select("*")
    .eq("user_id", userId)
    .eq("from_stage_id", fromStageId)
    .eq("to_stage_id", toStageId)
    .single();

  if (existing) return existing as AITransitionMetrics;
  if (fetchError && fetchError.code !== "PGRST116") throw fetchError;

  const { data, error } = await db()
    .from("ai_transition_metrics")
    .insert({
      user_id: userId,
      from_stage_id: fromStageId,
      to_stage_id: toStageId,
    })
    .select()
    .single();
  if (error) throw error;
  return data as AITransitionMetrics;
};

export const incrementMetric = async (
  userId: string,
  fromStageId: string,
  toStageId: string,
  field:
    | "total_suggestions"
    | "total_approved"
    | "total_rejected"
    | "total_corrected"
    | "total_auto_applied"
    | "total_reverted_after_auto",
  confidence?: number,
): Promise<void> => {
  const metrics = await getOrCreateMetrics(userId, fromStageId, toStageId);

  const newVal = (metrics[field] as number) + 1;
  const updates: Record<string, unknown> = { [field]: newVal };

  if (field === "total_suggestions" && confidence !== undefined) {
    const oldTotal = metrics.total_suggestions;
    const oldAvg = Number(metrics.average_confidence) || 0;
    updates.average_confidence =
      oldTotal > 0
        ? (oldAvg * oldTotal + confidence) / (oldTotal + 1)
        : confidence;
  }

  const totalReviewed =
    (field === "total_approved" ? newVal : metrics.total_approved) +
    (field === "total_rejected" ? newVal : metrics.total_rejected) +
    (field === "total_corrected" ? newVal : metrics.total_corrected);

  if (totalReviewed > 0) {
    updates.approval_rate =
      (field === "total_approved" ? newVal : metrics.total_approved) / totalReviewed;
    updates.correction_rate =
      (field === "total_corrected" ? newVal : metrics.total_corrected) / totalReviewed;
  }

  const totalAuto = field === "total_auto_applied" ? newVal : metrics.total_auto_applied;
  const totalReverted = field === "total_reverted_after_auto" ? newVal : metrics.total_reverted_after_auto;
  updates.reversal_rate = totalAuto > 0 ? totalReverted / totalAuto : 0;

  updates.last_evaluated_at = new Date().toISOString();

  const { error } = await db()
    .from("ai_transition_metrics")
    .update(updates)
    .eq("id", metrics.id);
  if (error) throw error;
};

export const evaluateEligibility = async (
  userId: string,
  fromStageId: string,
  toStageId: string,
): Promise<boolean> => {
  const metrics = await getOrCreateMetrics(userId, fromStageId, toStageId);
  const policy = await getPolicy(userId, fromStageId, toStageId);

  if (!policy) return false;

  const totalReviewed =
    metrics.total_approved + metrics.total_rejected + metrics.total_corrected;

  const eligible =
    totalReviewed >= policy.min_review_count &&
    Number(metrics.approval_rate) >= policy.min_approval_rate &&
    Number(metrics.average_confidence) >= policy.min_confidence_threshold &&
    Number(metrics.reversal_rate) <= policy.max_reversal_rate;

  if (metrics.automation_eligible !== eligible) {
    const { error } = await db()
      .from("ai_transition_metrics")
      .update({
        automation_eligible: eligible,
        last_evaluated_at: new Date().toISOString(),
      })
      .eq("id", metrics.id);
    if (error) throw error;
  }

  return eligible;
};

export const getAllMetrics = async (
  userId: string,
): Promise<AITransitionMetrics[]> => {
  const { data, error } = await db()
    .from("ai_transition_metrics")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as AITransitionMetrics[];
};
