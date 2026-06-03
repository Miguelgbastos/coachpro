import type { QuestionDefinition } from "./types";
import { UNIVERSAL_QUESTIONS } from "./universal-questions";

/** @deprecated Preferir catálogo Supabase (`frameworks_infos.perguntas_universais`). */
export const CRITERIA_QUESTIONS: QuestionDefinition[] = UNIVERSAL_QUESTIONS;

const BLOCOS_ORDER: Array<"contexto" | "qualificacao" | "diagnostico" | "postura" | "sucesso"> = [
  "contexto",
  "qualificacao",
  "diagnostico",
  "postura",
  "sucesso",
];

export function getQuestionsByBloco(bloco: (typeof BLOCOS_ORDER)[number]): QuestionDefinition[] {
  return CRITERIA_QUESTIONS.filter((q) => q.bloco === bloco);
}

export function getQuestionsForWizard(mode: "quick" | "full"): Map<(typeof BLOCOS_ORDER)[number], QuestionDefinition[]> {
  const map = new Map<(typeof BLOCOS_ORDER)[number], QuestionDefinition[]>();
  for (const bloco of BLOCOS_ORDER) {
    const all = getQuestionsByBloco(bloco);
    const filtered = mode === "quick" ? all.filter((q) => q.quick) : all;
    if (filtered.length > 0) map.set(bloco, filtered);
  }
  return map;
}

export function getQuestionById(id: string): QuestionDefinition | undefined {
  return CRITERIA_QUESTIONS.find((q) => q.id === id);
}

/** Lista plana de perguntas universais quando o catálogo Supabase não está disponível. */
export function getFlatQuestionsForLegacyWizard(mode: "quick" | "full"): QuestionDefinition[] {
  const map = getQuestionsForWizard(mode);
  const out: QuestionDefinition[] = [];
  for (const bloco of BLOCOS_ORDER) {
    const qs = map.get(bloco);
    if (qs) out.push(...qs);
  }
  return out;
}
