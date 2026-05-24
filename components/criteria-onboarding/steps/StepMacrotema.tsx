import React from "react";
import type { CriteriaOnboardingAnswers, QuestionDefinition } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepMacrotemaProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
  questionsById?: Record<string, QuestionDefinition>;
  description?: string;
}

export const StepMacrotema: React.FC<StepMacrotemaProps> = ({
  questionIds,
  answers,
  onChange,
  questionsById,
  description,
}) => (
  <div className="space-y-6">
    {description ? (
      <p className="text-sm text-slate-500 leading-relaxed">{description}</p>
    ) : null}
    {questionIds.map((id) => {
      const q = questionsById?.[id] ?? getQuestionById(id);
      return q ? (
        <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} />
      ) : null;
    })}
  </div>
);
