import React from "react";
import type { CriteriaOnboardingAnswers, QuestionDefinition } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepQualificacaoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
  questionsById?: Record<string, QuestionDefinition>;
}

export const StepQualificacao: React.FC<StepQualificacaoProps> = ({
  questionIds,
  answers,
  onChange,
  questionsById,
}) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Critérios de qualificação (BANT / MEDDIC conforme o framework).
    </p>
    {questionIds.map((id) => {
      const q = questionsById?.[id] ?? getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
