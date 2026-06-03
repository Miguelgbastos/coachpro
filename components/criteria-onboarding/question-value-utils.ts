import type {
  AnswerFieldValue,
  BlocoId,
  CriteriaOnboardingAnswers,
  QuestionDefinition,
  QuestionOption,
} from "./types";
import {
  LEGACY_UNIVERSAL_ANSWER_KEYS,
  UNIVERSAL_ANSWER_LABELS,
} from "./universal-questions";

const BLOCO_IDS: BlocoId[] = [
  "contexto",
  "qualificacao",
  "diagnostico",
  "postura",
  "sucesso",
];

/** Perguntas removidas do catálogo — respostas salvas são descartadas ao carregar. */
export const REMOVED_ANSWER_KEYS = new Set<string>([
  "spinProbDorReal",
  ...LEGACY_UNIVERSAL_ANSWER_KEYS,
]);

export const isRemovedAnswerKey = (key: string): boolean =>
  REMOVED_ANSWER_KEYS.has(key);

export const getCriteriaAnswerLabel = (answerKey: string): string =>
  UNIVERSAL_ANSWER_LABELS[answerKey] ??
  FRAMEWORK_ANSWER_LABELS[answerKey] ??
  answerKey.replace(/_/g, " ");

/** yesNo antigo → valores select atuais (SPIN: ainda select). Sim = 1ª opção. */
export const LEGACY_BOOLEAN_TO_SELECT: Record<string, { true: string; false: string }> = {
  spinSitConfirmarOuAssumir: { true: "confirmar", false: "assumir" },
  spinNecProporOuConcluir: { true: "propor", false: "cliente_conclui" },
};

/** yesNo antigo → texto legível (perguntas convertidas para textLong). */
const LEGACY_BOOLEAN_TO_TEXT: Record<string, { true: string; false: string }> = {
  medMetRoi: {
    true: "Sim, o cliente mede ROI.",
    false: "Não, o cliente não mede ROI de forma clara.",
  },
  chTakeConduzOuReage: {
    true: "O vendedor conduz a conversa.",
    false: "O vendedor reage ao lead.",
  },
  discDiagIDispersao: {
    true: "Sim, tende a dispersar ou evitar decisões difíceis.",
    false: "Não apresenta esse padrão de dispersão.",
  },
};

/** select antigo → rótulo legível (perguntas convertidas para textLong). */
const LEGACY_SELECT_TO_TEXT: Record<string, Record<string, string>> = {
  discCtxDiretoExplicativo: {
    direto: "Comunicação direta ao ponto.",
    explicativo: "Comunicação explicativa e detalhada.",
  },
  discCtxVolumePerguntas: {
    muitas: "Faz muitas perguntas.",
    poucas: "Faz poucas perguntas.",
  },
  discCtxUrgenciaCautela: {
    urgencia: "Demonstra urgência.",
    cautela: "Demonstra cautela.",
  },
};

/** Rótulos legíveis no prompt de critérios — perguntas exclusivas por framework. */
export const FRAMEWORK_ANSWER_LABELS: Record<string, string> = {
  spinSitConfirmarOuAssumir: "Na resposta ao cliente, o vendedor deve",
  spinNecProporOuConcluir: "Na condução da venda, o vendedor deve",
  medMetRoi: "Medição de ROI pelo cliente",
  chTakeConduzOuReage: "Postura do vendedor (conduzir vs reagir)",
  discCtxDiretoExplicativo: "Comunicação típica do lead",
  discCtxVolumePerguntas: "Volume de perguntas do lead",
  discCtxUrgenciaCautela: "Postura do lead (urgência vs cautela)",
  discDiagIDispersao: "Perfil I — dispersão e decisões difíceis",
  discDiagSRisco: "Perfil S — risco e segurança",
  discDiagCDados: "Perfil C — dados e provas",
  discPostTimingLeitura: "Penalizar perda de timing por má leitura DISC",
};

const STATIC_SELECT_LABELS: Record<string, Record<string, string>> = {
  spinSitConfirmarOuAssumir: {
    confirmar: "Confirmar informações",
    assumir: "Assumir contexto",
  },
  spinNecProporOuConcluir: {
    propor: "Propor solução",
    cliente_conclui: "Deixar o cliente concluir",
  },
};

const legacySelectCodeToText = (answerKey: string, code: string): string | null => {
  const hit = LEGACY_SELECT_TO_TEXT[answerKey]?.[code];
  return hit ?? null;
};

const legacyBooleanToText = (answerKey: string, value: boolean): string | null => {
  const hit = LEGACY_BOOLEAN_TO_TEXT[answerKey];
  if (!hit) return null;
  return value ? hit.true : hit.false;
};

