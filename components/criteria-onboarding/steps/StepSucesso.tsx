import React from "react";
import type { CriteriaOnboardingAnswers } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepSucessoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
}

export const StepSucesso: React.FC<StepSucessoProps> = ({ questionIds, answers, onChange }) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Defina o que é sucesso e como a IA deve avaliar.
    </p>
    {questionIds.map((id) => {
      const q = getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
