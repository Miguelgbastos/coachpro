import React from "react";
import type { OnboardingMode } from "./types";

interface CriteriaOnboardingChoiceProps {
  onChoose: (mode: OnboardingMode) => void;
  /** Fecha o onboarding de critérios e envia o utilizador para a dashboard (ex.: configurar mais tarde). */
  onPular?: () => void;
  onCancel?: () => void;
}

export const CriteriaOnboardingChoice: React.FC<CriteriaOnboardingChoiceProps> = ({
  onChoose,
  onPular,
  onCancel,
}) => {
  const handleBackdropClick = () => {
    onCancel?.();
  };

  const handlePularClick = () => {
    onPular?.();
  };

  const handleVoltarClick = () => {
    onCancel?.();
  };

  return (
    <div
      className="fixed inset-0 z-[100] overflow-x-hidden overflow-y-auto overscroll-y-contain bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900"
      style={{ pointerEvents: "auto" }}
      onClick={handleBackdropClick}
      onKeyDown={(e) => {
        if (e.key === "Escape") handleBackdropClick();
      }}
      role="presentation"
    >
      <div className="flex min-h-[100dvh] w-full min-w-0 items-start justify-center px-4 py-8 pb-12 sm:items-center sm:py-10">
        <div
          className="my-auto w-full max-w-[min(32rem,calc(100vw-2rem))] min-w-0 shrink rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="criteria-onboarding-choice-title"
        >
        <h2
          id="criteria-onboarding-choice-title"
          className="break-words text-xl font-black text-slate-800 mb-2"
        >
          Configurar critérios de avaliação
        </h2>
        <p className="break-words text-sm text-slate-500 mb-6">
          Escolha como deseja definir os critérios que a IA usará para analisar suas conversas.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onChoose("quick")}
            className="min-w-0 p-5 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 sm:p-6"
          >
            <span className="block font-bold text-slate-800 mb-1">Rápido</span>
            <span className="text-sm text-slate-500">Cerca de 8 perguntas. Ideal para começar.</span>
          </button>
          <button
            type="button"
            onClick={() => onChoose("full")}
            className="min-w-0 p-5 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 sm:p-6"
          >
            <span className="block font-bold text-slate-800 mb-1">Completo</span>
            <span className="text-sm text-slate-500">24 perguntas em 5 blocos. Máxima personalização.</span>
          </button>
        </div>
        {onPular && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={handlePularClick}
              className="w-full sm:w-auto min-w-[200px] py-3 px-6 rounded-xl border-2 border-slate-200 text-slate-700 font-bold text-sm hover:border-slate-300 hover:bg-slate-50 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
              aria-label="Pular configuração de critérios e ir para a dashboard"
            >
              Pular
            </button>
          </div>
        )}
        {onCancel && (
          <p className="mt-4 text-center">
            <button
              type="button"
              onClick={handleVoltarClick}
              className="text-sm text-slate-500 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded px-2 py-1"
            >
              Voltar
            </button>
          </p>
        )}
        </div>
      </div>
    </div>
  );
};
