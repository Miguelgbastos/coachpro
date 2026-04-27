import React, { useEffect, useMemo, useState } from "react";

export type KommoWebhookModalProps = {
  open: boolean;
  webhookUrl: string;
  onClose: () => void;
  onProceed: () => void;
};

export const KommoWebhookModal: React.FC<KommoWebhookModalProps> = ({
  open,
  webhookUrl,
  onClose,
  onProceed,
}) => {
  const [copied, setCopied] = useState(false);
  const canProceed = copied && webhookUrl.trim().length > 0;

  const displayUrl = useMemo(() => webhookUrl.trim(), [webhookUrl]);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open) return;
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kommo-webhook-title"
        aria-describedby="kommo-webhook-desc"
        className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-slate-100">
          <h2 id="kommo-webhook-title" className="text-lg font-black text-slate-900">
            Conectar Kommo CRM
          </h2>
          <p
            id="kommo-webhook-desc"
            className="text-sm text-slate-600 mt-2 leading-relaxed"
          >
            Copie o webhook abaixo e cole no Kommo/ComoCRM (ou no seu fluxo n8n) para
            começar a enviar conversas para o Coach Pro.
          </p>

          <div className="mt-5">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Webhook URL
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                value={displayUrl}
                readOnly
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-sm font-mono"
                aria-label="Webhook gerado para a integração Kommo CRM"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(displayUrl);
                    setCopied(true);
                  } catch {
                    // fallback: não bloqueia a jornada
                    setCopied(true);
                  }
                }}
                className="w-full sm:w-auto px-5 py-3 rounded-xl bg-blue-600 text-white font-black text-sm hover:bg-blue-700 transition-colors"
                aria-label="Copiar webhook"
              >
                {copied ? "Copiado" : "Copiar webhook"}
              </button>
            </div>
            {copied ? (
              <p className="mt-2 text-xs text-emerald-700 font-semibold">
                Webhook copiado. Pode continuar.
              </p>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                Você precisa copiar o webhook antes de continuar.
              </p>
            )}
          </div>
        </div>

        <div className="p-4 bg-slate-50 flex flex-col-reverse sm:flex-row gap-3 sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-white transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onProceed}
            disabled={!canProceed}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-black text-sm hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Continuar para o questionário de critérios"
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
};

