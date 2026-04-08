import React, { useState, useEffect, useCallback } from "react";
import type {
  Lead,
  PipelineStage,
  AIStageSuggestion,
  KanbanChangeLog,
} from "@/src/services/kanban-api";
import {
  approveSuggestion,
  rejectSuggestion,
  correctSuggestion,
  getLeadHistory,
  analyzeStageSuggestion,
} from "@/src/services/kanban-api";
import { AISuggestionCard } from "./AISuggestionCard";
import { LeadTimeline } from "./LeadTimeline";

interface LeadDrawerProps {
  lead: Lead;
  stages: PipelineStage[];
  suggestion: AIStageSuggestion | null;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export const LeadDrawer: React.FC<LeadDrawerProps> = ({
  lead,
  stages,
  suggestion,
  onClose,
  onRefresh,
}) => {
  const [history, setHistory] = useState<KanbanChangeLog[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [showCorrectModal, setShowCorrectModal] = useState(false);
  const [correctStageId, setCorrectStageId] = useState("");
  const [correctReason, setCorrectReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(false);

  const currentStage = stages.find((s) => s.id === lead.stage_id);
  const suggestedStage = suggestion
    ? stages.find((s) => s.id === suggestion.suggested_stage_id)
    : null;

  const loadHistory = useCallback(async () => {
    try {
      const logs = await getLeadHistory(lead.id);
      setHistory(logs);
    } catch {}
  }, [lead.id]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleAnalyze = async () => {
    if (!lead.conversation_id) return;
    setIsAnalyzing(true);
    try {
      await analyzeStageSuggestion({
        leadId: lead.id,
        conversationId: lead.conversation_id,
        messages: [],
      });
      await onRefresh();
      await loadHistory();
    } catch (err) {
      console.error("[drawer] analyze:", err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApprove = async () => {
    if (!suggestion) return;
    setActionLoading(true);
    try {
      await approveSuggestion(suggestion.id);
      await onRefresh();
      await loadHistory();
    } catch (err) {
      console.error("[drawer] approve:", err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!suggestion || !rejectReason.trim()) return;
    setActionLoading(true);
    try {
      await rejectSuggestion(suggestion.id, rejectReason);
      setShowRejectModal(false);
      setRejectReason("");
      await onRefresh();
      await loadHistory();
    } catch (err) {
      console.error("[drawer] reject:", err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCorrect = async () => {
    if (!suggestion || !correctStageId || !correctReason.trim()) return;
    setActionLoading(true);
    try {
      await correctSuggestion(suggestion.id, correctStageId, correctReason);
      setShowCorrectModal(false);
      setCorrectStageId("");
      setCorrectReason("");
      await onRefresh();
      await loadHistory();
    } catch (err) {
      console.error("[drawer] correct:", err);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-[420px] max-w-full bg-gray-900 border-l border-gray-800 z-50 flex flex-col shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-white truncate">
            {lead.contact_name || "Lead"}
          </h3>
          <div className="flex items-center gap-2 mt-0.5">
            <div
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: currentStage?.color }}
            />
            <span className="text-xs text-gray-400">
              {currentStage?.name ?? "—"}
            </span>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-white p-1"
          aria-label="Fechar"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* IA Suggestion */}
        {suggestion && suggestedStage && (
          <AISuggestionCard
            suggestion={suggestion}
            currentStageName={currentStage?.name ?? ""}
            suggestedStageName={suggestedStage.name}
            suggestedStageColor={suggestedStage.color}
            onApprove={handleApprove}
            onReject={() => setShowRejectModal(true)}
            onCorrect={() => setShowCorrectModal(true)}
            loading={actionLoading}
          />
        )}

        {!suggestion && lead.conversation_id && (
          <button
            onClick={handleAnalyze}
            disabled={isAnalyzing}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {isAnalyzing ? (
              <>
                <span className="animate-spin h-4 w-4 border-2 border-white/30 border-t-white rounded-full" />
                Analisando...
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                Pedir sugestão da IA
              </>
            )}
          </button>
        )}

        {/* Info */}
        <div className="bg-gray-800/50 rounded-lg p-3 space-y-2">
          <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
            Detalhes
          </h4>
          {lead.contact_jid && (
            <div className="text-xs text-gray-300">
              <span className="text-gray-500">JID:</span> {lead.contact_jid}
            </div>
          )}
          {lead.value_cents > 0 && (
            <div className="text-xs text-gray-300">
              <span className="text-gray-500">Valor:</span> R${" "}
              {(lead.value_cents / 100).toFixed(2)}
            </div>
          )}
          <div className="text-xs text-gray-300">
            <span className="text-gray-500">Criado:</span>{" "}
            {new Date(lead.created_at).toLocaleDateString("pt-BR")}
          </div>
        </div>

        {/* Timeline */}
        <div>
          <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
            Histórico
          </h4>
          <LeadTimeline logs={history} stages={stages} />
        </div>
      </div>

      {/* Reject Modal */}
      {showRejectModal && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10 p-4">
          <div className="bg-gray-800 rounded-xl p-4 w-full max-w-sm space-y-3">
            <h4 className="text-sm font-semibold text-white">
              Rejeitar sugestão
            </h4>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Motivo da rejeição..."
              className="w-full bg-gray-700 text-white text-sm rounded-lg p-2.5 resize-none h-20 placeholder-gray-500 focus:ring-1 focus:ring-blue-500 outline-none"
            />
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setShowRejectModal(false)}
                className="px-3 py-1.5 text-sm text-gray-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                onClick={handleReject}
                disabled={!rejectReason.trim() || actionLoading}
                className="px-3 py-1.5 text-sm bg-red-600 hover:bg-red-500 text-white rounded-lg disabled:opacity-50"
              >
                Rejeitar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Correct Modal */}
      {showCorrectModal && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10 p-4">
          <div className="bg-gray-800 rounded-xl p-4 w-full max-w-sm space-y-3">
            <h4 className="text-sm font-semibold text-white">
              Corrigir estágio
            </h4>
            <select
              value={correctStageId}
              onChange={(e) => setCorrectStageId(e.target.value)}
              className="w-full bg-gray-700 text-white text-sm rounded-lg p-2.5 outline-none focus:ring-1 focus:ring-blue-500"
              aria-label="Estágio correto"
            >
              <option value="">Selecione o estágio correto</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <textarea
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Motivo da correção..."
              className="w-full bg-gray-700 text-white text-sm rounded-lg p-2.5 resize-none h-20 placeholder-gray-500 focus:ring-1 focus:ring-blue-500 outline-none"
            />
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setShowCorrectModal(false)}
                className="px-3 py-1.5 text-sm text-gray-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                onClick={handleCorrect}
                disabled={!correctStageId || !correctReason.trim() || actionLoading}
                className="px-3 py-1.5 text-sm bg-yellow-600 hover:bg-yellow-500 text-white rounded-lg disabled:opacity-50"
              >
                Corrigir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
