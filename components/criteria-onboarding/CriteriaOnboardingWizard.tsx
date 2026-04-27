import React, { useMemo, useState } from "react";
import type { OnboardingMode, CriteriaOnboardingAnswers, QuestionDefinition } from "./types";
import { groupQuestionsByBloco, questionsToById } from "./build-wizard-steps";
import {
  StepContexto,
  StepQualificacao,
  StepDiagnostico,
  StepPostura,
  StepSucesso,
} from "./steps";

const STEP_TITLES: Record<string, string> = {
  contexto: "Contexto do Negócio",
  qualificacao: "Qualificação",
  diagnostico: "Diagnóstico (SPICED/SPIN)",
  postura: "Postura (Challenger)",
  sucesso: "Definição de Sucesso",
};

interface CriteriaOnboardingWizardProps {
  mode: OnboardingMode;
  /** Perguntas do framework (Supabase); ordem e blocos derivados daqui. */
  questions: QuestionDefinition[];
  /** Nome do framework para o título (opcional). */
  frameworkName?: string;
  initialAnswers?: CriteriaOnboardingAnswers;
  onComplete: (answers: CriteriaOnboardingAnswers) => void;
  onCancel: () => void;
  onSkip?: () => void;
}

export const CriteriaOnboardingWizard: React.FC<CriteriaOnboardingWizardProps> = ({
  mode,
  questions,
  frameworkName,
  initialAnswers,
  onComplete,
  onCancel,
  onSkip,
}) => {
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [answers, setAnswers] = useState<CriteriaOnboardingAnswers>(() => initialAnswers ?? {});

  const questionsById = useMemo(() => questionsToById(questions), [questions]);

  const steps = useMemo(() => groupQuestionsByBloco(questions), [questions]);

  const currentStep = steps[currentStepIndex];
  const isFirst = currentStepIndex === 0;
  const isLast = currentStepIndex === steps.length - 1;

  const handleNext = () => {
    if (isLast) {
      onComplete(answers);
    } else {
      setCurrentStepIndex((i) => i + 1);
    }
  };

  const handleBack = () => {
    if (isFirst) {
      onCancel();
    } else {
      setCurrentStepIndex((i) => i - 1);
    }
  };

  const handleChange = (partial: CriteriaOnboardingAnswers) => {
    setAnswers((prev) => ({
      ...prev,
      ...(partial.contexto && { contexto: { ...prev.contexto, ...partial.contexto } }),
      ...(partial.qualificacao && { qualificacao: { ...prev.qualificacao, ...partial.qualificacao } }),
      ...(partial.diagnostico && { diagnostico: { ...prev.diagnostico, ...partial.diagnostico } }),
      ...(partial.postura && { postura: { ...prev.postura, ...partial.postura } }),
      ...(partial.sucesso && { sucesso: { ...prev.sucesso, ...partial.sucesso } }),
    }));
  };

  const renderStepContent = () => {
    if (!currentStep) return null;
    const { bloco, questionIds } = currentStep;
    const stepProps = { questionIds, answers, onChange: handleChange, questionsById };
    switch (bloco) {
      case "contexto":
        return <StepContexto {...stepProps} />;
      case "qualificacao":
        return <StepQualificacao {...stepProps} />;
      case "diagnostico":
        return <StepDiagnostico {...stepProps} />;
      case "postura":
        return <StepPostura {...stepProps} />;
      case "sucesso":
        return <StepSucesso {...stepProps} />;
      default:
        return null;
    }
  };

  if (steps.length === 0) {
    return (
      <div
        className="fixed inset-0 z-[100] overflow-x-hidden overflow-y-auto overscroll-y-contain bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900"
        style={{ pointerEvents: "auto" }}
        onClick={onCancel}
      >
        <div className="flex min-h-[100dvh] w-full min-w-0 items-start justify-center px-4 py-8 pb-12 sm:items-center sm:py-10">
        <div
          className="my-auto w-full max-w-[min(28rem,calc(100vw-2rem))] min-w-0 shrink rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          onClick={(e) => e.stopPropagation()}
          role="alert"
        >
          <p className="text-slate-800 font-bold mb-2">Nenhuma pergunta disponível</p>
          <p className="text-sm text-slate-500 mb-6">
            Este framework não tem perguntas configuradas para o modo {mode === "quick" ? "rápido" : "completo"}.
            Verifique `question_groups` e `configuration_questions` no Supabase.
          </p>
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-3 bg-slate-200 text-slate-800 font-bold rounded-xl hover:bg-slate-300"
          >
            Fechar
          </button>
        </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] overflow-x-hidden overflow-y-auto overscroll-y-contain bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900"
      style={{ pointerEvents: "auto" }}
      onClick={onCancel}
    >
      <div className="flex min-h-[100dvh] w-full min-w-0 items-start justify-center px-4 py-6 pb-12 sm:items-center sm:py-10">
      <div
        className="my-auto flex h-[min(90dvh,calc(100dvh-3rem))] w-full max-w-[min(42rem,calc(100vw-2rem))] min-h-0 min-w-0 shrink flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-slate-200">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-black text-slate-800 sm:text-xl">Critérios de Avaliação</h2>
              {frameworkName && (
                <p className="mt-0.5 break-words text-xs font-bold uppercase tracking-wide text-emerald-600">
                  {frameworkName}
                </p>
              )}
              <p className="text-sm text-slate-500 mt-1">
                Etapa {currentStepIndex + 1} de {steps.length}:{" "}
                {STEP_TITLES[currentStep?.bloco ?? ""] ?? currentStep?.bloco}
              </p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="p-2 text-slate-400 hover:text-slate-600 transition-colors"
              aria-label="Cancelar"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div className="flex gap-2 mt-4">
            {steps.map((step, i) => (
              <div
                key={step.bloco}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= currentStepIndex ? "bg-emerald-500" : "bg-slate-200"
                }`}
                aria-hidden
              />
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">{renderStepContent()}</div>

        <div className="p-6 border-t border-slate-200 flex gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="px-6 py-3 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors"
          >
            {isFirst ? "Cancelar" : "Voltar"}
          </button>
          <div className="flex-1" />
          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="px-6 py-3 border border-slate-200 text-slate-600 font-bold rounded-xl hover:bg-slate-50 transition-colors"
            >
              Pular
            </button>
          )}
          <button
            type="button"
            onClick={handleNext}
            className="px-6 py-3 bg-emerald-500 text-white font-black rounded-xl hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98]"
          >
            {isLast ? "Concluir" : "Próximo"}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
