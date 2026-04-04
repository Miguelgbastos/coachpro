import React from "react";
import type { CriteriaOnboardingAnswers, QuestionDefinition } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepPosturaProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
  questionsById?: Record<string, QuestionDefinition>;
}

export const StepPostura: React.FC<StepPosturaProps> = ({
  questionIds,
  answers,
  onChange,
  questionsById,
}) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Postura comercial (Challenger).
    </p>
    {questionIds.map((id) => {
      const q = questionsById?.[id] ?? getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
