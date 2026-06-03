import type { CriteriaConfig } from "../../types";
import type { BlocoId, CriteriaOnboardingAnswers } from "../../components/criteria-onboarding/types";
import {
  formatFrameworkAnswerForCriteria,
  getCriteriaAnswerLabel,
  isRemovedAnswerKey,
} from "../../components/criteria-onboarding/question-value-utils";
import {
  UNIVERSAL_ANSWER_KEY_ORDER,
  UNIVERSAL_BLOCO_TITLES,
} from "../../components/criteria-onboarding/universal-questions";

const BLOCO_IDS: BlocoId[] = [
  "contexto",
  "qualificacao",
  "diagnostico",
  "postura",
  "sucesso",
];

const orderedBlockKeys = (
  block: Record<string, unknown>,
  bloco: BlocoId,
): string[] => {
  const present = new Set(Object.keys(block));
  const preferred = (UNIVERSAL_ANSWER_KEY_ORDER[bloco] ?? []).filter((key) =>
    present.has(key),
  );
  const rest = [...present]
    .filter((key) => !preferred.includes(key) && !isRemovedAnswerKey(key))
    .sort();
  return [...preferred, ...rest];
};

const pickFormattedAnswers = (
  block: Record<string, unknown> | undefined,
  keys: string[],
): string =>
  keys
    .map((key) => {
      const formatted = formatFrameworkAnswerForCriteria(key, block?.[key]);
      return formatted.trim() ? `${getCriteriaAnswerLabel(key)}: ${formatted}` : "";
    })
    .filter(Boolean)
    .join(". ");

const pickFormattedAnswersFromBlocks = (
  entries: Array<{ block: Record<string, unknown> | undefined; keys: string[] }>,
): string =>
  entries
    .map(({ block, keys }) => pickFormattedAnswers(block, keys))
    .filter(Boolean)
    .join(". ");

/**
 * Monta texto de critério a partir das respostas (14 macrotemas universais + exclusivas por framework).
 */
export function buildCriteriaFromAnswers(answers: CriteriaOnboardingAnswers): string {
  const parts: string[] = [];

  for (const bloco of BLOCO_IDS) {
    const block = answers[bloco] as Record<string, unknown> | undefined;
    if (!block || Object.keys(block).length === 0) continue;

    const lines: string[] = [UNIVERSAL_BLOCO_TITLES[bloco]];
    for (const key of orderedBlockKeys(block, bloco)) {
      const formatted = formatFrameworkAnswerForCriteria(key, block[key]);
      if (!formatted.trim()) continue;
      lines.push(`- ${getCriteriaAnswerLabel(key)}: ${formatted}`);
    }

    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  if (parts.length === 0) return "";
  return parts.join("\n\n");
}

/** Deriva pilares do heatmap a partir dos macrotemas universais + respostas exclusivas. */
export const deriveCriteriaConfigFromAnswers = (
  answers: CriteriaOnboardingAnswers,
): Partial<CriteriaConfig> => {
  const c = answers.contexto as Record<string, unknown> | undefined;
  const q = answers.qualificacao as Record<string, unknown> | undefined;
  const d = answers.diagnostico as Record<string, unknown> | undefined;
  const p = answers.postura as Record<string, unknown> | undefined;
  const s = answers.sucesso as Record<string, unknown> | undefined;

  const estruturaParts = pickFormattedAnswersFromBlocks([
    { block: c, keys: ["contexto_inicial"] },
    { block: q, keys: ["processo_decisao"] },
    { block: p, keys: ["controle_conversa"] },
  ]);

  const spicedParts = pickFormattedAnswers(d, [
    "dor_real",
    "profundidade_diagnostico",
    "impacto_implicacao",
  ]);

  const solucaoParts = pickFormattedAnswersFromBlocks([
    { block: q, keys: ["criterios_decisao"] },
    { block: p, keys: ["educacao_lead", "personalizacao_abordagem"] },
  ]);

  const objecoesParts = pickFormattedAnswersFromBlocks([
    { block: q, keys: ["intencao_compra"] },
    { block: s, keys: ["erros_que_derrubam_conversao"] },
  ]);

  const rapportParts = pickFormattedAnswers(q, [
    "urgencia_timing",
    "budget_capacidade_financeira",
    "autoridade_decisor",
  ]);

  const out: Partial<CriteriaConfig> = {};
  if (estruturaParts) out.estrutura = estruturaParts;
  if (spicedParts) out.spiced = spicedParts;
  if (solucaoParts) out.solucao = solucaoParts;
  if (objecoesParts) out.objeções = objecoesParts;
  if (rapportParts) out.rapport = rapportParts;
  return out;
};