export const normalizeSelectValue = (
  answerKey: string,
  value: unknown,
  options: QuestionOption[],
): string => {
  if (typeof value === "string") {
    return options.some((o) => o.value === value) ? value : "";
  }
  if (typeof value === "boolean") {
    const legacy = LEGACY_BOOLEAN_TO_SELECT[answerKey];
    if (legacy) {
      return value ? legacy.true : legacy.false;
    }
  }
  return "";
};

/** Converte respostas legadas (boolean / código select) em texto para textLong. */
export const normalizeTextLongValue = (answerKey: string, value: unknown): string => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    const legacyLabel = legacySelectCodeToText(answerKey, trimmed);
    return legacyLabel ?? trimmed;
  }
  if (typeof value === "boolean") {
    const fromBool = legacyBooleanToText(answerKey, value);
    if (fromBool) return fromBool;
  }
  return "";
};

export const formatFrameworkAnswerForCriteria = (
  answerKey: string,
  value: unknown,
  options?: QuestionOption[],
): string => {
  if (typeof value === "string" && value.trim()) {
    const legacyLabel = legacySelectCodeToText(answerKey, value.trim());
    if (legacyLabel) return legacyLabel;
    const staticHit = STATIC_SELECT_LABELS[answerKey]?.[value.trim()];
    if (staticHit) return staticHit;
    const hit = options?.find((o) => o.value === value.trim());
    if (hit) return hit.label;
    return value.trim();
  }

  const normalized = normalizeSelectValue(answerKey, value, options ?? []);
  if (normalized) {
    const staticHit = STATIC_SELECT_LABELS[answerKey]?.[normalized];
    if (staticHit) return staticHit;
    const hit = options?.find((o) => o.value === normalized);
    if (hit) return hit.label;
  }

  if (typeof value === "boolean") {
    const fromText = legacyBooleanToText(answerKey, value);
    if (fromText) return fromText;
    const legacy = LEGACY_BOOLEAN_TO_SELECT[answerKey];
    if (legacy) {
      const coerced = value ? legacy.true : legacy.false;
      return STATIC_SELECT_LABELS[answerKey]?.[coerced] ?? coerced;
    }
    return value ? "Sim" : "Não";
  }

  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
};

/** @deprecated Use formatFrameworkAnswerForCriteria */
export const formatSelectValueForCriteria = formatFrameworkAnswerForCriteria;

const normalizeAnswerForQuestion = (
  question: QuestionDefinition,
  value: unknown,
): AnswerFieldValue => {
  if (question.type === "text" || question.type === "textLong") {
    const text = normalizeTextLongValue(question.answerKey, value);
    return text || undefined;
  }
  if (question.type === "select") {
    const selected = normalizeSelectValue(
      question.answerKey,
      value,
      question.options ?? [],
    );
    return selected || undefined;
  }
  if (question.type === "yesNo") {
    return typeof value === "boolean" ? value : undefined;
  }
  if (question.type === "checklist") {
    return Array.isArray(value) ? (value as string[]) : undefined;
  }
  if (question.type === "slider") {
    return (typeof value === "number" ? value : undefined) as AnswerFieldValue;
  }
  return value as AnswerFieldValue;
};

/**
 * Remove respostas órfãs (perguntas excluídas) e normaliza tipos legados
 * conforme o catálogo atual de perguntas.
 */
export const sanitizeCriteriaAnswers = (
  answers: CriteriaOnboardingAnswers,
  questions: QuestionDefinition[],
): CriteriaOnboardingAnswers => {
  const questionByComposite = new Map<string, QuestionDefinition>();
  for (const q of questions) {
    questionByComposite.set(`${q.bloco}.${q.answerKey}`, q);
  }

  const out: CriteriaOnboardingAnswers = {};

  if (Array.isArray(answers.selectedFrameworkIds)) {
    out.selectedFrameworkIds = answers.selectedFrameworkIds;
  }

  for (const bloco of BLOCO_IDS) {
    const block = answers[bloco] as Record<string, unknown> | undefined;
    if (!block) continue;

    const cleaned: Record<string, AnswerFieldValue> = {};
    for (const [key, rawValue] of Object.entries(block)) {
      if (REMOVED_ANSWER_KEYS.has(key)) continue;

      const question = questionByComposite.get(`${bloco}.${key}`);
      if (!question) continue;

      const normalized = normalizeAnswerForQuestion(question, rawValue);
      if (
        normalized === undefined ||
        normalized === null ||
        (typeof normalized === "string" && !normalized.trim()) ||
        (Array.isArray(normalized) && normalized.length === 0)
      ) {
        continue;
      }
      cleaned[key] = normalized;
    }

    if (Object.keys(cleaned).length > 0) {
      out[bloco] = cleaned as CriteriaOnboardingAnswers[typeof bloco];
    }
  }

  return out;
};
