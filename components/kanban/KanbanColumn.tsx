import React from "react";
import type { PipelineStage, Lead, AIStageSuggestion } from "@/src/services/kanban-api";
import { KanbanCard } from "./KanbanCard";

interface KanbanColumnProps {
  stage: PipelineStage;
  leads: Lead[];
  pendingSuggestions: Record<string, AIStageSuggestion>;
  onSelectLead: (id: string) => void;
  onDrop: (e: React.DragEvent, stageId: string) => void;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  stage,
  leads,
  pendingSuggestions,
  onSelectLead,
  onDrop,
}) => {
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  return (
    <div
      className="flex flex-col w-72 min-w-[18rem] bg-gray-900/50 rounded-xl border border-gray-800"
      onDragOver={handleDragOver}
      onDrop={(e) => onDrop(e, stage.id)}
    >
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-gray-800">
        <div
          className="w-3 h-3 rounded-full shrink-0"
          style={{ backgroundColor: stage.color }}
        />
        <span className="text-sm font-medium text-white truncate">
          {stage.name}
        </span>
        <span className="ml-auto text-xs text-gray-500 bg-gray-800 px-1.5 py-0.5 rounded-full">
          {leads.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2 min-h-[120px]">
        {leads.map((lead) => (
          <KanbanCard
            key={lead.id}
            lead={lead}
            suggestion={pendingSuggestions[lead.id] ?? null}
            onClick={() => onSelectLead(lead.id)}
          />
        ))}

        {leads.length === 0 && (
          <div className="text-center text-xs text-gray-600 py-8">
            Nenhum lead
          </div>
        )}
      </div>
    </div>
  );
};
