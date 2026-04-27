import React, { useEffect, useCallback } from "react";

export type ConfirmRemoveInstanceModalProps = {
  open: boolean;
  instanceLabel: string;
  loading?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
};

/**
 * Modal de confirmação para remover uma instância WhatsApp — alinhado ao visual
 * do app (painéis claros, cantos arredondados, ações primárias/secundárias).
 */
export const ConfirmRemoveInstanceModal: React.FC<ConfirmRemoveInstanceModalProps> = ({
  open,
  instanceLabel,
  loading = false,
  errorMessage,
  onCancel,
  onConfirm,
}) => {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!open || loading) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    },
    [open, loading, onCancel],
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-remove-instance-title"
        aria-describedby="confirm-remove-instance-desc"
        className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-slate-100">
          <h2
            id="confirm-remove-instance-title"
            className="text-lg font-black text-slate-900"
          >
            Remover instância?
          </h2>
          <p id="confirm-remove-instance-desc" className="text-sm text-slate-600 mt-2 leading-relaxed">
            <span className="font-semibold text-slate-800">{instanceLabel}</span>
            <br />
            <br />
            O WhatsApp desta instância será desligado no servidor. Na base de dados (Supabase) serão
            apagados: conversas, mensagens, heatmaps, análises, o registo desta instância, respostas de
            onboarding/critérios por fonte, seleções de frameworks e playbooks associados só a esta
            instância — a persistência é aplicada diretamente nas tabelas do projeto.
            <br />
            <br />
            O cache local das conversas desta fonte também será limpo neste dispositivo.
          </p>
          {errorMessage ? (
            <p
              className="mt-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2"
              role="alert"
            >
              {errorMessage}
            </p>
          ) : null}
        </div>
        <div className="p-4 bg-slate-50 flex flex-col-reverse sm:flex-row gap-3 sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-white disabled:opacity-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={loading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-red-600 text-white font-black text-sm hover:bg-red-700 shadow-lg shadow-red-600/20 disabled:opacity-60 transition-colors"
          >
            {loading ? "A remover…" : "Remover definitivamente"}
          </button>
        </div>
      </div>
    </div>
  );
};
