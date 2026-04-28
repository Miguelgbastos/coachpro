import type { AnalysisEntry, ChatSession, HeatmapAnalysis } from "@/types";

const DEFAULT_COACHPRO_ANALYSIS_WEBHOOK_URL =
  "https://n8n.srv937396.hstgr.cloud/webhook/coachpro-analysis-in";

const WEBHOOK_TIMEOUT_MS = 10000;

const parseKommoLeadId = (session: ChatSession): number | null => {
  if (!session.id.startsWith("kommo-")) return null;
  const raw = session.id.slice("kommo-".length).trim();
  const match = raw.match(/\d+/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
};

type PublishAnalysisInput = {
  userId?: string;
  userEmail?: string;
  session: ChatSession;
  analysis?: AnalysisEntry;
  heatmap?: HeatmapAnalysis;
};

export const publishAnalysisToCoachProWebhook = async ({
  userId,
  userEmail,
  session,
  analysis,
  heatmap,
}: PublishAnalysisInput): Promise<void> => {
  const url =
    (
      import.meta.env.VITE_COACHPRO_ANALYSIS_WEBHOOK_URL as
        | string
        | undefined
    )?.trim() || DEFAULT_COACHPRO_ANALYSIS_WEBHOOK_URL;
  if (!url) return;

  const leadId = parseKommoLeadId(session);
  if (!leadId) {
    // O endpoint no n8n cria nota no Kommo e depende de lead_id válido.
    return;
  }
  const payload = {
    source: "coachpro-app",
    generated_at: new Date().toISOString(),
    environment: import.meta.env.MODE || "unknown",
    workspace_id: userId || null,
    user_email: userEmail || null,
    lead_id: leadId,
    session: {
      id: session.id,
      channel: "kommo",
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
  const timeout = window.setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok && import.meta.env.DEV) {
      console.warn(
        "[coachpro-webhook] Falha ao publicar análise:",
        response.status,
      );
    }
  } finally {
    window.clearTimeout(timeout);
  }
};
