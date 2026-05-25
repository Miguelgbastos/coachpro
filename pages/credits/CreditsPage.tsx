import React, { useState } from "react";
import { UserPlan } from "../../src/services/plan-api";
import { createCheckout } from "../../src/services/plan-api";
import { publishNotice } from "../../src/utils/notice-bus";

const IconMessageSquare = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
  </svg>
);
const IconBarChart = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
  </svg>
);
const IconCreditCard = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
  </svg>
);
const IconLoader = () => (
  <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
  </svg>
);

/** Alinhado com POST /api/checkout/create (subscription-routes): 50–1000 */
const CHECKOUT_ANALYSES_MIN = 50;
const CHECKOUT_ANALYSES_MAX = 1000;
const CHECKOUT_CHANNELS_MIN = 1;
const CHECKOUT_CHANNELS_MAX = 10;

const clampChannels = (n: number) =>
  Math.min(CHECKOUT_CHANNELS_MAX, Math.max(CHECKOUT_CHANNELS_MIN, Math.round(n)));
const clampAnalysesForCheckout = (n: number) => {
  const stepped = Math.round(n / 50) * 50;
  return Math.min(
    CHECKOUT_ANALYSES_MAX,
    Math.max(CHECKOUT_ANALYSES_MIN, stepped),
  );
};

interface CreditsPageProps {
  plan: UserPlan | null;
  connectionsCount: number;
  onRefresh: () => void;
  planLoading?: boolean;
}

export const CreditsPage: React.FC<CreditsPageProps> = ({
  plan,
  connectionsCount,
  onRefresh,
  planLoading = false,
}) => {
  const [loading, setLoading] = useState(false);
  const [channels, setChannels] = useState(() =>
    clampChannels(plan?.channelsLimit || 3),
  );
  const [analysesPerMonth, setAnalysesPerMonth] = useState(() =>
    clampAnalysesForCheckout(plan?.analysesPerMonth || 200),
  );

  // Plano pode carregar depois; nunca enviar fora do limite da API
  React.useEffect(() => {
    if (!plan) return;
    setChannels((c) => clampChannels(plan.channelsLimit || c));
    setAnalysesPerMonth((l) =>
      clampAnalysesForCheckout(plan.analysesPerMonth || l),
    );
  }, [plan?.channelsLimit, plan?.analysesPerMonth]);

  const handleBuyMore = async () => {
    setLoading(true);
    try {
      console.log("[v0] Iniciando checkout com:", { channels, analysesPerMonth });
      const result = await createCheckout(
        clampChannels(channels),
        clampAnalysesForCheckout(analysesPerMonth),
      );
      console.log("[v0] Resultado checkout:", result);
      if (result?.initPoint) {
        window.location.href = result.initPoint;
      }
    } catch (err: any) {
      console.log("[v0] Erro ao criar checkout:", err);
      publishNotice({
        title: "Checkout",
        message: err?.message || "Erro ao criar checkout",
      });
    } finally {
      setLoading(false);
    }
  };

  const totalMonthly = channels * 99 + analysesPerMonth * 1;
  const canAddChannel = plan ? connectionsCount < plan.channelsLimit : false;
  const canAnalyzeMore = plan
    ? plan.currentUsages > 0
    : false;

  return (
    <div className="h-full flex flex-col p-6 overflow-auto bg-[#0f1419] text-slate-200">
      <div className="max-w-2xl mx-auto w-full">
        <h1 className="text-2xl font-bold text-slate-100 mb-6">Meu Plano e Créditos</h1>

        <div className="space-y-4 mb-8">
          <div className="bg-[#161b22] rounded-xl border border-slate-800/80 p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-emerald-500/15 rounded-xl flex items-center justify-center text-emerald-400">
                <IconMessageSquare />
              </div>
              <div>
                <h2 className="font-semibold text-slate-100">Canais WhatsApp</h2>
                <p className="text-sm text-slate-400">
                  {plan?.channelsLimit ?? 0} de {plan?.channelsLimit ?? 0} utilizados
                </p>
              </div>
            </div>
            <p className="text-slate-400 text-sm">
              {connectionsCount} canal(is) conectado(s).{" "}
              {!canAddChannel && plan && "Você atingiu o limite. Compre mais canais para conectar mais números."}
            </p>
          </div>

          <div className="bg-[#161b22] rounded-xl border border-slate-800/80 p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-amber-500/15 rounded-xl flex items-center justify-center text-amber-400">
                <IconBarChart />
              </div>
              <div>
                <h2 className="font-semibold text-slate-100">
                  Análises usadas este mês
                </h2>
                <p className="text-sm text-slate-500">
                  {plan?.analysesUsedThisMonth ?? 0} de {plan?.analysesPerMonth ?? 0}
                </p>
                <p className="text-sm text-slate-500">
                  Disponíveis agora: {plan?.currentUsages ?? 0}
                </p>
              </div>
            </div>
            <p className="text-slate-400 text-sm">
              {!canAnalyzeMore && plan
                ? "Você atingiu o limite de análises. Compre mais créditos para continuar."
                : "Cada análise de conversa consome 1 crédito."}
            </p>
          </div>
        </div>

        {!plan?.hasPlan ? (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 mb-6">
            <p className="text-amber-800 font-medium mb-2">Você ainda não tem um plano ativo.</p>
            <p className="text-amber-700 text-sm mb-4">
              Escolha quantos canais e análises deseja e assine para começar a usar o Coach Pro.
            </p>
            <button
              type="button"
              onClick={onRefresh}
              disabled={planLoading}
              className="text-amber-800 underline font-medium hover:no-underline disabled:opacity-50"
            >
              {planLoading ? "Carregando…" : "Recarregar plano"}
            </button>
          </div>
        ) : null}

        <div className="bg-[#161b22] rounded-xl border border-slate-800/80 p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <span className="text-emerald-600"><IconCreditCard /></span>
            <h2 className="font-semibold text-slate-100">Comprar mais créditos ou canais</h2>
          </div>

          <div className="grid gap-4 mb-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Canais WhatsApp
              </label>
              <input
                type="range"
                min="1"
                max="10"
                value={channels}
                onChange={(e) => setChannels(Number(e.target.value))}
                className="w-full h-2 bg-emerald-200 rounded-lg accent-emerald-600"
              />
              <p className="text-sm text-slate-400 mt-1">{channels} canais × R$99 = R${channels * 99}/mês</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Análises por mês
              </label>
              <input
                type="range"
                min="50"
                max="1000"
                step="50"
                value={analysesPerMonth}
                onChange={(e) => setAnalysesPerMonth(Number(e.target.value))}
                className="w-full h-2 bg-amber-200 rounded-lg accent-amber-500"
              />
              <p className="text-sm text-slate-400 mt-1">
                {analysesPerMonth} análises × R$1 = R${analysesPerMonth}/mês
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t">
            <p className="font-bold text-lg">Total: R${totalMonthly}/mês</p>
            <button
              onClick={handleBuyMore}
              disabled={loading}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-medium rounded-xl flex items-center gap-2"
            >
              {loading ? (
                <IconLoader />
              ) : (
                "Assinar com cartão (Stripe)"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
