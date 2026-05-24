import type {
  CriteriaOnboardingAnswers,
  QuestionDefinition,
} from "./types";

export const isAnswerValueEmpty = (value: unknown): boolean => {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (typeof value === "boolean") return false;
  if (typeof value === "number") return false;
  if (Array.isArray(value)) return value.length === 0;
  return true;
};

export const getQuestionAnswerValue = (
  answers: CriteriaOnboardingAnswers,
  question: QuestionDefinition,
): unknown => {
  const bloco = answers[question.bloco] as Record<string, unknown> | undefined;
  return bloco?.[question.answerKey];
};

export const validateQuestionsAnswered = (
  questionIds: string[],
  answers: CriteriaOnboardingAnswers,
  questionsById: Record<string, QuestionDefinition>,
): string | null => {
  for (const id of questionIds) {
    const question = questionsById[id];
    if (!question) continue;
    const value = getQuestionAnswerValue(answers, question);
    if (isAnswerValueEmpty(value)) {
      return "Preencha a resposta antes de continuar.";
    }
  }
  return null;
};
