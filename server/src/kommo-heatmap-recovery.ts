import { listKommoLeadNotes } from "./kommo-api.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { persistHeatmapForUser } from "./conversation-metrics-service.js";

export type RecoveredHeatmapRow = {
  id: string;
  conversation_id: string;
  payload: Record<string, unknown>;
  created_at: string | null;
  lead_id: number;
  session_id: string;
};

const emptyPilar = (nota: number, justificativa = "") => ({
  nota: Number.isFinite(nota) ? nota : 0,
  justificativa,
});

const pickNumber = (text: string, patterns: RegExp[]): number | null => {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value)) return value;
  }
  return null;
};

/** Extrai heatmap a partir de notas Coach Pro no Kommo (formatos app e webhook). */
export const parseHeatmapFromCoachProNote = (
  text: string,
): Record<string, unknown> | null => {
  const raw = String(text || "").trim();
  if (!raw || !/coach pro/i.test(raw)) return null;

  const heatmapBlock = /Resumo da analise heatmap:([\s\S]*?)(?:\n\n|$)/i.exec(
    raw,
  );
  const block = heatmapBlock?.[1] || raw;

  const hasHeatmapSection =
    /Resumo da analise heatmap:/i.test(raw) ||
    /PILARES \(Heatmap\)/i.test(raw) ||
    (/Nota final:/i.test(raw) && /Estrutura/i.test(raw));

  if (!hasHeatmapSection) return null;

  const notaFinal = pickNumber(block, [
    /Nota final:\s*([\d.]+)/i,
    /Nota final\s*:\s*([\d.]+)/i,
  ]);
  if (notaFinal == null) return null;

  const estrutura =
    pickNumber(block, [
      /Estrutura:\s*([\d.]+)/i,
      /Estrutura\s*\(([\d.]+)\)/i,
    ]) ?? 0;
  const spiced =
    pickNumber(block, [
      /SPIN:\s*([\d.]+)/i,
      /SPICED\s*\(([\d.]+)\)/i,
      /SPICED:\s*([\d.]+)/i,
    ]) ?? 0;
  const solucao =
    pickNumber(block, [
      /Solucao:\s*([\d.]+)/i,
      /Solução:\s*([\d.]+)/i,
      /Solu[cç][aã]o\s*\(([\d.]+)\)/i,
    ]) ?? 0;
  const objeções =
    pickNumber(block, [
      /Objecoes:\s*([\d.]+)/i,
      /Objeções:\s*([\d.]+)/i,
      /Obje[cç][oõ]es\s*\(([\d.]+)\)/i,
    ]) ?? 0;
  const rapport =
    pickNumber(block, [/Rapport:\s*([\d.]+)/i, /Rapport\s*\(([\d.]+)\)/i]) ??
    0;

  const statusMatch = /Status:\s*(Em desenvolvimento|Destaque|Alerta)/i.exec(
    block,
  );
  const performance_status =
    (statusMatch?.[1] as "Em desenvolvimento" | "Destaque" | "Alerta") ||
    (notaFinal >= 7
      ? "Destaque"
      : notaFinal < 4
        ? "Alerta"
        : "Em desenvolvimento");

  const probMatch = /Probabilidade de fechamento:\s*([\d.]+)%?/i.exec(block);

  return {
    analise: {
      estrutura: emptyPilar(estrutura),
      spiced: emptyPilar(spiced),
      solucao: emptyPilar(solucao),
      objeções: emptyPilar(objeções),
      rapport: emptyPilar(rapport),
    },
    nota_final: notaFinal,
    performance_status,
    ...(probMatch
      ? { probabilidade_fechamento: Number(probMatch[1]) }
      : {}),
    _recovered_from: "kommo_note",
  };
};

