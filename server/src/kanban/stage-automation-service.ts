import type { AIStageSuggestion } from "./types.js";
import { evaluateTransition } from "./stage-transition-policy-service.js";
import { moveLeadToStage } from "./kanban-stage-service.js";
import { updateSuggestionStatus } from "./ai-stage-suggestion-service.js";
import { incrementMetric } from "./transition-metrics-service.js";

export interface AutomationResult {
  autoApplied: boolean;
  reason: string;
  suggestion: AIStageSuggestion;
}

export const processNewSuggestion = async (
  suggestion: AIStageSuggestion,
): Promise<AutomationResult> => {
  if (suggestion.current_stage_id === suggestion.suggested_stage_id) {
    await updateSuggestionStatus(suggestion.id, "expired");
    return {
      autoApplied: false,
      reason: "Estágio sugerido é o mesmo que o atual",
      suggestion: { ...suggestion, status: "expired" },
    };
  }

  await incrementMetric(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
    "total_suggestions",
    suggestion.confidence,
  );

  const decision = await evaluateTransition(suggestion);

  if (!decision.allowed) {
    await updateSuggestionStatus(suggestion.id, "expired");
    return {
      autoApplied: false,
      reason: decision.reason,
      suggestion: { ...suggestion, status: "expired" },
    };
  }

  if (!decision.autoApply) {
    return {
      autoApplied: false,
      reason: decision.reason,
      suggestion,
    };
  }

  await updateSuggestionStatus(suggestion.id, "auto_applied");

  await moveLeadToStage({
    leadId: suggestion.lead_id,
    fromStageId: suggestion.current_stage_id,
    toStageId: suggestion.suggested_stage_id,
    changeSource: "ai_auto",
    userId: suggestion.user_id,
    conversationId: suggestion.conversation_id,
    suggestionId: suggestion.id,
    reason: `Automação: ${decision.reason} (confiança: ${suggestion.confidence})`,
  });

  await incrementMetric(
    suggestion.user_id,
    suggestion.current_stage_id,
    suggestion.suggested_stage_id,
    "total_auto_applied",
  );

  return {
    autoApplied: true,
    reason: decision.reason,
    suggestion: { ...suggestion, status: "auto_applied" },
  };
};
