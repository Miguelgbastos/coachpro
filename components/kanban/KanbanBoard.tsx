import React, { useState, useEffect, useCallback } from "react";
import type {
  PipelineStage,
  Lead,
  AIStageSuggestion,
} from "@/src/services/kanban-api";
import {
  ensurePipeline,
  getLeads,
  moveLead,
  getPendingSuggestion,
  syncConversationsToLeads,
} from "@/src/services/kanban-api";
import { KanbanColumn } from "./KanbanColumn";
import { LeadDrawer } from "./LeadDrawer";

interface KanbanBoardProps {
  userId: string;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ userId }) => {
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [pendingSuggestions, setPendingSuggestions] = useState<
    Record<string, AIStageSuggestion>
  >({});

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const { pipelineId: pid, stages: s } = await ensurePipeline();
      setPipelineId(pid);
      setStages(s);

      await syncConversationsToLeads().catch(() => {});

      const l = await getLeads(pid);
      setLeads(l);

      const suggestions: Record<string, AIStageSuggestion> = {};
      await Promise.all(
        l.map(async (lead) => {
          try {
            const s = await getPendingSuggestion(lead.id);
            if (s) suggestions[lead.id] = s;
          } catch {}
        }),
      );
      setPendingSuggestions(suggestions);
    } catch (err) {
      console.error("[kanban] loadData:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleMoveLead = useCallback(
    async (leadId: string, toStageId: string) => {
      try {
        await moveLead(leadId, toStageId);
        await loadData();
      } catch (err) {
        console.error("[kanban] move:", err);
      }
    },
    [loadData],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent, stageId: string) => {
      e.preventDefault();
      const leadId = e.dataTransfer.getData("leadId");
      if (leadId) handleMoveLead(leadId, stageId);
    },
    [handleMoveLead],
  );

  const selectedLead = leads.find((l) => l.id === selectedLeadId) ?? null;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mr-3" />
        Carregando pipeline...
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-950">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
        <h2 className="text-lg font-semibold text-white">
          Pipeline de Vendas
        </h2>
        <span className="text-sm text-gray-400">{leads.length} leads</span>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden">
        <div className="flex h-full gap-3 p-4 min-w-max">
          {stages.map((stage) => {
            const stageLeads = leads.filter((l) => l.stage_id === stage.id);
            return (
              <KanbanColumn
                key={stage.id}
                stage={stage}
                leads={stageLeads}
                pendingSuggestions={pendingSuggestions}
                onSelectLead={setSelectedLeadId}
                onDrop={handleDrop}
              />
            );
          })}
        </div>
      </div>

      {selectedLead && (
        <LeadDrawer
          lead={selectedLead}
          stages={stages}
          suggestion={pendingSuggestions[selectedLead.id] ?? null}
          onClose={() => setSelectedLeadId(null)}
          onRefresh={loadData}
        />
      )}
    </div>
  );
};
