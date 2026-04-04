import type { BlocoId, QuestionDefinition } from "./types";

const BLOCOS_ORDER: BlocoId[] = [
  "contexto",
  "qualificacao",
  "diagnostico",
  "postura",
  "sucesso",
];

/** Agrupa perguntas por bloco na ordem fixa do wizard (só blocos que têm perguntas). */
export const groupQuestionsByBloco = (
  questions: QuestionDefinition[],
): { bloco: BlocoId; questionIds: string[] }[] => {
  const byBloco = new Map<BlocoId, QuestionDefinition[]>();
  for (const q of questions) {
    const list = byBloco.get(q.bloco) ?? [];
    list.push(q);
    byBloco.set(q.bloco, list);
  }
  return BLOCOS_ORDER.filter((b) => byBloco.has(b)).map((bloco) => ({
    bloco,
    questionIds: (byBloco.get(bloco) ?? []).map((q) => q.id),
  }));
};

export const questionsToById = (questions: QuestionDefinition[]): Record<string, QuestionDefinition> =>
  Object.fromEntries(questions.map((q) => [q.id, q]));