export const extractKommoLeadIdFromSessionId = (
  sessionId: string,
): number | null => {
  const trimmed = String(sessionId || "").trim();
  const canonical = /^kommo-kommo:(\d+)$/.exec(trimmed);
  if (canonical) {
    const n = Number(canonical[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const legacy = /^kommo-(\d+)$/.exec(trimmed);
  if (legacy) {
    const n = Number(legacy[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
};

const sessionIdFromLead = (leadId: number): string =>
  `kommo-kommo:${leadId}`;

const loadRecoveredNoteIds = async (userId: string): Promise<Set<string>> => {
  const ids = new Set<string>();
  if (!supabaseAdmin) return ids;
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("conversation_heatmaps")
    .select("payload")
    .eq("user_id", userId)
    .limit(2000);
  for (const row of data || []) {
    const noteId = (row.payload as Record<string, unknown>)?._recovery_note_id;
    if (typeof noteId === "string" && noteId) ids.add(noteId);
  }
  return ids;
};

const loadKommoLeadIdsFromUsage = async (userId: string): Promise<number[]> => {
  if (!supabaseAdmin) return [];
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("usage_events")
    .select("metadata")
    .eq("user_id", userId)
    .eq("source", "app_heatmap");
  const leads = new Set<number>();
  for (const row of data || []) {
    const sessionId = String(
      (row.metadata as Record<string, unknown>)?.session_id || "",
    );
    const leadId = extractKommoLeadIdFromSessionId(sessionId);
    if (leadId) leads.add(leadId);
  }
  return [...leads];
};

/**
 * Recupera heatmaps históricos a partir de notas Coach Pro no Kommo e persiste na BD.
 */
export const recoverHeatmapsFromKommoNotes = async (
  userId: string,
): Promise<RecoveredHeatmapRow[]> => {
  if (!supabaseAdmin) return [];

  const leadIds = await loadKommoLeadIdsFromUsage(userId);
  if (leadIds.length === 0) return [];

  const alreadyRecovered = await loadRecoveredNoteIds(userId);
  const recovered: RecoveredHeatmapRow[] = [];

  for (const leadId of leadIds) {
    let notesResult;
    try {
      notesResult = await listKommoLeadNotes({ leadId, limit: 150 });
    } catch (err) {
      console.warn(
        `[kommo-heatmap-recovery] lead ${leadId}:`,
        err instanceof Error ? err.message : err,
      );
      continue;
    }

    if (!notesResult.ok || !Array.isArray(notesResult.notes)) continue;

    for (const note of notesResult.notes) {
      const noteId = String(note.id || "").trim();
      if (!noteId || alreadyRecovered.has(noteId)) continue;

      const payload = parseHeatmapFromCoachProNote(note.text || "");
      if (!payload) continue;

      const sessionId = sessionIdFromLead(leadId);
      const persist = await persistHeatmapForUser({
        userId,
        sessionId,
        heatmap: {
          ...payload,
          _recovery_note_id: noteId,
        },
        session: {
          contactName: `Lead ${leadId}`,
          lastMessage: "",
          lastMessageTimestamp: note.createdAt
            ? new Date(note.createdAt).getTime()
            : Date.now(),
        },
      });

      if (!persist.ok || !persist.conversationId) continue;

      alreadyRecovered.add(noteId);
      recovered.push({
        id: `recovered-${noteId}`,
        conversation_id: persist.conversationId,
        payload: {
          ...payload,
          _recovery_note_id: noteId,
        },
        created_at: note.createdAt,
        lead_id: leadId,
        session_id: sessionId,
      });
    }
  }

  if (recovered.length > 0) {
    console.info(
      `[kommo-heatmap-recovery] user ${userId}: ${recovered.length} heatmap(s) recuperado(s)`,
    );
  }

  return recovered;
};

/** Extrai heatmap compacto para metadata de usage_events. */
export const buildHeatmapUsageSummary = (
  heatmap: Record<string, unknown>,
): Record<string, unknown> => {
  const analise = (heatmap.analise || {}) as Record<
    string,
    { nota?: number } | undefined
  >;
  const pick = (key: string) => Number(analise[key]?.nota ?? 0) || 0;
  return {
    nota_final: Number(heatmap.nota_final ?? 0) || 0,
    performance_status: heatmap.performance_status || "Em desenvolvimento",
    analise: {
      estrutura: { nota: pick("estrutura") },
      spiced: { nota: pick("spiced") },
      solucao: { nota: pick("solucao") },
      objeções: { nota: pick("objeções") ?? pick("objecoes") },
      rapport: { nota: pick("rapport") },
    },
  };
};

/** Converte heatmap_summary de usage_events em payload parcial. */
export const heatmapFromUsageSummary = (
  summary: Record<string, unknown>,
): Record<string, unknown> | null => {
  const notaFinal = Number(summary.nota_final);
  if (!Number.isFinite(notaFinal)) return null;
  const analiseRaw = (summary.analise || {}) as Record<
    string,
    { nota?: number } | undefined
  >;
  const pick = (key: string) =>
    emptyPilar(Number(analiseRaw[key]?.nota ?? 0) || 0);
  return {
    analise: {
      estrutura: pick("estrutura"),
      spiced: pick("spiced"),
      solucao: pick("solucao"),
      objeções: pick("objeções"),
      rapport: pick("rapport"),
    },
    nota_final: notaFinal,
    performance_status:
      (summary.performance_status as string) || "Em desenvolvimento",
    _recovered_from: "usage_metadata",
  };
};
