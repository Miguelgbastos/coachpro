import { supabaseAdmin } from "./supabase-admin.js";
import type { KommoWidgetOutput } from "./kommo-widget-analysis-service.js";

const KOMMO_INSTANCE_ID = "kommo";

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
    kommoLeadId?: number;
  },
): Record<string, unknown> => {
  const payload = mapOutputToAppPayload(output, idempotencyKey, options);
  if (options?.kommoLeadId && Number.isFinite(options.kommoLeadId)) {
    payload.kommo_lead_id = options.kommoLeadId;
  }
  return payload;
};

/**
 * Reagrupa análises/heatmaps de conversas antigas do mesmo lead Kommo na conversa canónica atual.
 */
const consolidateKommoLeadConversationRows = async (
  db: any,
  userId: string,
  contactJid: string,
  canonicalConversationId: string,
): Promise<void> => {
  const { data: siblingRows, error: siblingErr } = await db
    .from("conversations")
    .select("id")
    .eq("user_id", userId)
    .eq("instance_id", KOMMO_INSTANCE_ID)
    .eq("contact_jid", contactJid);

  if (siblingErr || !siblingRows?.length) return;

  const staleIds = siblingRows
    .map((row: { id?: string }) => String(row.id ?? "").trim())
    .filter((id: string) => id.length > 0 && id !== canonicalConversationId);

  if (staleIds.length === 0) return;

  const { error: moveAnalysesErr } = await db
    .from("conversation_analyses")
    .update({ conversation_id: canonicalConversationId })
    .eq("user_id", userId)
    .in("conversation_id", staleIds);
  if (moveAnalysesErr) {
    console.warn(
      "[kommo-widget-persistence] consolidate analyses:",
      moveAnalysesErr.message,
    );
  }

  const { error: moveHeatmapsErr } = await db
    .from("conversation_heatmaps")
    .update({ conversation_id: canonicalConversationId })
    .eq("user_id", userId)
    .in("conversation_id", staleIds);
  if (moveHeatmapsErr) {
    console.warn(
      "[kommo-widget-persistence] consolidate heatmaps:",
      moveHeatmapsErr.message,
    );
  }

  const { error: delStaleErr } = await db
    .from("conversations")
    .delete()
    .eq("user_id", userId)
    .in("id", staleIds);
  if (delStaleErr) {
    console.warn(
      "[kommo-widget-persistence] delete stale kommo conversations:",
      delStaleErr.message,
    );
  }
};

const analysisExistsForLead = async (
  db: any,
  userId: string,
  contactJid: string,
  idempotencyKey: string,
): Promise<boolean> => {
  const { data: convRows } = await db
    .from("conversations")
    .select("id")
    .eq("user_id", userId)
    .eq("instance_id", KOMMO_INSTANCE_ID)
    .eq("contact_jid", contactJid);

  const convIds = (convRows || [])
    .map((row: { id?: string }) => String(row.id ?? "").trim())
    .filter(Boolean);
  if (convIds.length === 0) return false;

  const { data: existing } = await db
    .from("conversation_analyses")
    .select("id,payload")
    .eq("user_id", userId)
    .in("conversation_id", convIds)
    .order("created_at", { ascending: false })
    .limit(200);

  return (existing || []).some(
    (row: { payload?: { id?: string } }) =>
      String(row.payload?.id ?? "").trim() === idempotencyKey,
  );
};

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
        instance_id: KOMMO_INSTANCE_ID,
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

  await consolidateKommoLeadConversationRows(
    db,
    params.userId,
    contactJid,
    conversationId,
  );

  const alreadySaved = await analysisExistsForLead(
    db,
    params.userId,
    contactJid,
    params.idempotencyKey,
  );
  if (alreadySaved) {
    return {
      conversationId,
      analysisId: null,
      analysisSaved: true,
    };
  }

  const payload = buildKommoAnalysisPayload(
    params.output,
    params.idempotencyKey,
    { kommoLeadId: params.leadId },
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
