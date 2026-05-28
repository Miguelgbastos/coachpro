import React, { useState } from "react";
import { UserPlan } from "../../src/services/plan-api";
import { createCheckout } from "../../src/services/plan-api";
import { publishNotice } from "../../src/utils/notice-bus";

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
const IconChevron = ({ open }: { open?: boolean }) => (
  <svg
    className={`w-5 h-5 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    aria-hidden
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
  </svg>
);

/** Alinhado com POST /api/checkout/create */
const CHECKOUT_ANALYSES_MIN = 50;
const CHECKOUT_ANALYSES_SLIDER_MAX = 1000;
const CHECKOUT_ANALYSES_INPUT_MAX = 50000;

const clampAnalysesForCheckout = (n: number) => {
  const stepped = Math.round(n / 50) * 50;
  return Math.min(
    CHECKOUT_ANALYSES_INPUT_MAX,
    Math.max(CHECKOUT_ANALYSES_MIN, stepped),
  );
};

interface PlanCreditsContentProps {
  plan: UserPlan | null;
  onRefresh: () => void;
  planLoading?: boolean;
}

export const PlanCreditsContent: React.FC<PlanCreditsContentProps> = ({
  plan,
  onRefresh,
  planLoading = false,
}) => {
  const [loading, setLoading] = useState(false);
  const [usageOpen, setUsageOpen] = useState(true);
  const [purchaseOpen, setPurchaseOpen] = useState(true);
  const [analysesPerMonth, setAnalysesPerMonth] = useState(() =>
    clampAnalysesForCheckout(plan?.analysesPerMonth || 200),
  );
  const [analysesInput, setAnalysesInput] = useState(() =>
    String(clampAnalysesForCheckout(plan?.analysesPerMonth || 200)),
  );

  React.useEffect(() => {
    if (!plan) return;
    const next = clampAnalysesForCheckout(plan.analysesPerMonth || analysesPerMonth);
    setAnalysesPerMonth(next);
    setAnalysesInput(String(next));
  }, [plan?.analysesPerMonth]);

  const handleSliderChange = (value: number) => {
    const next = clampAnalysesForCheckout(value);
    setAnalysesPerMonth(next);
    setAnalysesInput(String(next));
  };

  const handleAnalysesInputChange = (raw: string) => {
    setAnalysesInput(raw);
    const parsed = parseInt(raw.replace(/\D/g, ""), 10);
    if (Number.isNaN(parsed)) return;
    setAnalysesPerMonth(clampAnalysesForCheckout(parsed));
  };

  const handleAnalysesInputBlur = () => {
    setAnalysesInput(String(analysesPerMonth));
  };

  const handleBuyMore = async () => {
    setLoading(true);
    try {
      const result = await createCheckout(analysesPerMonth);
      if (result?.initPoint) {
        window.location.href = result.initPoint;
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erro ao criar checkout";
      publishNotice({
        title: "Checkout",
        message,
      });
    } finally {
      setLoading(false);
    }
  };

  const totalMonthly = analysesPerMonth;
  const canAnalyzeMore = plan ? plan.currentUsages > 0 : false;
  const sliderValue = Math.min(analysesPerMonth, CHECKOUT_ANALYSES_SLIDER_MAX);

  return (
    <>
        <div className="space-y-3 mb-8">
          <details
            open={usageOpen}
            onToggle={(e) => setUsageOpen((e.target as HTMLDetailsElement).open)}
            className="bg-[#161b22] rounded-xl border border-slate-800/80 shadow-sm group"
          >
            <summary className="flex items-center justify-between gap-3 p-5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 bg-amber-500/15 rounded-xl flex items-center justify-center text-amber-400 shrink-0">
                  <IconBarChart />
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold text-slate-100">Análises usadas este mês</h2>
                  <p className="text-sm text-slate-400 truncate">
                    {plan?.analysesUsedThisMonth ?? 0} de {plan?.analysesPerMonth ?? 0} ·{" "}
                    {plan?.currentUsages ?? 0} disponíveis
                  </p>
                </div>
              </div>
              <IconChevron open={usageOpen} />
            </summary>
            <div className="px-5 pb-5 pt-0 border-t border-slate-800/60 space-y-2 text-sm text-slate-400">
              <p>
                Plano atual:{" "}
                <span className="text-slate-200 font-medium">
                  {plan?.analysesPerMonth ?? 0} análises/mês
                </span>
              </p>
              <p>
                Utilizadas:{" "}
                <span className="text-slate-200">{plan?.analysesUsedThisMonth ?? 0}</span>
              </p>
              <p>
                Disponíveis agora:{" "}
                <span className="text-slate-200">{plan?.currentUsages ?? 0}</span>
              </p>
              {plan?.periodEnd ? (
                <p>
                  Renovação:{" "}
                  <span className="text-slate-200">
                    {new Date(plan.periodEnd).toLocaleDateString("pt-BR")}
                  </span>
                </p>
              ) : null}
              <p className="pt-1">
                {!canAnalyzeMore && plan
                  ? "Você atingiu o limite de análises. Compre mais créditos para continuar."
                  : "Cada análise de conversa consome 1 crédito."}
              </p>
            </div>
          </details>
        </div>

        {!plan?.hasPlan ? (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-6 mb-6">
            <p className="text-amber-200 font-medium mb-2">Você ainda não tem um plano ativo.</p>
            <p className="text-amber-100/80 text-sm mb-4">
              Escolha quantas análises deseja por mês e assine para começar a usar o Coach Pro.
            </p>
            <button
              type="button"
              onClick={onRefresh}
              disabled={planLoading}
              className="text-amber-200 underline font-medium hover:no-underline disabled:opacity-50"
            >
              {planLoading ? "Carregando…" : "Recarregar plano"}
            </button>
          </div>
        ) : null}

        <details
          open={purchaseOpen}
          onToggle={(e) => setPurchaseOpen((e.target as HTMLDetailsElement).open)}
          className="bg-[#161b22] rounded-xl border border-slate-800/80 shadow-sm"
        >
          <summary className="flex items-center justify-between gap-3 p-5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-3">
              <span className="text-emerald-400">
                <IconCreditCard />
              </span>
              <h2 className="font-semibold text-slate-100">Comprar mais créditos</h2>
            </div>
            <IconChevron open={purchaseOpen} />
          </summary>

          <div className="px-5 pb-5 border-t border-slate-800/60">
            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="analyses-slider"
                  className="block text-sm font-medium text-slate-300 mb-2"
                >
                  Análises por mês
                </label>
                <input
                  id="analyses-slider"
                  type="range"
                  min={CHECKOUT_ANALYSES_MIN}
                  max={CHECKOUT_ANALYSES_SLIDER_MAX}
                  step="50"
                  value={sliderValue}
                  onChange={(e) => handleSliderChange(Number(e.target.value))}
                  className="w-full h-2 bg-amber-500/20 rounded-lg accent-amber-500"
                  aria-valuemin={CHECKOUT_ANALYSES_MIN}
                  aria-valuemax={CHECKOUT_ANALYSES_SLIDER_MAX}
                  aria-valuenow={sliderValue}
                />
                <p className="text-xs text-slate-500 mt-1">
                  Arraste até {CHECKOUT_ANALYSES_SLIDER_MAX.toLocaleString("pt-BR")} análises ou digite um valor maior abaixo.
                </p>
              </div>

              <div>
                <label
                  htmlFor="analyses-input"
                  className="block text-sm font-medium text-slate-300 mb-2"
                >
                  Quantidade de análises
                </label>
                <input
                  id="analyses-input"
                  type="number"
                  min={CHECKOUT_ANALYSES_MIN}
                  max={CHECKOUT_ANALYSES_INPUT_MAX}
                  step="50"
                  value={analysesInput}
                  onChange={(e) => handleAnalysesInputChange(e.target.value)}
                  onBlur={handleAnalysesInputBlur}
                  className="w-full max-w-xs px-3 py-2 rounded-lg bg-[#0f1419] border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  aria-label="Quantidade de análises por mês"
                />
                <p className="text-sm text-slate-400 mt-2">
                  {analysesPerMonth.toLocaleString("pt-BR")} análises × R$1 = R$
                  {totalMonthly.toLocaleString("pt-BR")}/mês
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-800/60">
              <p className="font-bold text-lg text-slate-100">
                Total: R${totalMonthly.toLocaleString("pt-BR")}/mês
              </p>
              <button
                type="button"
                onClick={handleBuyMore}
                disabled={loading}
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 text-white font-medium rounded-xl flex items-center gap-2"
                aria-label="Assinar com cartão via Stripe"
              >
                {loading ? <IconLoader /> : "Assinar com cartão (Stripe)"}
              </button>
            </div>
          </div>
        </details>
    </>
  );
};

interface CreditsPageProps extends PlanCreditsContentProps {
  onBack?: () => void;
}

export const CreditsPage: React.FC<CreditsPageProps> = ({
  onBack,
  ...contentProps
}) => (
  <div className="h-full flex flex-col overflow-auto bg-[#0f1419] text-slate-200">
    <div className="max-w-2xl mx-auto w-full p-6">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-400 hover:text-emerald-300 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-lg px-1 py-1"
          aria-label="Voltar para configurações"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
          </svg>
          Voltar para configurações
        </button>
      ) : null}
      <h1 className="text-2xl font-bold text-slate-100 mb-6">Meu Plano e Créditos</h1>
      <PlanCreditsContent {...contentProps} />
    </div>
  </div>
);
