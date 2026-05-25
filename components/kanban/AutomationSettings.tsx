import React, { useState, useEffect, useCallback } from "react";
import type { PipelineStage, AutomationPolicy } from "@/src/services/kanban-api";
import {
  getPipeline,
  getAutomationPolicies,
  updateAutomationPolicy,
  ensurePipeline,
} from "@/src/services/kanban-api";

export const AutomationSettings: React.FC = () => {
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [policies, setPolicies] = useState<AutomationPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFrom, setSelectedFrom] = useState("");
  const [selectedTo, setSelectedTo] = useState("");
  const [editPolicy, setEditPolicy] = useState<Partial<AutomationPolicy> | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      let { stages: s } = await getPipeline();
      if (s.length === 0) {
        const fresh = await ensurePipeline();
        s = fresh.stages;
      }
      setStages(s);
      const p = await getAutomationPolicies();
      setPolicies(p);
    } catch (err) {
      console.error("[settings] load:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectTransition = () => {
    if (!selectedFrom || !selectedTo) return;
    const existing = policies.find(
      (p) => p.from_stage_id === selectedFrom && p.to_stage_id === selectedTo,
    );
    setEditPolicy(
      existing ?? {
        from_stage_id: selectedFrom,
        to_stage_id: selectedTo,
        mode: "suggestion_only",
        min_confidence_threshold: 0.85,
        min_review_count: 30,
        min_approval_rate: 0.8,
        max_reversal_rate: 0.1,
        always_require_human: false,
      },
    );
  };

  const handleSave = async () => {
    if (!editPolicy || !selectedFrom || !selectedTo) return;
    setSaving(true);
    try {
      await updateAutomationPolicy({
        fromStageId: selectedFrom,
        toStageId: selectedTo,
        mode: editPolicy.mode,
        min_confidence_threshold: editPolicy.min_confidence_threshold,
        min_review_count: editPolicy.min_review_count,
        min_approval_rate: editPolicy.min_approval_rate,
        max_reversal_rate: editPolicy.max_reversal_rate,
        always_require_human: editPolicy.always_require_human,
      });
      await loadData();
      setEditPolicy(null);
    } catch (err) {
      console.error("[settings] save:", err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="text-slate-400 text-xs py-4 text-center">Carregando configurações...</div>
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-bold text-slate-100">
        Configurar Política de Transição
      </h3>

      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label className="text-[10px] text-slate-400 font-semibold block mb-1">De</label>
          <select
            value={selectedFrom}
            onChange={(e) => setSelectedFrom(e.target.value)}
            className="w-full bg-[#0a0d12] text-slate-200 text-xs rounded-lg p-2 outline-none border border-slate-700/80 focus:border-emerald-500/50"
            aria-label="Estágio de origem"
          >
            <option value="">Selecionar...</option>
            {stages.filter((s) => !s.is_terminal).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label className="text-[10px] text-slate-400 font-semibold block mb-1">Para</label>
          <select
            value={selectedTo}
            onChange={(e) => setSelectedTo(e.target.value)}
            className="w-full bg-[#0a0d12] text-slate-200 text-xs rounded-lg p-2 outline-none border border-slate-700/80 focus:border-emerald-500/50"
            aria-label="Estágio de destino"
          >
            <option value="">Selecionar...</option>
            {stages.filter((s) => s.id !== selectedFrom).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <button
          onClick={handleSelectTransition}
          disabled={!selectedFrom || !selectedTo}
          className="px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-lg disabled:opacity-50 transition-colors"
        >
          Editar
        </button>
      </div>

      {editPolicy && (
        <div className="bg-[#11161d] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <h4 className="text-xs font-bold text-slate-200">
            {stages.find((s) => s.id === selectedFrom)?.name} →{" "}
            {stages.find((s) => s.id === selectedTo)?.name}
          </h4>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">Modo</label>
              <select
                value={editPolicy.mode ?? "suggestion_only"}
                onChange={(e) =>
                  setEditPolicy({ ...editPolicy, mode: e.target.value as AutomationPolicy["mode"] })
                }
                className="w-full bg-[#0a0d12] text-slate-200 text-xs rounded-lg p-2 outline-none border border-slate-700/80"
                aria-label="Modo de automação"
              >
                <option value="manual_only">Apenas manual</option>
                <option value="suggestion_only">Sugestão</option>
                <option value="auto_when_eligible">Auto quando elegível</option>
                <option value="fully_auto">Totalmente automático</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                Confiança mín. ({Math.round((editPolicy.min_confidence_threshold ?? 0.85) * 100)}%)
              </label>
              <input
                type="range"
                min={0.5}
                max={1}
                step={0.05}
                value={editPolicy.min_confidence_threshold ?? 0.85}
                onChange={(e) =>
                  setEditPolicy({
                    ...editPolicy,
                    min_confidence_threshold: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
                aria-label="Confiança mínima"
              />
            </div>

            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                Mín. revisados
              </label>
              <input
                type="number"
                min={5}
                max={500}
                value={editPolicy.min_review_count ?? 30}
                onChange={(e) =>
                  setEditPolicy({
                    ...editPolicy,
                    min_review_count: parseInt(e.target.value) || 30,
                  })
                }
                className="w-full bg-[#0a0d12] text-slate-200 text-xs rounded-lg p-2 outline-none border border-slate-700/80"
                aria-label="Mínimo de revisões"
              />
            </div>

            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                Aprovação mín. ({Math.round((editPolicy.min_approval_rate ?? 0.8) * 100)}%)
              </label>
              <input
                type="range"
                min={0.5}
                max={1}
                step={0.05}
                value={editPolicy.min_approval_rate ?? 0.8}
                onChange={(e) =>
                  setEditPolicy({
                    ...editPolicy,
                    min_approval_rate: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
                aria-label="Taxa de aprovação mínima"
              />
            </div>

            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                Reversão máx. ({Math.round((editPolicy.max_reversal_rate ?? 0.1) * 100)}%)
              </label>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.05}
                value={editPolicy.max_reversal_rate ?? 0.1}
                onChange={(e) =>
                  setEditPolicy({
                    ...editPolicy,
                    max_reversal_rate: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
                aria-label="Taxa de reversão máxima"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="always_human_settings"
                checked={editPolicy.always_require_human ?? false}
                onChange={(e) =>
                  setEditPolicy({
                    ...editPolicy,
                    always_require_human: e.target.checked,
                  })
                }
                className="rounded border-slate-300 accent-emerald-500"
              />
              <label htmlFor="always_human_settings" className="text-xs text-slate-400">
                Sempre exigir humano
              </label>
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-2">
            <button
              onClick={() => setEditPolicy(null)}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-600 font-medium"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 text-xs bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-lg disabled:opacity-50 transition-colors"
            >
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </div>
      )}

      {policies.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
            Políticas ativas
          </h4>
          {policies.map((p) => {
            const from = stages.find((s) => s.id === p.from_stage_id);
            const to = stages.find((s) => s.id === p.to_stage_id);
            return (
              <div
                key={p.id}
                className="bg-[#11161d] border border-slate-800/60 rounded-lg p-2.5 flex items-center justify-between text-[11px]"
              >
                <span className="text-slate-300 font-medium">
                  {from?.name ?? "?"} → {to?.name ?? "?"}
                </span>
                <span className="text-slate-400">
                  {p.mode.replace(/_/g, " ")} · Conf ≥{" "}
                  {Math.round(p.min_confidence_threshold * 100)}% · Aprov ≥{" "}
                  {Math.round(p.min_approval_rate * 100)}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
