import { supabaseAdmin } from "../supabase-admin.js";
import type { Lead, PipelineStage, KanbanStageChangeLog, ChangeSource } from "./types.js";

const db = (): any => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  return supabaseAdmin;
};

export const ensureDefaultPipeline = async (userId: string): Promise<string> => {
  const { data, error } = await db().rpc("ensure_default_pipeline", {
    p_user_id: userId,
  });
  if (error) throw error;
  return data as string;
};

export const getPipelineStages = async (
  pipelineId: string,
): Promise<PipelineStage[]> => {
  const { data, error } = await db()
    .from("pipeline_stages")
    .select("*")
    .eq("pipeline_id", pipelineId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data ?? []) as PipelineStage[];
};

export const getStageBySlug = async (
  pipelineId: string,
  slug: string,
): Promise<PipelineStage | null> => {
  const { data, error } = await db()
    .from("pipeline_stages")
    .select("*")
    .eq("pipeline_id", pipelineId)
    .eq("slug", slug)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as PipelineStage) ?? null;
};

export const getStageById = async (
  stageId: string,
): Promise<PipelineStage | null> => {
  const { data, error } = await db()
    .from("pipeline_stages")
    .select("*")
    .eq("id", stageId)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as PipelineStage) ?? null;
};

export const getLeadsByPipeline = async (
  userId: string,
  pipelineId: string,
): Promise<Lead[]> => {
  const { data, error } = await db()
    .from("leads")
    .select("*")
    .eq("user_id", userId)
    .eq("pipeline_id", pipelineId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Lead[];
};

export const getLeadById = async (leadId: string): Promise<Lead | null> => {
  const { data, error } = await db()
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as Lead) ?? null;
};

export const getLeadByConversation = async (
  userId: string,
  conversationId: string,
): Promise<Lead | null> => {
  const { data, error } = await db()
    .from("leads")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as Lead) ?? null;
};

export const createLead = async (params: {
  userId: string;
  pipelineId: string;
  stageId: string;
  conversationId?: string;
  contactName: string;
  contactJid?: string;
  instanceId?: string;
}): Promise<Lead> => {
  const { data, error } = await db()
    .from("leads")
    .insert({
      user_id: params.userId,
      pipeline_id: params.pipelineId,
      stage_id: params.stageId,
      conversation_id: params.conversationId ?? null,
      contact_name: params.contactName,
      contact_jid: params.contactJid ?? null,
      instance_id: params.instanceId ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Lead;
};

export const moveLeadToStage = async (params: {
  leadId: string;
  fromStageId: string;
  toStageId: string;
  changeSource: ChangeSource;
  userId: string;
  conversationId?: string | null;
  suggestionId?: string | null;
  feedbackId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<{ lead: Lead; log: KanbanStageChangeLog }> => {
  const { error: updateError } = await db()
    .from("leads")
    .update({ stage_id: params.toStageId })
    .eq("id", params.leadId);
  if (updateError) throw updateError;

  const { data: log, error: logError } = await db()
    .from("kanban_stage_change_logs")
    .insert({
      lead_id: params.leadId,
      conversation_id: params.conversationId ?? null,
      from_stage_id: params.fromStageId,
      to_stage_id: params.toStageId,
      change_source: params.changeSource,
      suggestion_id: params.suggestionId ?? null,
      feedback_id: params.feedbackId ?? null,
      reason: params.reason ?? null,
      metadata: params.metadata ?? null,
      changed_by_user_id: params.userId,
    })
    .select()
    .single();
  if (logError) throw logError;

  const lead = await getLeadById(params.leadId);
  return { lead: lead!, log: log as KanbanStageChangeLog };
};

export const getChangeLogsForLead = async (
  leadId: string,
  limit = 50,
): Promise<KanbanStageChangeLog[]> => {
  const { data, error } = await db()
    .from("kanban_stage_change_logs")
    .select("*")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as KanbanStageChangeLog[];
};

export const getUserPipeline = async (
  userId: string,
): Promise<{ id: string; name: string } | null> => {
  const { data, error } = await db()
    .from("pipelines")
    .select("id, name")
    .eq("user_id", userId)
    .eq("is_default", true)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return data ?? null;
};

/**
 * Sincroniza conversas existentes que ainda não têm lead associado.
 * Cria um lead no estágio "novo_lead" para cada conversa sem lead.
 */
export const syncConversationsToLeads = async (
  userId: string,
  pipelineId: string,
): Promise<{ created: number; total: number }> => {
  const { data: conversations, error: convError } = await db()
    .from("conversations")
    .select("id, contact_name, contact_jid, instance_id")
    .eq("user_id", userId)
    .order("last_message_timestamp", { ascending: false })
    .limit(500);
  if (convError) throw convError;
  if (!conversations || conversations.length === 0) {
    return { created: 0, total: 0 };
  }

  const convIds = conversations.map((c: { id: string }) => c.id);
  const existingConvIds = new Set<string>();
  const chunkSize = 50;
  for (let i = 0; i < convIds.length; i += chunkSize) {
    const chunk = convIds.slice(i, i + chunkSize);
    if (chunk.length === 0) continue;
    const { data: existingLeads, error: leadsError } = await db()
      .from("leads")
      .select("conversation_id")
      .eq("user_id", userId)
      .in("conversation_id", chunk);
    if (leadsError) throw leadsError;
    for (const lead of existingLeads ?? []) {
      if (lead?.conversation_id) {
        existingConvIds.add(lead.conversation_id);
      }
    }
  }

  const firstStage = await getStageBySlug(pipelineId, "novo_lead");
  if (!firstStage) throw new Error("Estágio 'novo_lead' não encontrado no pipeline");

  const toCreate = conversations.filter(
    (c: { id: string }) => !existingConvIds.has(c.id),
  );

  if (toCreate.length === 0) {
    return { created: 0, total: conversations.length };
  }

  const rows = toCreate.map(
    (c: { id: string; contact_name: string; contact_jid: string; instance_id: string }) => ({
      user_id: userId,
      pipeline_id: pipelineId,
      stage_id: firstStage.id,
      conversation_id: c.id,
      contact_name: c.contact_name || "",
      contact_jid: c.contact_jid || null,
      instance_id: c.instance_id || null,
    }),
  );

  const { error: insertError } = await db().from("leads").insert(rows);
  if (insertError) throw insertError;

  return { created: toCreate.length, total: conversations.length };
};
