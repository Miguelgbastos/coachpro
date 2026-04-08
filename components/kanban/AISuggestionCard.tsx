import React from "react";
import type { AIStageSuggestion } from "@/src/services/kanban-api";

interface AISuggestionCardProps {
  suggestion: AIStageSuggestion;
  currentStageName: string;
  suggestedStageName: string;
  suggestedStageColor: string;
  onApprove: () => void;
  onReject: () => void;
  onCorrect: () => void;
  loading: boolean;
}

export const AISuggestionCard: React.FC<AISuggestionCardProps> = ({
  suggestion,
  currentStageName,
  suggestedStageName,
  suggestedStageColor,
  onApprove,
  onReject,
  onCorrect,
  loading,
}) => {
  const confidencePercent = Math.round(suggestion.confidence * 100);
  const confidenceColor =
    confidencePercent >= 85
      ? "text-green-400 bg-green-400/10"
      : confidencePercent >= 60
        ? "text-yellow-400 bg-yellow-400/10"
        : "text-red-400 bg-red-400/10";

  return (
    <div className="bg-gradient-to-br from-blue-900/30 to-purple-900/20 border border-blue-500/20 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-blue-400 bg-blue-400/10 px-2 py-0.5 rounded">
            Sugestão da IA
          </span>
          <span className={`text-xs font-bold px-2 py-0.5 rounded ${confidenceColor}`}>
            {confidencePercent}%
          </span>
        </div>
        {suggestion.closing_score != null && (
          <span className="text-xs text-gray-400">
            Score: <span className="text-white font-medium">{suggestion.closing_score}</span>
          </span>
        )}
      </div>

      {/* Stage transition */}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-gray-400">{currentStageName}</span>
        <svg className="w-4 h-4 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
        </svg>
        <span className="font-medium text-white flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: suggestedStageColor }} />
          {suggestedStageName}
        </span>
      </div>

      {/* Reasons */}
      {suggestion.reasons.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
            Motivos
          </span>
          <ul className="space-y-0.5">
            {suggestion.reasons.map((r, i) => (
              <li key={i} className="text-xs text-gray-300 flex items-start gap-1.5">
                <span className="text-green-400 mt-0.5">•</span>
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Objections */}
      {suggestion.objections.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
            Objeções
          </span>
          <div className="flex flex-wrap gap-1">
            {suggestion.objections.map((o, i) => (
              <span
                key={i}
                className="text-[11px] text-orange-300 bg-orange-400/10 px-1.5 py-0.5 rounded"
              >
                {o}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Risk flags */}
      {suggestion.risk_flags.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
            Riscos
          </span>
          <div className="flex flex-wrap gap-1">
            {suggestion.risk_flags.map((f, i) => (
              <span
                key={i}
                className="text-[11px] text-red-300 bg-red-400/10 px-1.5 py-0.5 rounded"
              >
                ⚠ {f}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Next best action */}
      {suggestion.next_best_action && (
        <div className="bg-gray-800/50 rounded-lg p-2">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold block mb-0.5">
            Próxima ação
          </span>
          <p className="text-xs text-gray-200">{suggestion.next_best_action}</p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-1">
        <button
          onClick={onApprove}
          disabled={loading}
          className="flex-1 py-2 text-sm font-medium rounded-lg bg-green-600 hover:bg-green-500 text-white disabled:opacity-50 transition-colors"
          aria-label="Aprovar sugestão"
        >
          Aprovar
        </button>
        <button
          onClick={onReject}
          disabled={loading}
          className="flex-1 py-2 text-sm font-medium rounded-lg bg-red-600/80 hover:bg-red-600 text-white disabled:opacity-50 transition-colors"
          aria-label="Rejeitar sugestão"
        >
          Rejeitar
        </button>
        <button
          onClick={onCorrect}
          disabled={loading}
          className="flex-1 py-2 text-sm font-medium rounded-lg bg-yellow-600/80 hover:bg-yellow-600 text-white disabled:opacity-50 transition-colors"
          aria-label="Corrigir estágio"
        >
          Corrigir
        </button>
      </div>
    </div>
  );
};
