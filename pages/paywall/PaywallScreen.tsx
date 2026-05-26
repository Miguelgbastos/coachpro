import React from "react";
import { PaywallScreenProps } from "./types";

/** LP noutro domínio (coachpro.ia.br); override com VITE_LANDING_CHECKOUT_URL se necessário */
const CHECKOUT_URL =
  typeof import.meta.env.VITE_LANDING_CHECKOUT_URL === "string" &&
  import.meta.env.VITE_LANDING_CHECKOUT_URL.length > 0
    ? import.meta.env.VITE_LANDING_CHECKOUT_URL
    : "https://coachpro.ia.br/checkout";

export const PaywallScreen: React.FC<PaywallScreenProps> = ({
  userName,
  onLogout,
  title = "Olá!",
  message = "Para acessar o Coach Pro e conectar seu WhatsApp, você precisa de um plano ativo.",
  showCheckout = true,
}) => {
  const handleGoToCheckout = () => {
    window.location.href = CHECKOUT_URL;
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 p-6">
      <div className="w-full max-w-lg bg-white p-12 rounded-3xl shadow-xl text-center space-y-8 border border-slate-100 animate-fade-in">
        <div className="space-y-2">
          <div className="w-16 h-16 bg-amber-100 rounded-2xl mx-auto flex items-center justify-center mb-4">
            <svg
              className="w-10 h-10 text-amber-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
          </div>
          <h2 className="text-2xl font-black text-slate-800">
            {title === "Olá!" ? `Olá, ${userName}!` : title}
          </h2>
          <p className="text-slate-600 text-sm">{message}</p>
        </div>

        {showCheckout ? (
        <div className="bg-slate-50 rounded-2xl p-6 space-y-3 text-left">
          <h3 className="font-bold text-slate-700 text-sm">
            O que você ganha com o plano:
          </h3>
          <ul className="text-sm text-slate-600 space-y-2">
            <li className="flex items-center gap-2">
              <span className="text-emerald-500 font-bold" aria-hidden>✓</span>
              Conectar seu WhatsApp via QR Code
            </li>
            <li className="flex items-center gap-2">
              <span className="text-emerald-500 font-bold" aria-hidden>✓</span>
              Auditoria de atendimento com IA em tempo real
            </li>
            <li className="flex items-center gap-2">
              <span className="text-emerald-500 font-bold" aria-hidden>✓</span>
              Relatórios e evolução por atendente
            </li>
            <li className="flex items-center gap-2">
              <span className="text-emerald-500 font-bold" aria-hidden>✓</span>
              Planos flexíveis: pague por canal e por lead auditado
            </li>
          </ul>
        </div>
        ) : null}

        <div className="space-y-3">
          {showCheckout ? (
          <button
            onClick={handleGoToCheckout}
            className="w-full py-4 bg-emerald-500 text-white font-black rounded-xl hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
            aria-label="Assinar plano e acessar o Coach Pro"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
              />
            </svg>
            ASSINAR E COMEÇAR
          </button>
          ) : null}
          <button
            onClick={onLogout}
            className="w-full py-3 text-slate-400 font-bold text-sm hover:text-slate-600 transition-colors"
            aria-label="Sair da conta"
          >
            Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
};
