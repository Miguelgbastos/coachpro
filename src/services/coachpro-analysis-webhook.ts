import type { AnalysisEntry, ChatSession, HeatmapAnalysis } from "@/types";
import { supabase } from "../lib/supabase";

const BACKEND_PORT = 3000;
const REQUEST_TIMEOUT_MS = 10000;

const getApiBaseUrl = (): string => {
  const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return `http://localhost:${BACKEND_PORT}`;
};

const parseKommoLeadId = (session: ChatSession): number | null => {
  const fromContact = /^kommo:(\d+)$/i.exec(String(session.contactJid || "").trim());
  if (fromContact) {
    const parsed = Number(fromContact[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const fromCanonical = /^kommo-kommo:(\d+)$/i.exec(String(session.id || "").trim());
  if (fromCanonical) {
    const parsed = Number(fromCanonical[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const candidates = [
    session.id?.startsWith("kommo-") ? session.id.slice("kommo-".length) : "",
    session.id || "",
    session.contactName || "",
    session.lastMessage || "",
  ].map((value) => String(value || "").trim());

  for (const raw of candidates) {
    const match = raw.match(/\d{5,}/);
    if (!match) continue;
    const parsed = Number(match[0]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
};

type PublishAnalysisInput = {
  userId?: string;
  userEmail?: string;
  session: ChatSession;
  analysis?: AnalysisEntry;
  heatmap?: HeatmapAnalysis;
};

const buildKommoNoteText = ({
  userEmail,
  session,
  analysis,
  heatmap,
}: Omit<PublishAnalysisInput, "userId">): string => {
  const lines: string[] = [
    "Coach Pro - Analise automatica",
    `Contato: ${session.contactName || "Nao identificado"}`,
    `Sessao: ${session.id}`,
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
  ];

  if (userEmail?.trim()) {
    lines.push(`Usuario: ${userEmail.trim()}`);
  }

  if (analysis) {
    lines.push(
      "",
      "Resumo da analise classica:",
      `Nota geral: ${analysis.result?.score ?? "-"}`,
      `Pontos fortes: ${(analysis.result?.strengths || []).join("; ") || "-"}`,
      `Melhorias: ${(analysis.result?.improvements || []).join("; ") || "-"}`,
      `Orientacao do coach: ${analysis.result?.coachingTips || "-"}`,
    );
  }

  if (heatmap) {
    lines.push(
      "",
      "Resumo da analise heatmap:",
      `Nota final: ${heatmap.nota_final ?? "-"}`,
      `Status: ${heatmap.performance_status || "-"}`,
      `Estrutura: ${heatmap.analise?.estrutura?.nota ?? "-"}`,
      `SPIN: ${heatmap.analise?.spiced?.nota ?? "-"}`,
      `Solucao: ${heatmap.analise?.solucao?.nota ?? "-"}`,
      `Objecoes: ${heatmap.analise?.objeções?.nota ?? "-"}`,
      `Rapport: ${heatmap.analise?.rapport?.nota ?? "-"}`,
    );
  }

  return lines.join("\n");
};

type PublishSaleCompletedInput = {
  userId?: string;
  userEmail?: string;
  session: ChatSession;
  saleCompletedAt: string;
};

const buildKommoSaleCompletedNoteText = ({
  userEmail,
  session,
  saleCompletedAt,
}: PublishSaleCompletedInput): string => {
  const leadId = parseKommoLeadId(session);
  const lines: string[] = [
    "Coach Pro - Venda concluida",
    `Lead ID: ${leadId ?? "-"}`,
    `Contato: ${session.contactName || "Nao identificado"}`,
    `Marcado em: ${saleCompletedAt}`,
    `Sessao: ${session.id}`,
    "Status: Venda concluida",
  ];

  if (userEmail?.trim()) {
    lines.push(`Usuario: ${userEmail.trim()}`);
  }

  return lines.join("\n");
};

export type PublishKommoNoteResult = {
  ok: boolean;
  errorMessage?: string;
};

export const publishSaleCompletedToKommoNote = async ({
  userId,
  userEmail,
  session,
  saleCompletedAt,
}: PublishSaleCompletedInput): Promise<PublishKommoNoteResult> => {
  const leadId = parseKommoLeadId(session);
  if (!leadId) {
    return { ok: false, errorMessage: "Lead Kommo não identificado nesta conversa." };
  }

  const apiBase = getApiBaseUrl();
  const noteText = buildKommoSaleCompletedNoteText({
    userId,
    userEmail,
    session,
    saleCompletedAt,
  });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      return { ok: false, errorMessage: "Sessão expirada. Faça login novamente." };
    }

    const response = await fetch(
      `${apiBase}/api/kommo/leads/${encodeURIComponent(String(leadId))}/notes`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          source: "coachpro-app-sale",
          generated_at: new Date().toISOString(),
          workspace_id: userId || null,
          user_email: userEmail || null,
          lead_id: leadId,
          note_text: noteText,
          sale_completed_at: saleCompletedAt,
          session: {
            id: session.id,
            contact_name: session.contactName || "",
            contact_jid: session.contactJid || "",
          },
        }),
        signal: controller.signal,
      },
    );

    if (response.ok) {
      return { ok: true };
    }

    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      details?: unknown;
    };
    const detailText =
      typeof body.details === "string"
        ? body.details
        : body.details && typeof body.details === "object" &&
            "message" in body.details &&
            typeof (body.details as { message?: string }).message === "string"
          ? (body.details as { message: string }).message
          : "";

    return {
      ok: false,
      errorMessage:
        body.error ||
        detailText ||
        `Erro HTTP ${response.status} ao criar nota no Kommo.`,
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Tempo esgotado ao contactar o servidor."
        : error instanceof Error
          ? error.message
          : "Falha de rede ao criar nota no Kommo.";
    return { ok: false, errorMessage: message };
  } finally {
    window.clearTimeout(timeout);
  }
};

export const publishAnalysisToKommoNote = async ({
  userId,
  userEmail,
  session,
  analysis,
  heatmap,
}: PublishAnalysisInput): Promise<void> => {
  const leadId = parseKommoLeadId(session);
  if (!leadId) return;

  const apiBase = getApiBaseUrl();
  const noteText = buildKommoNoteText({ userEmail, session, analysis, heatmap });
  const payload = {
    source: "coachpro-app",
    generated_at: new Date().toISOString(),
    environment: import.meta.env.MODE || "unknown",
    workspace_id: userId || null,
    user_email: userEmail || null,
    lead_id: leadId,
    note_text: noteText,
    session: {
      id: session.id,
      contact_name: session.contactName || "",
      contact_jid: session.contactJid || "",
      last_message: session.lastMessage || "",
      last_message_timestamp: session.lastMessageTimestamp || null,
    },
    analysis: analysis
      ? {
          id: analysis.id,
          timestamp: analysis.timestamp,
          prompt_used: analysis.promptUsed,
          score: analysis.result?.score ?? null,
          strengths: analysis.result?.strengths ?? [],
          improvements: analysis.result?.improvements ?? [],
          coaching_tips: analysis.result?.coachingTips ?? "",
          result: analysis.result ?? null,
        }
      : null,
    heatmap: heatmap || null,
  };

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      if (import.meta.env.DEV) {
        console.warn("[coachpro-kommo] Sessão ausente para publicar nota.");
      }
      return;
    }
    const response = await fetch(
      `${apiBase}/api/kommo/leads/${encodeURIComponent(String(leadId))}/notes`,
      {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      },
    );
    if (!response.ok && import.meta.env.DEV) {
      console.warn(
        "[coachpro-kommo] Falha ao publicar analise no Kommo:",
        response.status,
      );
    }
  } finally {
    window.clearTimeout(timeout);
  }
};
