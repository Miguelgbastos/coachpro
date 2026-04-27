import React from 'react';
import { HeatmapAnalysis } from '../../types';
import { HeatmapScoreProps } from './types';



const PILARES = [
  { key: 'estrutura', label: 'ESTRUTURA', emoji: '📋' },
  { key: 'spiced', label: 'SPIN', emoji: '🔍' },
  { key: 'solucao', label: 'SOLUÇÃO', emoji: '💡' },
  { key: 'objeções', label: 'OBJEÇÕES', emoji: '🛡️' },
  { key: 'rapport', label: 'RAPPORT', emoji: '🤝' },
] as const;

/** Garante que analise tenha a chave objeções (API/DB às vezes retorna objecoes). */
const normalizeAnalise = (analise: HeatmapAnalysis['analise']): HeatmapAnalysis['analise'] => {
  if (!analise) return analise;
  const a = analise as Record<string, { nota: number; justificativa: string }>;
  if (a.objeções != null) return analise;
  if (a.objecoes != null) {
    return { ...analise, objeções: a.objecoes } as HeatmapAnalysis['analise'];
  }
  return analise;
};

const getScoreColor = (nota: number): string => {
  if (nota >= 8) return 'bg-emerald-500';
  if (nota >= 6) return 'bg-yellow-500';
  return 'bg-red-500';
};

const getScoreColor100 = (nota: number): string => {
  if (nota >= 70) return 'bg-emerald-500';
  if (nota >= 40) return 'bg-yellow-500';
  return 'bg-red-500';
};

const getStatusColor = (status: string): string => {
  switch (status) {
    case 'Destaque':
      return 'bg-emerald-100 text-emerald-700 border-emerald-300';
    case 'Alerta':
      return 'bg-red-100 text-red-700 border-red-300';
    default:
      return 'bg-yellow-100 text-yellow-700 border-yellow-300';
  }
};

