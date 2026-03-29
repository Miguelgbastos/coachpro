import React from "react";
import type { CriteriaOnboardingAnswers } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepQualificacaoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
}

export const StepQualificacao: React.FC<StepQualificacaoProps> = ({ questionIds, answers, onChange }) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Critérios de qualificação inspirados em MEDDIC.
    </p>
    {questionIds.map((id) => {
      const q = getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
