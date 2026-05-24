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

export type MacrotemaStep = {
  answerKey: string;
  title: string;
  questionIds: string[];
};

/** Uma pergunta por etapa (fluxo v2: 14 universais + exclusivas do framework). */
export const groupQuestionsOnePerStep = (
  questions: QuestionDefinition[],
): MacrotemaStep[] =>
  questions.map((q) => ({
    answerKey: q.answerKey,
    title: q.label,
    questionIds: [q.id],
  }));

export type ExclusiveFrameworkStep = MacrotemaStep & {
  frameworkId: string;
  frameworkName: string;
  stepInFramework: number;
  totalInFramework: number;
};

/** Etapas exclusivas em sequência: todas do 1º framework, depois do 2º, etc. */
export const flattenExclusiveStepsByFramework = (
  groups: Array<{
    frameworkId: string;
    frameworkName: string;
    questions: QuestionDefinition[];
  }>,
): ExclusiveFrameworkStep[] => {
  const out: ExclusiveFrameworkStep[] = [];
  for (const group of groups) {
    const steps = groupQuestionsOnePerStep(group.questions);
    const total = steps.length;
    steps.forEach((step, index) => {
      out.push({
        ...step,
        frameworkId: group.frameworkId,
        frameworkName: group.frameworkName,
        stepInFramework: index + 1,
        totalInFramework: total,
      });
    });
  }
  return out;
};

export const collectQuestionsFromFrameworkGroups = (
  groups: Array<{ questions: QuestionDefinition[] }>,
): QuestionDefinition[] => groups.flatMap((group) => group.questions);
