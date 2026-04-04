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
      className="fixed inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 flex items-center justify-center z-[100] p-4"
      style={{ pointerEvents: "auto" }}
      onClick={handleBackdropClick}
      onKeyDown={(e) => {
        if (e.key === "Escape") handleBackdropClick();
      }}
      role="presentation"
    >
      <div
        className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-8"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="criteria-onboarding-choice-title"
      >
        <h2 id="criteria-onboarding-choice-title" className="text-xl font-black text-slate-800 mb-2">
          Configurar critérios de avaliação
        </h2>
        <p className="text-sm text-slate-500 mb-6">
          Escolha como deseja definir os critérios que a IA usará para analisar suas conversas.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onChoose("quick")}
            className="p-6 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
          >
            <span className="block font-bold text-slate-800 mb-1">Rápido</span>
            <span className="text-sm text-slate-500">Cerca de 8 perguntas. Ideal para começar.</span>
          </button>
          <button
            type="button"
            onClick={() => onChoose("full")}
            className="p-6 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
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
  );
};
