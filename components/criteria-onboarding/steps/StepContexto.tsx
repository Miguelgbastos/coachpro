import React from "react";
import type { CriteriaOnboardingAnswers, QuestionDefinition } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepContextoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
  questionsById?: Record<string, QuestionDefinition>;
}

export const StepContexto: React.FC<StepContextoProps> = ({
  questionIds,
  answers,
  onChange,
  questionsById,
}) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Configure o ambiente do seu negócio. Isso muda completamente a análise.
    </p>
    {questionIds.map((id) => {
      const q = questionsById?.[id] ?? getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
