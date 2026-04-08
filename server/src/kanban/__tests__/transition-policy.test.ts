/**
 * Testes unitários para a lógica de transição de estágios.
 *
 * Para executar: npx tsx --test server/src/kanban/__tests__/transition-policy.test.ts
 * (ou integre no seu test runner preferido)
 *
 * Estes testes validam a lógica pura de decisão sem depender do Supabase.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

// ── Tipos usados nos testes ──

type SuggestionStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "corrected"
  | "auto_applied"
  | "expired";

interface MockSuggestion {
  id: string;
  user_id: string;
  lead_id: string;
  conversation_id: string | null;
  current_stage_id: string;
  suggested_stage_id: string;
  confidence: number;
  status: SuggestionStatus;
}

interface MockPolicy {
  mode: string;
  min_confidence_threshold: number;
  min_review_count: number;
  min_approval_rate: number;
  max_reversal_rate: number;
  always_require_human: boolean;
}

interface MockMetrics {
  total_suggestions: number;
  total_approved: number;
  total_rejected: number;
  total_corrected: number;
  total_auto_applied: number;
  total_reverted_after_auto: number;
  average_confidence: number;
  approval_rate: number;
  reversal_rate: number;
  automation_eligible: boolean;
  automation_enabled: boolean;
}

interface MockStage {
  id: string;
  position: number;
  is_terminal: boolean;
  terminal_type: "won" | "lost" | null;
}

// ── Lógica de decisão pura (extraída do service) ──

const evaluateTransitionPure = (
  suggestion: MockSuggestion,
  toStage: MockStage,
  fromStage: MockStage | null,
  policy: MockPolicy | null,
  metrics: MockMetrics | null,
): { allowed: boolean; autoApply: boolean; reason: string } => {
  if (toStage.terminal_type === "won") {
    return { allowed: true, autoApply: false, reason: "Transição para ganhou requer humano" };
  }

  if (fromStage && toStage.position < fromStage.position && !toStage.is_terminal) {
    return { allowed: true, autoApply: false, reason: "Regressão requer humano" };
  }

  if (!policy) {
    return { allowed: true, autoApply: false, reason: "Sem política — sugestão" };
  }

  if (policy.mode === "manual_only") {
    return { allowed: false, autoApply: false, reason: "Apenas manual" };
  }

  if (policy.always_require_human) {
    return { allowed: true, autoApply: false, reason: "Exige humano" };
  }

  if (policy.mode === "suggestion_only") {
    return { allowed: true, autoApply: false, reason: "Modo sugestão" };
  }

  if (suggestion.confidence < policy.min_confidence_threshold) {
    return { allowed: true, autoApply: false, reason: "Confiança baixa" };
  }

  if (policy.mode === "fully_auto") {
    return { allowed: true, autoApply: true, reason: "Auto total" };
  }

  if (policy.mode === "auto_when_eligible") {
    if (!metrics || !metrics.automation_eligible) {
      return { allowed: true, autoApply: false, reason: "Não elegível" };
    }
    if (!metrics.automation_enabled) {
      return { allowed: true, autoApply: false, reason: "Elegível mas não habilitada" };
    }
    return { allowed: true, autoApply: true, reason: "Auto elegível" };
  }

  return { allowed: true, autoApply: false, reason: "Fallback" };
};

const checkEligibility = (metrics: MockMetrics, policy: MockPolicy): boolean => {
  const totalReviewed =
    metrics.total_approved + metrics.total_rejected + metrics.total_corrected;
  return (
    totalReviewed >= policy.min_review_count &&
    metrics.approval_rate >= policy.min_approval_rate &&
    metrics.average_confidence >= policy.min_confidence_threshold &&
    metrics.reversal_rate <= policy.max_reversal_rate
  );
};

const recalcRates = (m: MockMetrics) => {
  const total = m.total_approved + m.total_rejected + m.total_corrected;
  return {
    approval_rate: total > 0 ? m.total_approved / total : 0,
    correction_rate: total > 0 ? m.total_corrected / total : 0,
    reversal_rate: m.total_auto_applied > 0
      ? m.total_reverted_after_auto / m.total_auto_applied
      : 0,
  };
};

// ── Testes ──

describe("Transition Policy — Decisão de transição", () => {
  const baseSuggestion: MockSuggestion = {
    id: "s1",
    user_id: "u1",
    lead_id: "l1",
    conversation_id: "c1",
    current_stage_id: "stage_a",
    suggested_stage_id: "stage_b",
    confidence: 0.9,
    status: "pending",
  };

  const normalStageFrom: MockStage = { id: "stage_a", position: 2, is_terminal: false, terminal_type: null };
  const normalStageTo: MockStage = { id: "stage_b", position: 3, is_terminal: false, terminal_type: null };
  const wonStage: MockStage = { id: "stage_won", position: 6, is_terminal: true, terminal_type: "won" };
  const lostStage: MockStage = { id: "stage_lost", position: 7, is_terminal: true, terminal_type: "lost" };

  it("bloqueia automação para estágio 'ganhou'", () => {
    const result = evaluateTransitionPure(
      { ...baseSuggestion, suggested_stage_id: "stage_won" },
      wonStage,
      normalStageFrom,
      null,
      null,
    );
    assert.equal(result.autoApply, false);
    assert.equal(result.allowed, true);
  });

  it("bloqueia automação para regressão", () => {
    const stageBack: MockStage = { id: "stage_back", position: 1, is_terminal: false, terminal_type: null };
    const result = evaluateTransitionPure(baseSuggestion, stageBack, normalStageFrom, null, null);
    assert.equal(result.autoApply, false);
  });

  it("retorna manual_only corretamente", () => {
    const policy: MockPolicy = {
      mode: "manual_only",
      min_confidence_threshold: 0.85,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: false,
    };
    const result = evaluateTransitionPure(baseSuggestion, normalStageTo, normalStageFrom, policy, null);
    assert.equal(result.allowed, false);
    assert.equal(result.autoApply, false);
  });

  it("respeita always_require_human", () => {
    const policy: MockPolicy = {
      mode: "auto_when_eligible",
      min_confidence_threshold: 0.85,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: true,
    };
    const result = evaluateTransitionPure(baseSuggestion, normalStageTo, normalStageFrom, policy, null);
    assert.equal(result.autoApply, false);
    assert.equal(result.allowed, true);
  });

  it("aplica automaticamente em fully_auto com confiança suficiente", () => {
    const policy: MockPolicy = {
      mode: "fully_auto",
      min_confidence_threshold: 0.85,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: false,
    };
    const result = evaluateTransitionPure(baseSuggestion, normalStageTo, normalStageFrom, policy, null);
    assert.equal(result.autoApply, true);
  });

  it("bloqueia automação quando confiança é baixa", () => {
    const policy: MockPolicy = {
      mode: "fully_auto",
      min_confidence_threshold: 0.95,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: false,
    };
    const result = evaluateTransitionPure(
      { ...baseSuggestion, confidence: 0.7 },
      normalStageTo,
      normalStageFrom,
      policy,
      null,
    );
    assert.equal(result.autoApply, false);
  });

  it("auto_when_eligible: não aplica sem métricas", () => {
    const policy: MockPolicy = {
      mode: "auto_when_eligible",
      min_confidence_threshold: 0.85,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: false,
    };
    const result = evaluateTransitionPure(baseSuggestion, normalStageTo, normalStageFrom, policy, null);
    assert.equal(result.autoApply, false);
  });

  it("auto_when_eligible: aplica quando elegível e habilitado", () => {
    const policy: MockPolicy = {
      mode: "auto_when_eligible",
      min_confidence_threshold: 0.85,
      min_review_count: 30,
      min_approval_rate: 0.8,
      max_reversal_rate: 0.1,
      always_require_human: false,
    };
    const metrics: MockMetrics = {
      total_suggestions: 50,
      total_approved: 40,
      total_rejected: 5,
      total_corrected: 5,
      total_auto_applied: 10,
      total_reverted_after_auto: 0,
      average_confidence: 0.9,
      approval_rate: 0.8,
      reversal_rate: 0,
      automation_eligible: true,
      automation_enabled: true,
    };
    const result = evaluateTransitionPure(baseSuggestion, normalStageTo, normalStageFrom, policy, metrics);
    assert.equal(result.autoApply, true);
  });
});

describe("Elegibilidade de automação", () => {
  const defaultPolicy: MockPolicy = {
    mode: "auto_when_eligible",
    min_confidence_threshold: 0.85,
    min_review_count: 30,
    min_approval_rate: 0.8,
    max_reversal_rate: 0.1,
    always_require_human: false,
  };

  it("é elegível quando todos os critérios são atendidos", () => {
    const metrics: MockMetrics = {
      total_suggestions: 50,
      total_approved: 35,
      total_rejected: 5,
      total_corrected: 2,
      total_auto_applied: 10,
      total_reverted_after_auto: 0,
      average_confidence: 0.9,
      approval_rate: 35 / 42,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    assert.equal(checkEligibility(metrics, defaultPolicy), true);
  });

  it("não é elegível com poucos casos revisados", () => {
    const metrics: MockMetrics = {
      total_suggestions: 15,
      total_approved: 10,
      total_rejected: 2,
      total_corrected: 1,
      total_auto_applied: 0,
      total_reverted_after_auto: 0,
      average_confidence: 0.9,
      approval_rate: 10 / 13,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    assert.equal(checkEligibility(metrics, defaultPolicy), false);
  });

  it("não é elegível com approval_rate baixo", () => {
    const metrics: MockMetrics = {
      total_suggestions: 50,
      total_approved: 15,
      total_rejected: 20,
      total_corrected: 10,
      total_auto_applied: 0,
      total_reverted_after_auto: 0,
      average_confidence: 0.9,
      approval_rate: 15 / 45,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    assert.equal(checkEligibility(metrics, defaultPolicy), false);
  });

  it("não é elegível com reversal_rate alto", () => {
    const metrics: MockMetrics = {
      total_suggestions: 50,
      total_approved: 35,
      total_rejected: 5,
      total_corrected: 2,
      total_auto_applied: 20,
      total_reverted_after_auto: 5,
      average_confidence: 0.9,
      approval_rate: 35 / 42,
      reversal_rate: 5 / 20,
      automation_eligible: false,
      automation_enabled: false,
    };
    assert.equal(checkEligibility(metrics, defaultPolicy), false);
  });
});

describe("Cálculo de rates", () => {
  it("calcula approval_rate e correction_rate", () => {
    const m: MockMetrics = {
      total_suggestions: 50,
      total_approved: 30,
      total_rejected: 10,
      total_corrected: 5,
      total_auto_applied: 0,
      total_reverted_after_auto: 0,
      average_confidence: 0,
      approval_rate: 0,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    const rates = recalcRates(m);
    assert.equal(rates.approval_rate, 30 / 45);
    assert.equal(rates.correction_rate, 5 / 45);
  });

  it("calcula reversal_rate", () => {
    const m: MockMetrics = {
      total_suggestions: 50,
      total_approved: 30,
      total_rejected: 10,
      total_corrected: 5,
      total_auto_applied: 20,
      total_reverted_after_auto: 3,
      average_confidence: 0,
      approval_rate: 0,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    const rates = recalcRates(m);
    assert.equal(rates.reversal_rate, 3 / 20);
  });

  it("retorna 0 quando não há dados", () => {
    const m: MockMetrics = {
      total_suggestions: 0,
      total_approved: 0,
      total_rejected: 0,
      total_corrected: 0,
      total_auto_applied: 0,
      total_reverted_after_auto: 0,
      average_confidence: 0,
      approval_rate: 0,
      reversal_rate: 0,
      automation_eligible: false,
      automation_enabled: false,
    };
    const rates = recalcRates(m);
    assert.equal(rates.approval_rate, 0);
    assert.equal(rates.reversal_rate, 0);
  });
});
