import React from "react";
import type { OnboardingMode } from "./types";

interface CriteriaOnboardingChoiceProps {
  onChoose: (mode: OnboardingMode) => void;
  onEditTextCriteria?: () => void;
  onCancel?: () => void;
}

export const CriteriaOnboardingChoice: React.FC<CriteriaOnboardingChoiceProps> = ({ onChoose, onEditTextCriteria, onCancel }) => (
  <div
    className="fixed inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 flex items-center justify-center z-[100] p-4"
    style={{ pointerEvents: "auto" }}
    onClick={onCancel}
  >
    <div
      className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-8"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="text-xl font-black text-slate-800 mb-2">Configurar critérios de avaliação</h2>
      <p className="text-sm text-slate-500 mb-6">
        Escolha como deseja definir os critérios que a IA usará para analisar suas conversas.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onChoose("quick")}
          className="p-6 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
        >
          <span className="block font-bold text-slate-800 mb-1">Rápido</span>
          <span className="text-sm text-slate-500">Cerca de 8 perguntas. Ideal para começar.</span>
        </button>
        <button
          type="button"
          onClick={() => onChoose("full")}
          className="p-6 border-2 border-slate-200 rounded-2xl text-left hover:border-emerald-400 hover:bg-emerald-50/30 transition-all focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
        >
          <span className="block font-bold text-slate-800 mb-1">Completo</span>
          <span className="text-sm text-slate-500">24 perguntas em 5 blocos. Máxima personalização.</span>
        </button>
      </div>
      {onEditTextCriteria && (
        <p className="mt-4 text-center">
          <button
            type="button"
            onClick={onEditTextCriteria}
            className="text-sm text-slate-500 underline hover:text-slate-700"
          >
            Editar critério em texto livre
          </button>
        </p>
      )}
      {onCancel && (
        <p className="mt-4 text-center">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm text-slate-500 hover:text-slate-700"
          >
            Voltar
          </button>
        </p>
      )}
    </div>
  </div>
);
