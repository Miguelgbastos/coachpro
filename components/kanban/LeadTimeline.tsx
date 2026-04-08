import React from "react";
import type { KanbanChangeLog, PipelineStage } from "@/src/services/kanban-api";

interface LeadTimelineProps {
  logs: KanbanChangeLog[];
  stages: PipelineStage[];
}

const sourceLabels: Record<string, string> = {
  human_manual: "Manual",
  ai_suggestion_approved: "IA aprovada",
  ai_auto: "IA automática",
  system_rule: "Regra do sistema",
  integration: "Integração",
};

const sourceColors: Record<string, string> = {
  human_manual: "bg-gray-500",
  ai_suggestion_approved: "bg-green-500",
  ai_auto: "bg-blue-500",
  system_rule: "bg-purple-500",
  integration: "bg-orange-500",
};

export const LeadTimeline: React.FC<LeadTimelineProps> = ({ logs, stages }) => {
  const stageName = (id: string) => stages.find((s) => s.id === id)?.name ?? "—";
  const stageColor = (id: string) => stages.find((s) => s.id === id)?.color ?? "#6B7280";

  if (logs.length === 0) {
    return (
      <p className="text-xs text-gray-600 text-center py-4">
        Nenhuma movimentação registrada
      </p>
    );
  }

  return (
    <div className="relative">
      <div className="absolute left-[7px] top-2 bottom-2 w-px bg-gray-800" />
      <div className="space-y-3">
        {logs.map((log) => (
          <div key={log.id} className="relative pl-6">
            <div
              className={`absolute left-0 top-1.5 w-[14px] h-[14px] rounded-full border-2 border-gray-900 ${sourceColors[log.change_source] ?? "bg-gray-600"}`}
            />
            <div>
              <div className="flex items-center gap-1.5">
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded"
                  style={{
                    color: stageColor(log.to_stage_id),
                    backgroundColor: `${stageColor(log.to_stage_id)}15`,
                  }}
                >
                  {sourceLabels[log.change_source] ?? log.change_source}
                </span>
                <span className="text-[10px] text-gray-600">
                  {new Date(log.created_at).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-0.5 text-xs text-gray-300">
                <span style={{ color: stageColor(log.from_stage_id) }}>
                  {stageName(log.from_stage_id)}
                </span>
                <span className="text-gray-600">→</span>
                <span style={{ color: stageColor(log.to_stage_id) }}>
                  {stageName(log.to_stage_id)}
                </span>
              </div>
              {log.reason && (
                <p className="text-[11px] text-gray-500 mt-0.5">{log.reason}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
