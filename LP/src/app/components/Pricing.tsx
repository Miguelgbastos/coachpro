import { Check, Zap, TrendingUp, Calculator } from "lucide-react";
import { Button } from "./ui/button";
import { useState } from "react";
import { trackEvent } from "../utils/analytics";

export function Pricing() {
  const [channels, setChannels] = useState(3);
  const [leadsPerMonth, setLeadsPerMonth] = useState(200);

  const channelCost = channels * 99;
  const leadCost = leadsPerMonth * 1;
  const totalMonthly = channelCost + leadCost;

  return (
    <section className="py-20 bg-gradient-to-b from-white via-green-50 to-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-green-100 text-green-700 rounded-full text-sm font-semibold mb-4">
            PREÇOS TRANSPARENTES
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            Pague Só Pelo Que Usar. <span className="text-green-700">Simples Assim.</span>
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            <strong>Sem mensalidades fixas astronômicas.</strong> Você paga por canal conectado 
            e por cada lead que a IA audita. Transparência total.
          </p>
        </div>

        {/* CARDS DE PREÇO */}
        <div className="grid md:grid-cols-2 gap-8 max-w-5xl mx-auto mb-16">
          {/* CARD 1: CANAL */}
          <div className="bg-white border-4 border-green-500 rounded-2xl p-8 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-green-700 text-white text-xs font-bold px-4 py-1 rounded-bl-xl">
              INFRAESTRUTURA
            </div>
            
            <div className="mb-6 mt-4">
              <div className="flex items-baseline gap-2 mb-2">
                <span className="text-5xl font-bold text-gray-900">R$99</span>
                <span className="text-xl text-gray-600">/mês</span>
              </div>
              <p className="text-lg text-gray-600">por canal WhatsApp conectado</p>
            </div>

            <div className="bg-green-50 rounded-xl p-4 mb-6">
              <p className="text-sm text-gray-700">
                <strong>O que é um canal?</strong><br />
                1 número de WhatsApp = 1 canal. Se você tem 3 números atendendo, são 3 canais.
              </p>
            </div>

            <ul className="space-y-3 mb-6">
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-green-700 flex-shrink-0 mt-0.5" />
                <span className="text-gray-700">Conexão via QR Code (sem API)</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-green-700 flex-shrink-0 mt-0.5" />
                <span className="text-gray-700">Sincronização de histórico completo</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-green-700 flex-shrink-0 mt-0.5" />
                <span className="text-gray-700">Monitoramento em tempo real 24/7</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-green-700 flex-shrink-0 mt-0.5" />
                <span className="text-gray-700">Dashboard completo por canal</span>
              </li>
            </ul>
          </div>

          {/* CARD 2: AUDITORIA IA */}
          <div className="bg-gradient-to-br from-yellow-400 via-yellow-300 to-yellow-400 border-4 border-yellow-500 rounded-2xl p-8 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-yellow-700 text-white text-xs font-bold px-4 py-1 rounded-bl-xl">
              INTELIGÊNCIA ARTIFICIAL
            </div>
            
            <div className="mb-6 mt-4">
              <div className="flex items-baseline gap-2 mb-2">
                <span className="text-5xl font-bold text-gray-900">R$1</span>
                <span className="text-xl text-gray-900">/lead</span>
              </div>
              <p className="text-lg text-gray-900">por conversa auditada pela IA</p>
            </div>

            <div className="bg-yellow-500 rounded-xl p-4 mb-6">
              <div className="flex items-start gap-2">
                <Zap className="w-5 h-5 text-gray-900 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-gray-900">
                  <strong>Você escolhe quais conversas auditar.</strong> Não é automático para todos os leads. 
                  Você tem controle total dos custos.
                </p>
              </div>
            </div>

            <ul className="space-y-3 mb-6">
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-gray-900 flex-shrink-0 mt-0.5" />
                <span className="text-gray-900 font-medium">Análise completa com Google Gemini AI</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-gray-900 flex-shrink-0 mt-0.5" />
                <span className="text-gray-900 font-medium">Heatmap score nos 5 pilares</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-gray-900 flex-shrink-0 mt-0.5" />
                <span className="text-gray-900 font-medium">Nota final + feedback detalhado</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 text-gray-900 flex-shrink-0 mt-0.5" />
                <span className="text-gray-900 font-medium">Script de vendas personalizado</span>
              </li>
            </ul>
          </div>
        </div>

        {/* CALCULADORA INTERATIVA */}
        <div id="plano-personalizado" className="max-w-4xl mx-auto bg-white border-2 border-gray-200 rounded-2xl p-8 shadow-xl mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 bg-green-100 rounded-xl flex items-center justify-center">
              <Calculator className="w-6 h-6 text-green-700" />
            </div>
            <div>
              <h3 className="text-2xl font-semibold">Monte seu plano personalizado</h3>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-8 mb-6">
            <div>
              <label id="label-channels" className="block text-sm font-semibold text-gray-700 mb-2">
                Quantos canais WhatsApp você tem?
              </label>
              <input
                id="channels"
                type="range"
                min="1"
                max="10"
                value={channels}
                onChange={(e) => setChannels(Number(e.target.value))}
                className="w-full h-2 bg-green-200 rounded-lg appearance-none cursor-pointer accent-green-600"
                aria-valuemin={1}
                aria-valuemax={10}
                aria-valuenow={channels}
                aria-labelledby="label-channels"
              />
              <div className="flex justify-between text-sm text-gray-600 mt-1">
                <span>1 canal</span>
                <span className="font-bold text-green-700 text-lg">{channels} canais</span>
                <span>10 canais</span>
              </div>
              <div className="bg-green-50 p-3 rounded-lg mt-3">
                <p className="text-sm text-gray-700">
                  {channels} {channels > 1 ? "canais" : "canal"} × R$99 = <strong className="text-green-700">R${channelCost}/mês</strong>
                </p>
              </div>
            </div>

            <div>
              <label id="label-leads" className="block text-sm font-semibold text-gray-700 mb-2">
                Quantos leads você quer auditar por mês?
              </label>
              <input
                id="leads"
                type="range"
                min="50"
                max="1000"
                step="50"
                value={leadsPerMonth}
                onChange={(e) => setLeadsPerMonth(Number(e.target.value))}
                className="w-full h-2 bg-yellow-200 rounded-lg appearance-none cursor-pointer accent-yellow-500"
                aria-valuemin={50}
                aria-valuemax={1000}
                aria-valuenow={leadsPerMonth}
                aria-labelledby="label-leads"
              />
              <div className="flex justify-between text-sm text-gray-600 mt-1">
                <span>50 leads</span>
                <span className="font-bold text-yellow-700 text-lg">{leadsPerMonth} leads</span>
                <span>1000 leads</span>
              </div>
              <div className="bg-yellow-50 p-3 rounded-lg mt-3">
                <p className="text-sm text-gray-700">
                  {leadsPerMonth} leads × R$1 = <strong className="text-yellow-700">R${leadCost}/mês</strong>
                </p>
              </div>
            </div>
          </div>

          <div className="border-t-2 border-gray-200 pt-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-gray-600 mb-1">Investimento total mensal:</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-bold text-gray-900">R${totalMonthly}</span>
                  <span className="text-lg text-gray-600">/mês</span>
                </div>
              </div>
              <div className="text-right">
                <div className="bg-green-100 text-green-700 px-4 py-2 rounded-lg inline-block">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-5 h-5" />
                    <div>
                      <p className="text-xs">Retorno esperado</p>
                      <p className="text-lg font-bold">+38% vendas</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            
            <Button 
              size="lg" 
              className="w-full bg-green-600 hover:bg-green-700 text-white text-lg py-6"
              asChild
            >
              <a
                href={`/checkout?channels=${channels}&leads=${leadsPerMonth}`}
                onClick={() =>
                  trackEvent("begin_checkout", {
                    value: totalMonthly,
                    currency: "BRL",
                    channels,
                    leads_per_month: leadsPerMonth,
                  })
                }
              >
                Começar com {channels} {channels > 1 ? "canais" : "canal"} agora
              </a>
            </Button>
          </div>
        </div>

        {/* GARANTIAS E QUEBRA DE OBJEÇÕES */}
        <div className="max-w-4xl mx-auto">
          <div className="bg-gradient-to-r from-green-600 to-emerald-600 rounded-2xl p-8 text-white text-center">
            <h3 className="text-2xl font-semibold mb-4">Sem Pegadinhas. Sem Taxas Escondidas.</h3>
            <div className="grid sm:grid-cols-3 gap-6 text-sm">
              <div>
                <div className="text-3xl mb-2">✓</div>
                <p><strong>Sem contrato de fidelidade</strong><br />Cancele quando quiser</p>
              </div>
              <div>
                <div className="text-3xl mb-2">✓</div>
                <p><strong>Sem custo de API</strong><br />Economia garantida</p>
              </div>
              <div>
                <div className="text-3xl mb-2">✓</div>
                <p><strong>Suporte incluído</strong><br />Time sempre disponível</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
