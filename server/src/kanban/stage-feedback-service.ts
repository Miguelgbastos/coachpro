import { supabaseAdmin } from "../supabase-admin.js";
import type { AIStageFeedback, AIStageSuggestion } from "./types.js";
import {
  getSuggestionById,
  updateSuggestionStatus,
} from "./ai-stage-suggestion-service.js";
import { moveLeadToStage, getLeadById } from "./kanban-stage-service.js";
import { incrementMetric, evaluateEligibility } from "./transition-metrics-service.js";

const db = (): any => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  return supabaseAdmin;
};

export const approveSuggestion = async (params: {
  suggestionId: string;
  userId: string;
  note?: string;
}): Promise<{ feedback: AIStageFeedback; suggestion: AIStageSuggestion }> => {
  const suggestion = await getSuggestionById(params.suggestionId);
  if (!suggestion) throw new Error("Sugestão não encontrada");
  if (suggestion.status !== "pending") {
    throw new Error(`Sugestão já processada (status: ${suggestion.status})`);
  }
  if (suggestion.user_id !== params.userId) throw new Error("Acesso negado");

  await updateSuggestionStatus(suggestion.id, "approved");

  const { data: feedback, error } = await db()
    .from("ai_stage_feedback")
    .insert({
      suggestion_id: suggestion.id,
      lead_id: suggestion.lead_id,
      previous_stage_id: suggestion.current_stage_id,
      suggested_stage_id: suggestion.suggested_stage_id,
      final_stage_id: suggestion.suggested_stage_id,
      action: "approved",
      feedback_reason: params.note ?? null,
      acted_by_user_id: params.userId,
    })
    .select()
    .single();
  if (error) throw error;

  await moveLeadToStage({
    leadId: suggestion.lead_id,
    fromStageId: suggestion.current_stage_id,
    toStageId: suggestion.suggested_stage_id,
    changeSource: "ai_suggestion_approved",
    userId: params.userId,
    conversationId: suggestion.conversation_id,
    suggestionId: suggestion.id,
    feedbackId: (feedback as AIStageFeedback).id,
    reason: params.note ?? "Aprovado pelo usuário",
  });

  await incrementMetric(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
    "total_approved",
  );

  await evaluateEligibility(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
  ).catch(() => {});

  const updated = await getSuggestionById(suggestion.id);
  return { feedback: feedback as AIStageFeedback, suggestion: updated! };
};

export const rejectSuggestion = async (params: {
  suggestionId: string;
  userId: string;
  reason: string;
}): Promise<{ feedback: AIStageFeedback; suggestion: AIStageSuggestion }> => {
  const suggestion = await getSuggestionById(params.suggestionId);
  if (!suggestion) throw new Error("Sugestão não encontrada");
  if (suggestion.status !== "pending") {
    throw new Error(`Sugestão já processada (status: ${suggestion.status})`);
  }
  if (suggestion.user_id !== params.userId) throw new Error("Acesso negado");

  await updateSuggestionStatus(suggestion.id, "rejected");

  const { data: feedback, error } = await db()
    .from("ai_stage_feedback")
    .insert({
      suggestion_id: suggestion.id,
      lead_id: suggestion.lead_id,
      previous_stage_id: suggestion.current_stage_id,
      suggested_stage_id: suggestion.suggested_stage_id,
      final_stage_id: suggestion.current_stage_id,
      action: "rejected",
      feedback_reason: params.reason,
      acted_by_user_id: params.userId,
    })
    .select()
    .single();
  if (error) throw error;

  await incrementMetric(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
    "total_rejected",
  );

  await evaluateEligibility(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
  ).catch(() => {});

  const updated = await getSuggestionById(suggestion.id);
  return { feedback: feedback as AIStageFeedback, suggestion: updated! };
};

export const correctSuggestion = async (params: {
  suggestionId: string;
  userId: string;
  finalStageId: string;
  reason: string;
}): Promise<{ feedback: AIStageFeedback; suggestion: AIStageSuggestion }> => {
  const suggestion = await getSuggestionById(params.suggestionId);
  if (!suggestion) throw new Error("Sugestão não encontrada");
  if (suggestion.status !== "pending") {
    throw new Error(`Sugestão já processada (status: ${suggestion.status})`);
  }
  if (suggestion.user_id !== params.userId) throw new Error("Acesso negado");

  await updateSuggestionStatus(suggestion.id, "corrected");

  const { data: feedback, error } = await db()
    .from("ai_stage_feedback")
    .insert({
      suggestion_id: suggestion.id,
      lead_id: suggestion.lead_id,
      previous_stage_id: suggestion.current_stage_id,
      suggested_stage_id: suggestion.suggested_stage_id,
      final_stage_id: params.finalStageId,
      action: "corrected",
      feedback_reason: params.reason,
      acted_by_user_id: params.userId,
    })
    .select()
    .single();
  if (error) throw error;

  await moveLeadToStage({
    leadId: suggestion.lead_id,
    fromStageId: suggestion.current_stage_id,
    toStageId: params.finalStageId,
    changeSource: "ai_suggestion_approved",
    userId: params.userId,
    conversationId: suggestion.conversation_id,
    suggestionId: suggestion.id,
    feedbackId: (feedback as AIStageFeedback).id,
    reason: params.reason,
  });

  await incrementMetric(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
    "total_corrected",
  );

  await evaluateEligibility(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
  ).catch(() => {});

  const updated = await getSuggestionById(suggestion.id);
  return { feedback: feedback as AIStageFeedback, suggestion: updated! };
};
