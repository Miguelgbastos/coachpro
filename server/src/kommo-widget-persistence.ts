import { supabaseAdmin } from "./supabase-admin.js";
import type { KommoWidgetOutput } from "./kommo-widget-analysis-service.js";

const mapOutputToAppPayload = (
  output: KommoWidgetOutput,
  idempotencyKey: string,
  options?: {
    timestamp?: string;
    promptUsed?: string;
  },
): Record<string, unknown> => {
  const timestamp = options?.timestamp || new Date().toLocaleString("pt-BR");
  const coachingTips = [
    output.proxima_acao,
    output.dor_real ? `Dor: ${output.dor_real}` : "",
    output.erros_conversao ? `Conversão: ${output.erros_conversao}` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    id: idempotencyKey,
    timestamp,
    promptUsed: options?.promptUsed || "Análise Kommo Widget",
    result: {
      score: 0,
      strengths: output.perfil_disc
        ? [`Perfil DISC: ${output.perfil_disc}`]
        : [],
      improvements: output.erros_conversao ? [output.erros_conversao] : [],
      coachingTips: coachingTips || "",
    },
    kommo_analysis: output,
  };
};

export const buildKommoAnalysisPayload = (
  output: KommoWidgetOutput,
  idempotencyKey: string,
  options?: {
    timestamp?: string;
    promptUsed?: string;
  },
): Record<string, unknown> =>
  mapOutputToAppPayload(output, idempotencyKey, options);

export const persistKommoWidgetAnalysis = async (params: {
  userId: string;
  leadId: number;
  leadName: string;
  historicoBruto: string;
  output: KommoWidgetOutput;
  idempotencyKey: string;
}): Promise<{
  conversationId: string | null;
  analysisId: string | null;
  analysisSaved: boolean;
  persistenceError?: string;
}> => {
  if (!supabaseAdmin) {
    return {
      conversationId: null,
      analysisId: null,
      analysisSaved: false,
      persistenceError: "Supabase não configurado.",
    };
  }

  const db = supabaseAdmin as any;
  const instanceId = "kommo";
  const contactJid = `kommo:${params.leadId}`;
  const now = Date.now();
  const preview = params.historicoBruto.slice(0, 500);
  const contactName =
    params.leadName.trim() || `Lead ${params.leadId}`;

  const { data: convRows, error: convErr } = await db
    .from("conversations")
    .upsert(
      {
        user_id: params.userId,
        instance_id: instanceId,
        contact_jid: contactJid,
        contact_name: contactName,
        last_message: preview,
        last_message_timestamp: now,
      },
      { onConflict: "user_id,instance_id,contact_jid" },
    )
    .select("id");

  if (convErr) {
    return {
      conversationId: null,
      analysisId: null,
      analysisSaved: false,
      persistenceError: convErr.message || "Falha ao gravar conversa.",
    };
  }

  const conversationId = convRows?.[0]?.id as string | undefined;
  if (!conversationId) {
    return {
      conversationId: null,
      analysisId: null,
      analysisSaved: false,
      persistenceError: "Conversa não retornou id após upsert.",
    };
  }

  const payload = mapOutputToAppPayload(
    params.output,
    params.idempotencyKey,
  );

  const { data: analysisRows, error: analysisErr } = await db
    .from("conversation_analyses")
    .insert({
      conversation_id: conversationId,
      user_id: params.userId,
      payload,
    })
    .select("id");

  if (analysisErr) {
    return {
      conversationId,
      analysisId: null,
      analysisSaved: false,
      persistenceError: analysisErr.message || "Falha ao gravar análise.",
    };
  }

  const analysisId = analysisRows?.[0]?.id ?? null;

  return {
    conversationId,
    analysisId,
    analysisSaved: true,
  };
};
