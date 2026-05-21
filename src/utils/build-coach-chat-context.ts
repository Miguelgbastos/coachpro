import type { AnalysisEntry, HeatmapHistoryEntry, Message } from "@/types";
import { isKommoNoteMessageId, normalizeKommoNoteText } from "@/src/utils/kommo-note-display";

export type CoachChatProvider = "kommo" | "whatsapp" | "other";

const formatConversationTranscript = (messages: Message[]): string => {
  return messages
    .map((message) => {
      const speaker = message.sender === "client" ? "Cliente" : "Atendente";
      return `[${message.timestamp}] ${speaker}: ${message.text}`;
    })
    .join("\n");
};

export type CoachChatContextInput = {
  provider: CoachChatProvider;
  contactName: string;
  leadId?: number | null;
  messages: Message[];
  analysisHistory: AnalysisEntry[];
  heatmapHistory?: HeatmapHistoryEntry[];
};

export const hasCoachChatDataSources = (input: CoachChatContextInput): boolean => {
  const hasAnalyses = (input.analysisHistory?.length ?? 0) > 0;
  const hasHeatmaps = (input.heatmapHistory?.length ?? 0) > 0;
  const hasMessages = input.messages.some((m) => String(m.text || "").trim().length > 0);

  if (input.provider === "kommo") {
    return hasMessages || hasAnalyses || hasHeatmaps;
  }

  if (input.provider === "whatsapp") {
    return hasMessages || hasAnalyses || hasHeatmaps;
  }

  return hasMessages || hasAnalyses || hasHeatmaps;
};

export const formatAnalysisHistoryForCoach = (entries: AnalysisEntry[]): string => {
  if (!entries?.length) return "";

  return entries
    .map((entry, index) => {
      const result = entry.result;
      const lines = [
        `--- Análise clássica ${index + 1} (${entry.timestamp}) ---`,
        `Nota geral: ${result.score}%`,
      ];

      if (result.strengths?.length) {
        lines.push(`Pontos fortes: ${result.strengths.join("; ")}`);
      }
      if (result.improvements?.length) {
        lines.push(`Melhorias: ${result.improvements.join("; ")}`);
      }
      if (result.coachingTips?.trim()) {
        lines.push(`Orientação do coach: ${result.coachingTips.trim()}`);
      }

      return lines.join("\n");
    })
    .join("\n\n");
};

export const formatHeatmapHistoryForCoach = (entries: HeatmapHistoryEntry[]): string => {
  if (!entries?.length) return "";

  return entries
    .map((entry, index) => {
      const heatmap = entry.analysis;
      const pillars = heatmap.analise;
      const lines = [
        `--- Heatmap ${index + 1} (${entry.timestamp}) ---`,
        `Nota final: ${heatmap.nota_final}`,
        `Status: ${heatmap.performance_status}`,
      ];

      if (heatmap.nota_diagnostico != null) {
        lines.push(`Diagnóstico (SPICED): ${heatmap.nota_diagnostico}`);
      }
      if (heatmap.nota_qualificacao != null) {
        lines.push(`Qualificação (MEDDIC): ${heatmap.nota_qualificacao}`);
      }
      if (heatmap.nota_autoridade != null) {
        lines.push(`Autoridade (Challenger): ${heatmap.nota_autoridade}`);
      }
      if (heatmap.probabilidade_fechamento != null) {
        lines.push(`Probabilidade de fechamento: ${heatmap.probabilidade_fechamento}%`);
      }

      lines.push(
        `Estrutura: ${pillars.estrutura.nota} — ${pillars.estrutura.justificativa}`,
        `SPICED: ${pillars.spiced.nota} — ${pillars.spiced.justificativa}`,
        `Solução: ${pillars.solucao.nota} — ${pillars.solucao.justificativa}`,
        `Objeções: ${pillars.objeções.nota} — ${pillars.objeções.justificativa}`,
        `Rapport: ${pillars.rapport.nota} — ${pillars.rapport.justificativa}`,
      );

      if (heatmap.objeções_identificadas?.length) {
        lines.push(
          `Objeções identificadas: ${heatmap.objeções_identificadas
            .map((objection) => objection.texto)
            .join("; ")}`,
        );
      }

      return lines.join("\n");
    })
    .join("\n\n");
};

export const formatKommoNotesForCoach = (messages: Message[]): string => {
  const notes = messages.filter(
    (message) => isKommoNoteMessageId(message.id) || String(message.text || "").trim().length > 0,
  );
  if (!notes.length) return "";

  return notes
    .map((message, index) => {
      const text = normalizeKommoNoteText(message.text);
      return `[Nota CRM ${index + 1} — ${message.timestamp}]\n${text}`;
    })
    .join("\n\n");
};

export const buildCoachChatContextPayload = (input: CoachChatContextInput): string => {
  const sections: string[] = [
    `ORIGEM: ${
      input.provider === "kommo"
        ? "Kommo CRM"
        : input.provider === "whatsapp"
          ? "WhatsApp"
          : "Outro"
    }`,
    `CONTATO/LEAD: ${input.contactName}${
      input.leadId ? ` (ID Kommo ${input.leadId})` : ""
    }`,
  ];

  if (input.provider === "kommo") {
    sections.push(
      "POLÍTICA DE DADOS: mensagens de chat não são persistidas (LGPD). Baseie-se nas notas do CRM e nas análises do Coach Pro abaixo.",
    );

    const notes = formatKommoNotesForCoach(input.messages);
    if (notes) {
      sections.push(`NOTAS DO CRM (API Kommo):\n${notes}`);
    }

    const classicAnalyses = formatAnalysisHistoryForCoach(input.analysisHistory);
    if (classicAnalyses) {
      sections.push(`ANÁLISES CLÁSSICAS DO COACH PRO:\n${classicAnalyses}`);
    }

    const heatmaps = formatHeatmapHistoryForCoach(input.heatmapHistory || []);
    if (heatmaps) {
      sections.push(`ANÁLISES HEATMAP DO COACH PRO:\n${heatmaps}`);
    }

    return sections.join("\n\n");
  }

  if (input.provider === "whatsapp") {
    sections.push(
      "POLÍTICA DE DADOS: o histórico completo pode não ser persistido (LGPD). Use a transcrição visível na tela e as análises do Coach Pro.",
    );

    if (input.messages.length > 0) {
      sections.push(
        `TRANSCRIÇÃO DA CONVERSA (mensagens em tela):\n${formatConversationTranscript(input.messages)}`,
      );
    }

    const classicAnalyses = formatAnalysisHistoryForCoach(input.analysisHistory);
    if (classicAnalyses) {
      sections.push(`ANÁLISES CLÁSSICAS DO COACH PRO:\n${classicAnalyses}`);
    }

    const heatmaps = formatHeatmapHistoryForCoach(input.heatmapHistory || []);
    if (heatmaps) {
      sections.push(`ANÁLISES HEATMAP DO COACH PRO:\n${heatmaps}`);
    }

    return sections.join("\n\n");
  }

  if (input.messages.length > 0) {
    sections.push(`TRANSCRIÇÃO:\n${formatConversationTranscript(input.messages)}`);
  }

  const classicAnalyses = formatAnalysisHistoryForCoach(input.analysisHistory);
  if (classicAnalyses) {
    sections.push(`ANÁLISES CLÁSSICAS:\n${classicAnalyses}`);
  }

  const heatmaps = formatHeatmapHistoryForCoach(input.heatmapHistory || []);
  if (heatmaps) {
    sections.push(`ANÁLISES HEATMAP:\n${heatmaps}`);
  }

  return sections.join("\n\n");
};
