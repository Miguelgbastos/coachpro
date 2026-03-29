import React from "react";
import type { CriteriaOnboardingAnswers } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepContextoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
}

export const StepContexto: React.FC<StepContextoProps> = ({ questionIds, answers, onChange }) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Configure o ambiente do seu negócio. Isso muda completamente a análise.
    </p>
    {questionIds.map((id) => {
      const q = getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
