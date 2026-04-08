import React from "react";
import type { Lead, AIStageSuggestion } from "@/src/services/kanban-api";

interface KanbanCardProps {
  lead: Lead;
  suggestion: AIStageSuggestion | null;
  onClick: () => void;
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  lead,
  suggestion,
  onClick,
}) => {
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData("leadId", lead.id);
    e.dataTransfer.effectAllowed = "move";
  };

  const confidenceColor =
    suggestion && suggestion.confidence >= 0.85
      ? "text-green-400"
      : suggestion && suggestion.confidence >= 0.6
        ? "text-yellow-400"
        : "text-red-400";

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onClick={onClick}
      onKeyDown={(e) => e.key === "Enter" && onClick()}
      tabIndex={0}
      role="button"
      aria-label={`Lead ${lead.contact_name}`}
      className="bg-gray-800 rounded-lg p-3 cursor-pointer hover:bg-gray-750 hover:ring-1 hover:ring-blue-500/30 transition-all group"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-white truncate">
          {lead.contact_name || "Sem nome"}
        </span>
        {lead.value_cents > 0 && (
          <span className="text-xs text-green-400 font-medium shrink-0">
            R$ {(lead.value_cents / 100).toFixed(0)}
          </span>
        )}
      </div>

      {lead.notes && (
        <p className="text-xs text-gray-400 mt-1 line-clamp-2">{lead.notes}</p>
      )}

      {suggestion && (
        <div className="mt-2 pt-2 border-t border-gray-700">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-400 bg-blue-400/10 px-1.5 py-0.5 rounded">
              IA
            </span>
            <span className={`text-xs font-medium ${confidenceColor}`}>
              {Math.round(suggestion.confidence * 100)}%
            </span>
            {suggestion.closing_score != null && (
              <span className="text-[10px] text-gray-500 ml-auto">
                Score: {suggestion.closing_score}
              </span>
            )}
          </div>
          {suggestion.next_best_action && (
            <p className="text-[11px] text-gray-400 mt-1 line-clamp-1">
              → {suggestion.next_best_action}
            </p>
          )}
        </div>
      )}

      <div className="text-[10px] text-gray-600 mt-2">
        {new Date(lead.updated_at).toLocaleDateString("pt-BR")}
      </div>
    </div>
  );
};
