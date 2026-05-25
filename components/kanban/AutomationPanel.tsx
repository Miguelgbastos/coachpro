import React, { useState, useEffect, useCallback } from "react";
import type {
  PipelineStage,
  AITransitionMetrics,
  AutomationPolicy,
} from "@/src/services/kanban-api";
import {
  getPipeline,
  getTransitionMetrics,
  getAutomationPolicies,
  updateAutomationPolicy,
  ensurePipeline,
} from "@/src/services/kanban-api";

const MODE_LABELS: Record<string, string> = {
  manual_only: "Apenas manual",
  suggestion_only: "Sugestão",
  auto_when_eligible: "Auto quando elegível",
  fully_auto: "Totalmente automático",
};

interface TransitionRow {
  fromStage: PipelineStage;
  toStage: PipelineStage;
  metrics: AITransitionMetrics | null;
  policy: AutomationPolicy | null;
}

export const AutomationPanel: React.FC = () => {
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [rows, setRows] = useState<TransitionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      let { pipeline, stages: s } = await getPipeline();
      if (!pipeline) {
        const fresh = await ensurePipeline();
        s = fresh.stages;
      }
      setStages(s);

      const [metrics, policies] = await Promise.all([
        getTransitionMetrics(),
        getAutomationPolicies(),
      ]);

      const transitions: TransitionRow[] = [];
      for (let i = 0; i < s.length; i++) {
        for (let j = i + 1; j < s.length; j++) {
          const from = s[i];
          const to = s[j];
          const m =
            metrics.find(
              (m) => m.from_stage_id === from.id && m.to_stage_id === to.id,
            ) ?? null;
          const p =
            policies.find(
              (p) => p.from_stage_id === from.id && p.to_stage_id === to.id,
            ) ?? null;

          if (m || p || j === i + 1) {
            transitions.push({ fromStage: from, toStage: to, metrics: m, policy: p });
          }
        }
      }

      const terminalStages = s.filter((st) => st.is_terminal);
      for (const from of s) {
        if (from.is_terminal) continue;
        for (const to of terminalStages) {
          const already = transitions.some(
            (t) => t.fromStage.id === from.id && t.toStage.id === to.id,
          );
          if (already) continue;
          const m =
            metrics.find(
              (m) => m.from_stage_id === from.id && m.to_stage_id === to.id,
            ) ?? null;
          const p =
            policies.find(
              (p) => p.from_stage_id === from.id && p.to_stage_id === to.id,
            ) ?? null;
          transitions.push({ fromStage: from, toStage: to, metrics: m, policy: p });
        }
      }

      setRows(transitions);
    } catch (err) {
      console.error("[automation] load:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleModeChange = async (
    fromId: string,
    toId: string,
    mode: string,
  ) => {
    const key = `${fromId}-${toId}`;
    setSavingId(key);
    try {
      await updateAutomationPolicy({ fromStageId: fromId, toStageId: toId, mode });
      await loadData();
    } catch (err) {
      console.error("[automation] save:", err);
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32 text-slate-400">
        <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-emerald-500 mr-2" />
        Carregando...
      </div>
    );
  }

  return (
    <div className="overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800/80">
        <h3 className="text-sm font-bold text-slate-100">
          Transições do Pipeline
        </h3>
        <p className="text-[10px] text-slate-500 mt-0.5">
          Métricas de performance da IA por transição.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-slate-500 border-b border-slate-800/60">
              <th className="text-left px-3 py-2 font-semibold">De → Para</th>
              <th className="text-center px-2 py-2 font-semibold">Modo</th>
              <th className="text-center px-2 py-2 font-semibold">Conf.</th>
              <th className="text-center px-2 py-2 font-semibold">Aprov.</th>
              <th className="text-center px-2 py-2 font-semibold">Revert.</th>
              <th className="text-center px-2 py-2 font-semibold">Total</th>
              <th className="text-center px-2 py-2 font-semibold">Elegível</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = `${row.fromStage.id}-${row.toStage.id}`;
              const m = row.metrics;
              const totalReviewed = m
                ? m.total_approved + m.total_rejected + m.total_corrected
                : 0;

              return (
                <tr
                  key={key}
                  className="border-b border-slate-800/40 hover:bg-slate-800/30"
                >
                  <td className="px-3 py-2 text-slate-300">
                    <span style={{ color: row.fromStage.color }} className="font-medium">
                      {row.fromStage.name}
                    </span>
                    <span className="text-slate-300 mx-1">→</span>
                    <span style={{ color: row.toStage.color }} className="font-medium">
                      {row.toStage.name}
                    </span>
                  </td>
                  <td className="text-center px-2 py-2">
                    <select
                      value={row.policy?.mode ?? "suggestion_only"}
                      onChange={(e) =>
                        handleModeChange(
                          row.fromStage.id,
                          row.toStage.id,
                          e.target.value,
                        )
                      }
                      disabled={savingId === key}
                      className="bg-[#0a0d12] text-slate-200 text-[10px] rounded px-1.5 py-1 outline-none border border-slate-700/80 focus:border-emerald-500/50"
                      aria-label={`Modo de automação ${row.fromStage.name} para ${row.toStage.name}`}
                    >
                      {Object.entries(MODE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="text-center px-2 py-2 text-slate-400">
                    {m ? `${Math.round(Number(m.average_confidence) * 100)}%` : "—"}
                  </td>
                  <td className="text-center px-2 py-2 text-slate-400">
                    {m ? `${Math.round(Number(m.approval_rate) * 100)}%` : "—"}
                  </td>
                  <td className="text-center px-2 py-2 text-slate-400">
                    {m ? `${Math.round(Number(m.reversal_rate) * 100)}%` : "—"}
                  </td>
                  <td className="text-center px-2 py-2 text-slate-400">
                    {totalReviewed || "—"}
                  </td>
                  <td className="text-center px-2 py-2">
                    {m?.automation_eligible ? (
                      <span className="text-emerald-500 font-bold">✓</span>
                    ) : (
                      <span className="text-slate-300">✗</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {rows.length === 0 && (
        <p className="text-center text-slate-400 text-xs py-6">
          Nenhuma transição registrada ainda.
        </p>
      )}
    </div>
  );
};
