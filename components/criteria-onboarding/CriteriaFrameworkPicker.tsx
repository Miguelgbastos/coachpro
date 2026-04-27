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
            setError(
              "Nenhum framework encontrado. Verifique as tabelas frameworks e configuration_questions no Supabase.",
            );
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
      className="fixed inset-0 z-[100] overflow-x-hidden overflow-y-auto overscroll-y-contain bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900"
      style={{ pointerEvents: "auto" }}
      onClick={onCancel}
      role="presentation"
    >
      {/* Wrapper: scroll no viewport; em telas baixas alinha ao topo para não cortar botões */}
      <div className="flex min-h-[100dvh] w-full min-w-0 items-start justify-center px-4 py-8 pb-12 sm:items-center sm:py-10">
        <div
          className="my-auto w-full max-w-[min(48rem,calc(100vw-2rem))] min-w-0 shrink rounded-[2rem] bg-white p-6 shadow-2xl sm:p-8 md:p-10 lg:p-12"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="criteria-framework-title"
          aria-describedby="criteria-framework-desc"
        >
        <div className="mb-8 md:mb-10">
          <h1
            id="criteria-framework-title"
            className="break-words text-xl font-black text-slate-900 sm:text-2xl md:text-3xl mb-3"
          >
            Configurar metodologia de vendas
          </h1>
          <p
            id="criteria-framework-desc"
            className="break-words text-slate-500 text-sm leading-relaxed sm:text-base md:text-lg"
          >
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
            <div className="mb-8 grid grid-cols-1 gap-3 sm:gap-4 md:mb-10 md:grid-cols-2">
              {frameworks.map((fw) => {
                const isSelected = selectedIds.has(fw.id);
                return (
                  <button
                    key={fw.id}
                    type="button"
                    onClick={() => handleToggle(fw.id)}
                    className={`min-w-0 rounded-2xl p-4 text-left transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 sm:p-6 border-2 ${
                      isSelected
                        ? "border-emerald-500 bg-emerald-50 shadow-[0_0_0_1px_rgb(16,185,129)]"
                        : "border-slate-200 hover:border-emerald-400 hover:-translate-y-0.5"
                    }`}
                    aria-pressed={isSelected}
                    aria-label={`${fw.name}. ${fw.description ?? ""}. ${isSelected ? "Selecionado." : "Não selecionado."}`}
                  >
                    <div className="flex min-w-0 justify-between items-start gap-2">
                      <h3 className="min-w-0 flex-1 break-words text-lg font-bold text-slate-800 sm:text-xl">
                        {fw.name}
                      </h3>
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
                      <p className="mt-2 break-words text-sm leading-relaxed text-slate-500">{fw.description}</p>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex w-full min-w-0 flex-col items-center gap-4">
              <div className="flex w-full max-w-sm min-w-0 flex-col gap-3 self-center sm:gap-4">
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
    </div>
  );
};
