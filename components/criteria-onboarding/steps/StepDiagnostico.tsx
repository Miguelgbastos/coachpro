import React from "react";
import type { CriteriaOnboardingAnswers } from "../types";
import { getQuestionById } from "../constants";
import { RenderQuestion } from "../questions";

interface StepDiagnosticoProps {
  questionIds: string[];
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
}

export const StepDiagnostico: React.FC<StepDiagnosticoProps> = ({ questionIds, answers, onChange }) => (
  <div className="space-y-6">
    <p className="text-sm text-slate-500">
      Diagnóstico de dor (SPICED / SPIN).
    </p>
    {questionIds.map((id) => {
      const q = getQuestionById(id);
      return q ? <RenderQuestion key={q.id} question={q} answers={answers} onChange={onChange} /> : null;
    })}
  </div>
);
