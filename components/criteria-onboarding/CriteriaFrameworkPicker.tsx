import React, { useCallback, useEffect, useState } from "react";
import {
  fetchFrameworks,
  type FrameworkRow,
} from "@/src/services/framework-service";

interface CriteriaFrameworkPickerProps {
  onConfirm: (frameworks: FrameworkRow[]) => void;
  onCancel: () => void;
  /** Opcional: pular o onboarding e ir à dashboard sem escolher framework (só App.tsx / onboarding). */
  onPular?: () => void;
}

export const CriteriaFrameworkPicker: React.FC<CriteriaFrameworkPickerProps> = ({
  onConfirm,
  onCancel,
  onPular,
}) => {
  const [frameworks, setFrameworks] = useState<FrameworkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchFrameworks()
      .then((rows) => {
        if (!cancelled) {
          setFrameworks(rows);
          if (rows.length === 0) {
            setError("Nenhum framework encontrado. Verifique a tabela frameworks_questions no Supabase.");
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError("Não foi possível carregar os frameworks.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggle = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleConfirm = useCallback(() => {
    const chosen = frameworks.filter((f) => selectedIds.has(f.id));
    if (chosen.length === 0) return;
    onConfirm(chosen);
  }, [frameworks, selectedIds, onConfirm]);

  const canConfirm = selectedIds.size > 0;

  return (
    <div
      className="fixed inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 flex items-center justify-center z-[100] p-4"
      style={{ pointerEvents: "auto" }}
      onClick={onCancel}
      role="presentation"
    >
      <div
        className="bg-white rounded-[2rem] shadow-2xl max-w-3xl w-full p-8 md:p-12"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="criteria-framework-title"
        aria-describedby="criteria-framework-desc"
      >
        <div className="mb-10">
          <h1
            id="criteria-framework-title"
            className="text-2xl md:text-3xl font-black text-slate-900 mb-3"
          >
            Configurar metodologia de vendas
          </h1>
          <p id="criteria-framework-desc" className="text-slate-500 text-base md:text-lg leading-relaxed">
            Selecione <strong className="text-slate-700 font-bold">um ou mais</strong> frameworks para a IA.
            O questionário incluirá a base compartilhada e as perguntas exclusivas de cada metodologia escolhida.
          </p>
        </div>

        {loading && (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <div
              className="w-12 h-12 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"
              aria-hidden
            />
            <p className="text-sm text-slate-600">Carregando frameworks…</p>
          </div>
        )}

        {!loading && error && (
          <p className="text-sm text-red-600 mb-6" role="alert">
            {error}
          </p>
        )}

        {!loading && frameworks.length > 0 && (
          <>
            <p className="text-xs text-slate-400 mb-4" aria-live="polite">
              {selectedIds.size === 0
                ? "Selecione pelo menos um framework."
                : `${selectedIds.size} selecionado(s). Toque novamente para remover.`}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-10">
              {frameworks.map((fw) => {
                const isSelected = selectedIds.has(fw.id);
                return (
                  <button
                    key={fw.id}
                    type="button"
                    onClick={() => handleToggle(fw.id)}
                    className={`rounded-2xl p-6 text-left border-2 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 ${
                      isSelected
                        ? "border-emerald-500 bg-emerald-50 shadow-[0_0_0_1px_rgb(16,185,129)]"
                        : "border-slate-200 hover:border-emerald-400 hover:-translate-y-0.5"
                    }`}
                    aria-pressed={isSelected}
                    aria-label={`${fw.name}. ${fw.description ?? ""}. ${isSelected ? "Selecionado." : "Não selecionado."}`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="text-xl font-bold text-slate-800">{fw.name}</h3>
                      {isSelected && (
                        <span className="text-emerald-600 shrink-0" aria-hidden>
                          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={3}
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        </span>
                      )}
                    </div>
                    {fw.description && (
                      <p className="text-sm text-slate-500 mt-2 leading-relaxed">{fw.description}</p>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex w-full flex-col items-center gap-4">
              <div className="flex w-full max-w-sm flex-col gap-4 self-center">
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!canConfirm}
                  className="w-full bg-emerald-600 text-white px-6 py-3 rounded-full font-bold text-sm sm:text-base hover:bg-emerald-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
                >
                  Confirmar seleção
                </button>
                {onPular && (
                  <button
                    type="button"
                    onClick={onPular}
                    className="w-full py-3 px-6 rounded-full border-2 border-slate-200 text-slate-700 font-bold text-sm sm:text-base hover:border-slate-300 hover:bg-slate-50 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
                    aria-label="Pular configuração e ir para a dashboard"
                  >
                    Pular
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="text-sm text-slate-500 hover:text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded px-2 py-1"
              >
                Voltar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