export const HeatmapScore: React.FC<HeatmapScoreProps> = ({
  analysis,
  analysisScope: scope,
}) => {
  const {
    analise: analiseRaw,
    nota_final,
    performance_status,
    nota_diagnostico,
    nota_qualificacao,
    nota_autoridade,
    probabilidade_fechamento,
  } = analysis;

  const analise = normalizeAnalise(analiseRaw);

  const subs = {
    diagn: scope?.adherence.find((a) => a.metric === "diagnostico")?.subtitle ?? "SPICED",
    qual: scope?.adherence.find((a) => a.metric === "qualificacao")?.subtitle ?? "MEDDIC",
    auth: scope?.adherence.find((a) => a.metric === "autoridade")?.subtitle ?? "Challenger",
  };

  const showLayer = (
    key: "diagnostico" | "qualificacao" | "autoridade" | "probabilidade_fechamento",
  ): boolean => {
    if (key === "diagnostico") {
      if (scope?.filterActive && !scope.includeLayerMetrics.diagnostico) return false;
      return typeof nota_diagnostico === "number";
    }
    if (key === "qualificacao") {
      if (scope?.filterActive && !scope.includeLayerMetrics.qualificacao) return false;
      return typeof nota_qualificacao === "number";
    }
    if (key === "autoridade") {
      if (scope?.filterActive && !scope.includeLayerMetrics.autoridade) return false;
      return typeof nota_autoridade === "number";
    }
    if (scope?.filterActive && !scope.includeLayerMetrics.probabilidade_fechamento) return false;
    return typeof probabilidade_fechamento === "number";
  };

  const pillarsForUi = scope?.filterActive
    ? PILARES.filter((p) => scope.pillarKeys.includes(p.key))
    : [...PILARES];

  const hasCamadas =
    showLayer("diagnostico") ||
    showLayer("qualificacao") ||
    showLayer("autoridade") ||
    showLayer("probabilidade_fechamento");

  return (
    <div className="space-y-6 min-w-0">
      {/* Header com Nota Final e Status */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 rounded-2xl p-4 sm:p-6 border border-slate-200 min-w-0">
          <div className="text-xs font-black text-slate-500 uppercase tracking-wider mb-2">Nota Final</div>
          <div className="text-3xl sm:text-4xl font-black text-slate-800">{nota_final.toFixed(1)}</div>
          <div className="text-xs text-slate-500 mt-1">
            {scope?.filterActive
              ? `Média: ${scope.pillarKeys.length} pilar(es) ativo(s)`
              : "Média dos 5 pilares"}
          </div>
        </div>
        <div className={`rounded-2xl p-4 sm:p-6 border-2 min-w-0 ${getStatusColor(performance_status)}`}>
          <div className="text-xs font-black uppercase tracking-wider mb-2">Status</div>
          <div className="text-xl sm:text-2xl font-black">{performance_status}</div>
        </div>
      </div>

      {/* Métricas em 3 camadas + probabilidade: cards em destaque (quando disponíveis) */}
      {hasCamadas && (
        <>
          <h4 className="text-sm font-black text-slate-700 uppercase tracking-wider">Outros apontamentos</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 min-w-0">
            {showLayer("diagnostico") && (
              <div className="bg-white rounded-xl border-2 border-slate-200 p-4 sm:p-5 min-w-0">
                <div className="flex flex-col gap-2">
                  <span className="font-bold text-slate-800 text-sm leading-tight break-words">
                    Diagnóstico <span className="text-slate-500 font-normal">({subs.diagn})</span>
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg self-start ${getScoreColor100(nota_diagnostico)} text-white font-black text-sm`}>
                    {nota_diagnostico}%
                  </span>
                </div>
              </div>
            )}
            {showLayer("qualificacao") && (
              <div className="bg-white rounded-xl border-2 border-slate-200 p-4 sm:p-5 min-w-0">
                <div className="flex flex-col gap-2">
                  <span className="font-bold text-slate-800 text-sm leading-tight break-words">
                    Qualificação <span className="text-slate-500 font-normal">({subs.qual})</span>
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg self-start ${getScoreColor100(nota_qualificacao)} text-white font-black text-sm`}>
                    {nota_qualificacao}%
                  </span>
                </div>
              </div>
            )}
            {showLayer("autoridade") && (
              <div className="bg-white rounded-xl border-2 border-slate-200 p-4 sm:p-5 min-w-0">
                <div className="flex flex-col gap-2">
                  <span className="font-bold text-slate-800 text-sm leading-tight break-words">
                    Autoridade <span className="text-slate-500 font-normal">({subs.auth})</span>
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg self-start ${getScoreColor100(nota_autoridade)} text-white font-black text-sm`}>
                    {nota_autoridade}%
                  </span>
                </div>
              </div>
            )}
            {showLayer("probabilidade_fechamento") && (
              <div className="bg-white rounded-xl border-2 border-slate-200 p-4 sm:p-5 min-w-0">
                <div className="flex flex-col gap-2">
                  <span className="font-bold text-slate-800 text-sm leading-tight break-words">
                    Prob. Fechamento
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg self-start ${getScoreColor100(probabilidade_fechamento)} text-white font-black text-sm`}>
                    {probabilidade_fechamento}%
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Título da seção dos 5 pilares */}
      <h4 className="text-sm font-black text-slate-700 uppercase tracking-wider">Pilares</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 min-w-0">
        {pillarsForUi.map((pilar) => {
          const pilarData = analise?.[pilar.key];
          const nota = pilarData?.nota ?? 0;

          return (
            <div
              key={pilar.key}
              className="bg-white rounded-xl border-2 border-slate-200 p-4 sm:p-5 min-w-0 overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="font-black text-slate-800 text-sm">{pilar.label}</span>
                <span className={`px-2.5 py-1 rounded-lg flex-shrink-0 ${getScoreColor(nota)} text-white font-black text-sm`}>
                  {nota.toFixed(1)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detalhamento por Pilar */}
      <div className="bg-slate-50 rounded-xl p-4 sm:p-6 border border-slate-200 min-w-0 overflow-hidden">
        <h4 className="text-sm font-black text-slate-700 uppercase tracking-wider mb-4">Detalhamento por Pilar</h4>
        <div className="space-y-3">
          {pillarsForUi.map((pilar) => {
            const pilarData = analise?.[pilar.key];
            const nota = pilarData?.nota ?? 0;
            const justificativa = (pilarData?.justificativa ?? '').trim() || null;

            return (
              <div key={pilar.key} className="flex items-start gap-3 sm:gap-4 min-w-0">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="flex-shrink-0">{pilar.emoji}</span>
                    <span className="font-bold text-slate-700 text-sm">{pilar.label}</span>
                    <span className={`px-2 py-0.5 rounded flex-shrink-0 ${getScoreColor(nota)} text-white text-xs font-black`}>
                      {nota.toFixed(1)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed break-words">
                    {justificativa || '— Justificativa não disponível para este pilar.'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
