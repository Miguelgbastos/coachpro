import { supabase } from '../lib/supabase';
import {
  listInstancesOnServer,
  registerInstanceOnServer,
  removeInstanceOnServer,
  updateInstanceStatusOnServer,
} from './instances-api';
import { isKommoWebhookRowActive } from '../utils/kommo-webhook-status';
import { isKommoSyncDebug, kommoSyncLog } from '../utils/kommo-sync-debug';
import { ChatSession, Message, CriteriaConfig, HeatmapAnalysis, SalesScript } from '../../types';
import type {
  BlocoId,
  CriteriaOnboardingAnswers,
  OnboardingMode,
} from '../../components/criteria-onboarding/types';

const PLAYBOOK_GLOBAL_INSTANCE_ID = '';

/** ID canónico da instância Kommo CRM na tabela `instances`. */
export const KOMMO_CHANNEL_INSTANCE_ID = 'kommo';
export const KOMMO_CHANNEL_INSTANCE_NAME = 'Kommo CRM';

const normalizeCriteriaInstanceId = (instanceId?: string | null) =>
  instanceId === null || instanceId === undefined ? '' : instanceId;

type ResolutionRow = {
  id: string;
  mode: string;
  bloco: string;
  answer_key: string;
  framework_id: string | null;
};

const BLOCO_IDS: BlocoId[] = ['contexto', 'qualificacao', 'diagnostico', 'postura', 'sucesso'];

/** Paginação de conversas/agrupados para evitar corte artificial no dashboard. */
const CONVERSATIONS_PAGE_SIZE = 1000;
const AGGREGATES_PAGE_SIZE = 1000;

const loadResolutionPool = async (): Promise<ResolutionRow[]> => {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('configuration_questions')
    .select('id, framework_id, mode, bloco, answer_key');
  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map((cq) => ({
    id: String(cq.id),
    mode: String(cq.mode ?? ''),
    bloco: String(cq.bloco ?? ''),
    answer_key: String(cq.answer_key ?? ''),
    framework_id: cq.framework_id == null || cq.framework_id === '' ? null : String(cq.framework_id),
  }));
};

const pickQuestionIdForAnswer = (
  pool: ResolutionRow[],
  mode: OnboardingMode,
  bloco: string,
  answerKey: string,
  selectedFw: string[],
): string | null => {
  const candidates = pool.filter((r) => r.mode === mode && r.bloco === bloco && r.answer_key === answerKey);
  if (candidates.length === 0) return null;
  const shared = candidates.find((r) => !r.framework_id);
  if (shared) return shared.id;
  for (const fid of selectedFw) {
    const hit = candidates.find((r) => r.framework_id === fid);
    if (hit) return hit.id;
  }
  return candidates[0]?.id ?? null;
};

const serializeAnswerValue = (value: unknown): { answer_text: string; answer_json: unknown } => {
  if (value === undefined || value === null) return { answer_text: '', answer_json: null };
  if (typeof value === 'boolean' || typeof value === 'number') {
    return { answer_text: String(value), answer_json: value };
  }
  if (Array.isArray(value)) {
    return { answer_text: JSON.stringify(value), answer_json: value };
  }
  if (typeof value === 'object') {
    return { answer_text: JSON.stringify(value), answer_json: value };
  }
  return { answer_text: String(value), answer_json: value };
};

const deserializeAnswerValue = (json: unknown, text: string): unknown => {
  if (json !== undefined && json !== null) return json;
  const t = text?.trim() ?? '';
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return text;
    }
  }
  return text;
};

const answersFromRows = (
  rows: Array<Record<string, unknown>>,
): CriteriaOnboardingAnswers => {
  const rawBlocks: Record<string, Record<string, unknown>> = {};
  for (const row of rows) {
    const bloco = row.bloco as BlocoId;
    if (!BLOCO_IDS.includes(bloco)) continue;
    const key = String(row.answer_key ?? '');
    if (!rawBlocks[bloco]) rawBlocks[bloco] = {};
    const val = deserializeAnswerValue(row.answer_json, String(row.answer_text ?? ''));
    rawBlocks[bloco][key] = val;
  }
  return rawBlocks as unknown as CriteriaOnboardingAnswers;
};

const loadFrameworkSelectionsForScope = async (
  userId: string,
  instanceId: string,
): Promise<string[]> => {
  if (!supabase) return [];

  const { data: scopedRows } = await supabase
    .from('customer_framework_selections')
    .select('framework_id')
    .eq('workspace_id', userId)
    .eq('instance_id', instanceId);

  const scopedIds = (scopedRows ?? [])
    .map((r: { framework_id?: string }) => r.framework_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (scopedIds.length > 0) {
    return [...new Set(scopedIds)];
  }

  const { data: allRows } = await supabase
    .from('customer_framework_selections')
    .select('framework_id, updated_at')
    .eq('workspace_id', userId)
    .order('updated_at', { ascending: false });

  const ids = (allRows ?? [])
    .map((r: { framework_id?: string }) => r.framework_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  return [...new Set(ids)];
};

const mergePlaybookOnboardingMode = async (userId: string, instanceId: string, mode: OnboardingMode) => {
  if (!supabase) return;
  const { data: rows } = await supabase
    .from('analysis_playbooks')
    .select('id, prompt_context')
    .eq('workspace_id', userId)
    .eq('instance_id', instanceId)
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  const row = rows?.[0] as { id: string; prompt_context?: unknown } | undefined;
  const prevPc =
    row?.prompt_context && typeof row.prompt_context === 'object' && !Array.isArray(row.prompt_context)
      ? { ...(row.prompt_context as Record<string, unknown>) }
      : {};

  prevPc.onboarding_mode = mode;

  if (row?.id) {
    await supabase
      .from('analysis_playbooks')
      .update({
        prompt_context: prevPc,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);
    return;
  }

  await supabase.from('analysis_playbooks').insert({
    workspace_id: userId,
    instance_id: instanceId,
    title: 'Perfil de onboarding',
    version: 1,
    is_active: true,
    framework_ids: [],
    compiled_rules: [],
    compiled_prompt: '',
    prompt_context: prevPc,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
};

export type AnalysisEntryPayload = {
  id: string;
  timestamp: string;
  promptUsed: string;
  result: { score: number; strengths: string[]; improvements: string[]; coachingTips: string };
};

export type CoachChatInteractionRow = {
  id: string;
  user_id: string;
  user_email: string;
  conversation_id: string | null;
  lead_id: number | null;
  lead_jid: string | null;
  contact_jid: string | null;
  instance_id: string;
  provider: string;
  kommo_subdomain: string | null;
  question_text: string;
  answer_text: string;
  payload: Record<string, unknown> | null;
  created_at: string;
};

export type KommoWebhookRow = {
  id: string;
  user_id: string;
  webhook_url: string;
  secret: string;
  status: string;
  created_at?: string;
  updated_at?: string;
};

export type KommoWebhookEventRow = {
  id: string;
  user_id: string;
  provider: string;
  received_at: string;
  body: unknown;
  status?: string | null;
  created_at?: string;
};

export const supabasePersistence = {
  // ==================== KOMMO WEBHOOKS ====================

  /**
   * Lê o registo Kommo com detalhe de erro (ex.: RLS a bloquear SELECT — webhook existe na BD mas não aparece na UI).
   */
  async getKommoWebhookResult(
    userId: string,
  ): Promise<{ row: KommoWebhookRow | null; errorMessage: string | null }> {
    if (!supabase) return { row: null, errorMessage: null };
    const { data, error } = await supabase
      .from('webhooks_kommo')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      if (import.meta.env.DEV) {
        console.warn('[supabasePersistence] webhooks_kommo:', error.message);
      }
      return { row: null, errorMessage: error.message };
    }
    if (!data) return { row: null, errorMessage: null };
    return { row: data as unknown as KommoWebhookRow, errorMessage: null };
  },

  async getKommoWebhook(userId: string): Promise<KommoWebhookRow | null> {
    const { row } = await supabasePersistence.getKommoWebhookResult(userId);
    return row;
  },

  async upsertKommoWebhook(
    userId: string,
    payload: { webhook_url: string; secret: string; status?: 'active' | 'disabled' | 'rotated' },
  ): Promise<void> {
    if (!supabase) return;
    await supabase.from('webhooks_kommo').upsert(
      {
        user_id: userId,
        webhook_url: payload.webhook_url,
        secret: payload.secret,
        status: payload.status ?? 'active',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    await this.syncKommoInstanceRecord(userId);
  },

  async removeKommoWebhook(userId: string): Promise<void> {
    if (!supabase) return;
    await supabase.from('webhooks_kommo').delete().eq('user_id', userId);
    await this.removeInstance(userId, KOMMO_CHANNEL_INSTANCE_ID);
  },

  async getKommoWebhookEvents(
    userId: string,
    limit = 200,
  ): Promise<KommoWebhookEventRow[]> {
    if (!supabase) return [];
    const safeLimit = Math.max(1, Math.min(limit, 500));
    const { data, error } = await supabase
      .from('webhooks_events')
      .select('id, user_id, provider, received_at, body, status, created_at')
      .eq('user_id', userId)
      .eq('provider', 'kommo')
      .order('received_at', { ascending: false })
      .limit(safeLimit);
    if (error || !data) {
      if (import.meta.env.DEV && error) {
        console.warn('[supabasePersistence] getKommoWebhookEvents:', error.message);
      }
      return [];
    }
    return data as unknown as KommoWebhookEventRow[];
  },

  async logWebhookEvent(
    userId: string,
    payload: {
      provider?: 'kommo';
      headers?: Record<string, unknown>;
      params?: Record<string, unknown>;
      query?: Record<string, unknown>;
      body?: unknown;
      source_ip?: string | null;
      user_agent?: string | null;
      status?: 'received' | 'processed' | 'failed' | 'ignored';
      error?: string | null;
    },
  ): Promise<void> {
    if (!supabase) return;
    await supabase.from('webhooks_events').insert({
      user_id: userId,
      provider: payload.provider ?? 'kommo',
      received_at: new Date().toISOString(),
      headers: (payload.headers ?? {}) as unknown as Record<string, unknown>,
      params: (payload.params ?? {}) as unknown as Record<string, unknown>,
      query: (payload.query ?? {}) as unknown as Record<string, unknown>,
      body: (payload.body ?? {}) as unknown as Record<string, unknown>,
      source_ip: payload.source_ip ?? null,
      user_agent: payload.user_agent ?? null,
      status: payload.status ?? 'received',
      error: payload.error ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  },

  // ==================== INSTANCES ====================

  async saveInstance(
    userId: string,
    instanceId: string,
    name: string,
    phoneNumber?: string,
    status: 'connected' | 'disconnected' = 'connected',
  ): Promise<boolean> {
    void userId;
    return registerInstanceOnServer({
      instanceId,
      name,
      phoneNumber,
      status,
    });
  },

  /**
   * Garante registo em `instances` alinhado ao webhook Kommo (activo → connected, inactivo → disconnected).
   */
  async syncKommoInstanceRecord(userId: string): Promise<void> {
    const row = await this.getKommoWebhook(userId);
    if (!row?.webhook_url?.trim()) return;

    const active = isKommoWebhookRowActive(row);
    await this.saveInstance(
      userId,
      KOMMO_CHANNEL_INSTANCE_ID,
      KOMMO_CHANNEL_INSTANCE_NAME,
      undefined,
      active ? 'connected' : 'disconnected',
    );
  },

  /** Persiste instâncias WhatsApp visíveis na app que ainda não existem na BD. */
  async syncWhatsappInstanceRecords(
    userId: string,
    connections: Array<{
      id: string;
      name?: string;
      phoneNumber?: string;
      status?: string;
    }>,
  ): Promise<void> {
    await Promise.all(
      connections
        .filter((conn) => conn.id && conn.id !== KOMMO_CHANNEL_INSTANCE_ID)
        .filter(
          (conn) =>
            conn.status === 'active' ||
            conn.status === 'connecting' ||
            conn.status === 'connected',
        )
        .map((conn) =>
          this.saveInstance(
            userId,
            conn.id,
            conn.name?.trim() || conn.id,
            conn.phoneNumber,
            conn.status === 'inactive' ? 'disconnected' : 'connected',
          ),
        ),
    );
  },

  async setInstanceStatus(
    userId: string,
    instanceId: string,
    status: 'connected' | 'disconnected',
  ): Promise<void> {
    void userId;
    await updateInstanceStatusOnServer({ instanceId, status });
  },

  async removeInstance(userId: string, instanceId: string) {
    void userId;
    await removeInstanceOnServer(instanceId);
  },

  /**
   * Remove conversas órfãs cuja instância já não existe em `instances` (ex.: conta antiga ou exclusão).
   * CASCADE apaga mensagens, heatmaps e análises ligados.
   */
  async pruneConversationsWithoutRegisteredInstance(
    userId: string,
    options?: { keepKommo?: boolean },
  ): Promise<void> {
    if (!supabase) return;

    const { data: instRows, error: instErr } = await supabase
      .from('instances')
      .select('instance_id')
      .eq('user_id', userId);
    if (instErr) throw instErr;

    const allowed = new Set(
      (instRows || []).map((row) =>
        String((row as { instance_id?: string }).instance_id ?? '').trim(),
      ),
    );
    if (options?.keepKommo) {
      allowed.add(KOMMO_CHANNEL_INSTANCE_ID);
    }

    const { data: convRows, error: convErr } = await supabase
      .from('conversations')
      .select('id, instance_id')
      .eq('user_id', userId);
    if (convErr) throw convErr;

    const orphanIds = (convRows || [])
      .filter((row) => {
        const instId = String((row as { instance_id?: string }).instance_id ?? '').trim();
        return instId.length > 0 && !allowed.has(instId);
      })
      .map((row) => String((row as { id: string }).id));

    if (orphanIds.length === 0) return;

    const chunkSize = 100;
    for (let i = 0; i < orphanIds.length; i += chunkSize) {
      const chunk = orphanIds.slice(i, i + chunkSize);
      const { error: delErr } = await supabase
        .from('conversations')
        .delete()
        .eq('user_id', userId)
        .in('id', chunk);
      if (delErr) throw delErr;
    }
  },

  /**
   * Lista `instance_id` registados para o utilizador (sem recriar instâncias a partir de conversas).
   */
  async reconcileInstancesFromConversations(userId: string): Promise<string[]> {
    if (!supabase) return [];
    const existing = await this.getInstances(userId);
    return (existing || []).map((row) =>
      String((row as { instance_id?: string }).instance_id ?? '').trim(),
    ).filter((id) => id.length > 0);
  },

  /**
   * Remove na base todos os dados ligados a uma instância WhatsApp/Kommo.
   * Apenas via ação explícita do utilizador (Ajustes → remover conexão).
   * Não remover `instance_id` global (`''`) por engano — `instanceId` deve ser o id real da instância.
   */
  async purgeWorkspaceInstanceData(userId: string, instanceId: string): Promise<void> {
    if (!supabase) return;
    const trimmed = instanceId?.trim();
    if (!trimmed) {
      throw new Error('purgeWorkspaceInstanceData: instanceId é obrigatório');
    }
    const instKey = normalizeCriteriaInstanceId(trimmed);

    const fail = (step: string, error: { message?: string } | null) => {
      if (error?.message) {
        throw new Error(`${step}: ${error.message}`);
      }
    };

    const row = await supabase.from('customer_question_answers').delete().eq('workspace_id', userId).eq('instance_id', instKey);
    fail('customer_question_answers', row.error);

    const fw = await supabase.from('customer_framework_selections').delete().eq('workspace_id', userId).eq('instance_id', instKey);
    fail('customer_framework_selections', fw.error);

    const pb = await supabase.from('analysis_playbooks').delete().eq('workspace_id', userId).eq('instance_id', instKey);
    fail('analysis_playbooks', pb.error);

    const legacy = await supabase
      .from('criteria_answers')
      .delete()
      .eq('user_id', userId)
      .eq('instance_id', trimmed);
    fail('criteria_answers', legacy.error);

    const ideal = await supabase.from('ideal_scripts').delete().eq('user_id', userId).eq('instance_id', trimmed);
    fail('ideal_scripts', ideal.error);

    const convDel = await supabase.from('conversations').delete().eq('user_id', userId).eq('instance_id', trimmed);
    fail('conversations', convDel.error);

    const instDel = await removeInstanceOnServer(trimmed);
    if (!instDel) {
      throw new Error('instances: não foi possível remover o registo da instância');
    }
  },

  async getInstances(userId: string) {
    void userId;
    return listInstancesOnServer();
  },

  // ==================== CONVERSATIONS ====================

  formatSaleCompletedAtPtBr(date: Date = new Date()): string {
    return date.toLocaleString('pt-BR');
  },

  /** Kommo: sempre `kommo:<leadId>` — evita duplicatas por formato diferente. */
  normalizeContactJid(contactJid: string): string {
    const raw = String(contactJid || '').trim();
    if (!raw) return raw;
    const canonical = /^kommo:(\d+)$/i.exec(raw);
    if (canonical) return `kommo:${canonical[1]}`;
    const legacy = /^kommo-(\d+)$/i.exec(raw);
    if (legacy) return `kommo:${legacy[1]}`;
    const digits = raw.match(/(\d{5,})/);
    if (/kommo/i.test(raw) && digits) return `kommo:${digits[1]}`;
    return raw;
  },

  resolveConversationKeys(
    session: ChatSession,
  ): { instanceId: string; contactJid: string } | null {
    const contactJid = String(session.contactJid || "").trim();
    const sessionId = String(session.id || "").trim();

    const fromCanonicalId = /^kommo-kommo:(\d+)$/.exec(sessionId);
    if (fromCanonicalId) {
      return {
        instanceId: "kommo",
        contactJid: this.normalizeContactJid(
          contactJid || `kommo:${fromCanonicalId[1]}`,
        ),
      };
    }

    const fromLegacyId = /^kommo-(\d+)$/.exec(sessionId);
    if (fromLegacyId) {
      return {
        instanceId: "kommo",
        contactJid: this.normalizeContactJid(
          contactJid || `kommo:${fromLegacyId[1]}`,
        ),
      };
    }

    if (!contactJid) return null;

    const normalizedJid = this.normalizeContactJid(contactJid);

    const dash = sessionId.lastIndexOf("-");
    if (dash > 0) {
      return {
        instanceId: sessionId.substring(0, dash),
        contactJid: normalizedJid,
      };
    }

    if (normalizedJid.startsWith("kommo:")) {
      return { instanceId: "kommo", contactJid: normalizedJid };
    }

    return null;
  },

  async upsertConversation(userId: string, session: ChatSession) {
    if (!supabase) return;
    const keys = this.resolveConversationKeys(session);
    if (!keys) return;
    const { instanceId, contactJid } = keys;
    await supabase.from('conversations').upsert({
      user_id: userId,
      instance_id: instanceId,
      contact_jid: this.normalizeContactJid(contactJid),
      contact_name: session.contactName,
      last_message: session.lastMessage,
      last_message_timestamp: session.lastMessageTimestamp || 0,
      profile_picture: session.profilePicture || null,
      marked_as_sale: session.markedAsSale === true,
      sale_completed_at: session.saleCompletedAt ?? null,
      custom_prompt: session.customPrompt || null,
    }, { onConflict: 'user_id,instance_id,contact_jid' });
  },

  async markConversationAsSale(userId: string, session: ChatSession): Promise<void> {
    if (!supabase) return;
    const keys = this.resolveConversationKeys(session);
    if (!keys) return;

    const saleCompletedAt =
      session.saleCompletedAt?.trim() || this.formatSaleCompletedAtPtBr();
    const payload = {
      user_id: userId,
      instance_id: keys.instanceId,
      contact_jid: keys.contactJid,
      contact_name: session.contactName || '',
      last_message: session.lastMessage || null,
      last_message_timestamp: session.lastMessageTimestamp || 0,
      profile_picture: session.profilePicture || null,
      marked_as_sale: true,
      sale_completed_at: saleCompletedAt,
      custom_prompt: session.customPrompt || null,
    };

    const { error } = await supabase
      .from('conversations')
      .upsert(payload, { onConflict: 'user_id,instance_id,contact_jid' });

    if (error) throw error;
  },

  async unmarkConversationAsSale(userId: string, session: ChatSession): Promise<void> {
    if (!supabase) return;
    const keys = this.resolveConversationKeys(session);
    if (!keys) return;

    const { error: updateError } = await supabase
      .from('conversations')
      .update({
        marked_as_sale: false,
        sale_completed_at: null,
      })
      .eq('user_id', userId)
      .eq('instance_id', keys.instanceId)
      .eq('contact_jid', keys.contactJid);

    if (updateError) throw updateError;

    const payload = {
      user_id: userId,
      instance_id: keys.instanceId,
      contact_jid: keys.contactJid,
      contact_name: session.contactName || '',
      last_message: session.lastMessage || null,
      last_message_timestamp: session.lastMessageTimestamp || 0,
      profile_picture: session.profilePicture || null,
      marked_as_sale: false,
      sale_completed_at: null,
      custom_prompt: session.customPrompt || null,
    };

    const { error: upsertError } = await supabase
      .from('conversations')
      .upsert(payload, { onConflict: 'user_id,instance_id,contact_jid' });

    if (upsertError) throw upsertError;
  },

  /** Tamanho da página ao carregar mensagens sob demanda (paginação) */
  MESSAGES_PAGE_SIZE: 500,

  /** Placeholder gravado pelo sync em massa. */
  KOMMO_BULK_SYNC_PLACEHOLDER: "Kommo · lead (metadados da API)",

  /** Linha interna — marca importação Kommo concluída (não mostrar na lista). */
  KOMMO_SYNC_COMPLETE_JID: "kommo:__sync_complete__",

  /**
   * As mensagens são carregadas sob demanda ao abrir cada conversa via getMessagesForConversation.
   */
  async getConversations(
    userId: string,
    options?: { includeAggregates?: boolean; limit?: number },
  ): Promise<ChatSession[]> {
    if (!supabase) return [];
    const includeAggregates = options?.includeAggregates !== false;
    const limit = options?.limit && options.limit > 0 ? Math.min(options.limit, 2000) : null;
    const fetchAllRows = async <T>(
      fetchPage: (
        from: number,
        to: number,
      ) => Promise<{ data: T[] | null; error: unknown }>,
      pageSize: number,
    ): Promise<T[]> => {
      const rows: T[] = [];
      let from = 0;
      while (true) {
        const to = from + pageSize - 1;
        const { data, error } = await fetchPage(from, to);
        if (error) throw error;
        const page = Array.isArray(data) ? data : [];
        if (page.length === 0) break;
        rows.push(...page);
        if (page.length < pageSize) break;
        from += pageSize;
      }
      return rows;
    };

    const convs = await fetchAllRows<any>(
      async (from, to) =>
        await supabase
          .from('conversations')
          .select('*')
          .eq('user_id', userId)
          .order('last_message_timestamp', { ascending: false })
          .range(from, to),
      CONVERSATIONS_PAGE_SIZE,
    );

    const trimmedConvs = (limit ? convs.slice(0, limit) : convs).filter(
      (c: { contact_jid?: string }) =>
        c.contact_jid !== this.KOMMO_SYNC_COMPLETE_JID,
    );

    if (!trimmedConvs || trimmedConvs.length === 0) return [];

    const convIds = trimmedConvs.map((c: { id: string }) => c.id);
    const convIdSet = new Set(convIds);
    const heatmapsByConv: Record<string, Array<{ id: string; timestamp: string; analysis: HeatmapAnalysis; created_at?: string }>> = {};
    const analysesByConv: Record<string, Array<{ id: string; timestamp: string; promptUsed: string; result: any; created_at?: string }>> = {};
    const analysesByKommoContactJid: Record<
      string,
      Array<{ id: string; timestamp: string; promptUsed: string; result: any; created_at?: string }>
    > = {};
    if (includeAggregates) {
      // Carregar heatmaps/análises por user_id paginados para evitar limite de .in(...)
      const [allHeatmaps, allAnalyses] = await Promise.all([
        fetchAllRows<{ id: string; conversation_id: string; payload: HeatmapAnalysis; created_at: string }>(
          async (from, to) =>
            await supabase
              .from('conversation_heatmaps')
              .select('id, conversation_id, payload, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .range(from, to),
          AGGREGATES_PAGE_SIZE,
        ),
        fetchAllRows<{ id: string; conversation_id: string; payload: any; created_at: string }>(
          async (from, to) =>
            await supabase
              .from('conversation_analyses')
              .select('id, conversation_id, payload, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .range(from, to),
          AGGREGATES_PAGE_SIZE,
        ),
      ]);

      const missingConvIds = [
        ...new Set([
          ...allHeatmaps.map((h) => h.conversation_id),
          ...allAnalyses.map((a) => a.conversation_id),
        ]),
      ].filter((id) => id && !convIdSet.has(id));

      if (missingConvIds.length > 0) {
        const chunkSize = 200;
        for (let i = 0; i < missingConvIds.length; i += chunkSize) {
          const chunk = missingConvIds.slice(i, i + chunkSize);
          const { data: extraConvs, error: extraErr } = await supabase
            .from("conversations")
            .select("*")
            .eq("user_id", userId)
            .in("id", chunk);
          if (extraErr || !extraConvs?.length) continue;
          for (const conv of extraConvs) {
            if (conv.contact_jid === this.KOMMO_SYNC_COMPLETE_JID) continue;
            trimmedConvs.push(conv);
            convIdSet.add(conv.id);
          }
        }
        trimmedConvs.sort(
          (a, b) =>
            (b.last_message_timestamp || 0) - (a.last_message_timestamp || 0),
        );
      }

      const heatmapsForAttach = allHeatmaps.filter((h) =>
        convIdSet.has(h.conversation_id),
      );
      const analysesForAttach = allAnalyses.filter((a) =>
        convIdSet.has(a.conversation_id),
      );

      const contactJidByConvId = new Map<string, string>();
      for (const conv of trimmedConvs) {
        const jid = String(conv.contact_jid ?? "").trim();
        if (jid) contactJidByConvId.set(String(conv.id), jid);
      }

      const analysisConvIdsMissingJid = [
        ...new Set(
          allAnalyses
            .map((a) => a.conversation_id)
            .filter((id) => id && !contactJidByConvId.has(id)),
        ),
      ];
      if (analysisConvIdsMissingJid.length > 0) {
        const chunkSize = 200;
        for (let i = 0; i < analysisConvIdsMissingJid.length; i += chunkSize) {
          const chunk = analysisConvIdsMissingJid.slice(i, i + chunkSize);
          const { data: extraJidRows, error: extraJidErr } = await supabase
            .from("conversations")
            .select("id, contact_jid")
            .eq("user_id", userId)
            .in("id", chunk);
          if (extraJidErr || !extraJidRows?.length) continue;
          for (const row of extraJidRows) {
            const jid = String((row as { contact_jid?: string }).contact_jid ?? "").trim();
            if (jid) contactJidByConvId.set(String((row as { id: string }).id), jid);
          }
        }
      }

      const pushAnalysisEntry = (
        bucket: typeof analysesByKommoContactJid,
        contactJid: string,
        row: { id: string; conversation_id: string; payload: any; created_at: string },
      ) => {
        if (!contactJid.startsWith("kommo:")) return;
        if (!bucket[contactJid]) bucket[contactJid] = [];
        const entryId = String(row.payload?.id ?? row.id);
        if (bucket[contactJid].some((e) => e.id === entryId)) return;
        bucket[contactJid].push({
          id: entryId,
          timestamp:
            row.payload?.timestamp ??
            (row.created_at ? new Date(row.created_at).toLocaleString("pt-BR") : ""),
          promptUsed: row.payload?.promptUsed ?? "",
          result:
            row.payload?.result ?? {
              score: 0,
              strengths: [],
              improvements: [],
              coachingTips: "",
            },
          created_at: row.created_at,
        });
      };

      for (const a of allAnalyses) {
        const jid = contactJidByConvId.get(a.conversation_id);
        if (jid) pushAnalysisEntry(analysesByKommoContactJid, jid, a);
      }

      for (const h of heatmapsForAttach) {
        if (!heatmapsByConv[h.conversation_id]) heatmapsByConv[h.conversation_id] = [];
        heatmapsByConv[h.conversation_id].push({
          id: h.id,
          timestamp: h.created_at ? new Date(h.created_at).toLocaleString('pt-BR') : '',
          analysis: h.payload as HeatmapAnalysis,
          created_at: h.created_at,
        });
      }
      for (const cid of Object.keys(heatmapsByConv)) {
        heatmapsByConv[cid].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        heatmapsByConv[cid] = heatmapsByConv[cid].slice(0, 20).map(({ created_at: _, ...rest }) => rest);
      }

      for (const a of analysesForAttach) {
        if (!analysesByConv[a.conversation_id]) analysesByConv[a.conversation_id] = [];
        analysesByConv[a.conversation_id].push({
          id: a.payload?.id ?? a.id,
          timestamp: a.payload?.timestamp ?? (a.created_at ? new Date(a.created_at).toLocaleString('pt-BR') : ''),
          promptUsed: a.payload?.promptUsed ?? '',
          result: a.payload?.result ?? { score: 0, strengths: [], improvements: [], coachingTips: '' },
          created_at: a.created_at,
        });
      }
      for (const cid of Object.keys(analysesByConv)) {
        analysesByConv[cid].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        analysesByConv[cid] = analysesByConv[cid].slice(0, 50).map(({ created_at: _, ...rest }) => rest);
      }
    }

    const sessions: ChatSession[] = trimmedConvs.map((conv: any) => {
      const contactJid = String(conv.contact_jid ?? "").trim();
      const kommoLeadAnalyses =
        contactJid.startsWith("kommo:") && analysesByKommoContactJid[contactJid]
          ? analysesByKommoContactJid[contactJid]
          : null;
      const analysisHistory = kommoLeadAnalyses?.length
        ? kommoLeadAnalyses
            .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
            .slice(0, 50)
            .map(({ created_at: _, ...rest }) => rest)
        : analysesByConv[conv.id] || [];

      return {
      id: `${conv.instance_id}-${conv.contact_jid}`,
      contactName: conv.contact_name,
      lastMessage: conv.last_message || '',
      timestamp: conv.last_message_timestamp
        ? new Date(conv.last_message_timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : '',
      lastMessageTimestamp: conv.last_message_timestamp || 0,
      messages: [], // Carregado sob demanda ao abrir a conversa (getMessagesForConversation)
      analysisHistory,
      heatmapHistory: heatmapsByConv[conv.id] || [],
      contactJid: conv.contact_jid,
      profilePicture: conv.profile_picture,
      markedAsSale: conv.marked_as_sale === true,
      saleCompletedAt: conv.sale_completed_at || null,
      customPrompt: conv.custom_prompt || undefined,
    };
    });

    if (isKommoSyncDebug()) {
      const kommoChats = sessions.filter(
        (s) =>
          s.contactJid?.startsWith('kommo:') || s.id.startsWith('kommo-'),
      ).length;
      kommoSyncLog('getConversations (Supabase)', {
        userShort: `${(userId || '').slice(0, 8)}…`,
        rowCount: sessions.length,
        kommoSessionRows: kommoChats,
        pageSize: CONVERSATIONS_PAGE_SIZE,
        includeAggregates,
      });
    }

    return sessions;
  },

  /**
   * Carrega mensagens de uma única conversa com paginação (sob demanda).
   * @param userId - ID do usuário
   * @param sessionId - ID da sessão (instanceId-contactJid)
   * @param options - limit: quantidade (padrão 500); before: timestamp em ms para carregar mensagens mais antigas
   * @returns Mensagens em ordem cronológica (mais antigas primeiro) e flag hasMore
   */
  async getMessagesForConversation(
    userId: string,
    sessionId: string,
    options?: { limit?: number; before?: number },
  ): Promise<{ messages: Message[]; hasMore: boolean }> {
    if (!supabase) return { messages: [], hasMore: false };
    const conversationId = await this.getConversationId(userId, sessionId);
    if (!conversationId) return { messages: [], hasMore: false };

    const limit = options?.limit ?? this.MESSAGES_PAGE_SIZE;
    const fetchLimit = limit + 1; // Para saber se há mais

    let query = supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('timestamp', { ascending: false })
      .limit(fetchLimit);

    if (options?.before != null) {
      query = query.lt('timestamp', options.before);
    }

    const { data: rows, error } = await query;

    if (error) {
      console.error('getMessagesForConversation:', error);
      return { messages: [], hasMore: false };
    }

    const raw = (rows || []) as Array<{ message_id: string; sender: string; body: string; timestamp: number; contact_name?: string; media_type?: string }>;
    const hasMore = raw.length === fetchLimit;
    const slice = raw.slice(0, limit);

    const messages: Message[] = slice
      .map((m) => ({
        id: m.message_id,
        sender: m.sender as 'client' | 'agent',
        text: m.body,
        timestamp: new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        contactName: m.contact_name || '',
        rawTimestamp: m.timestamp,
        ...(m.media_type && { mediaType: m.media_type as Message['mediaType'] }),
      }))
      .reverse(); // ordem cronológica (mais antigas primeiro)

    return { messages, hasMore };
  },

  // ==================== MESSAGES ====================

  async saveMessages(userId: string, session: ChatSession, newMessages: Message[]) {
    if (!supabase || newMessages.length === 0) return;

    const instanceId = session.id.substring(0, session.id.lastIndexOf('-'));

    const { data: conv, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('user_id', userId)
      .eq('instance_id', instanceId)
      .eq('contact_jid', session.contactJid || '')
      .maybeSingle();

    if (error || !conv) return;

    const rows = newMessages.map((m) => ({
      conversation_id: conv.id,
      user_id: userId,
      message_id: m.id,
      sender: m.sender,
      body: m.text,
      timestamp: m.rawTimestamp || 0,
      contact_name: m.contactName || '',
      ...(m.mediaType && { media_type: m.mediaType }),
    }));

    await supabase.from('messages').upsert(rows, { onConflict: 'conversation_id,message_id' });
  },

  // ==================== HEATMAPS E ANÁLISES ====================

  /**
   * Obtém o conversation_id a partir de user_id e sessionId (formato instanceId-contactJid).
   */
  async getConversationId(userId: string, sessionId: string): Promise<string | null> {
    if (!supabase) return null;

    const canonicalKommo = /^kommo-kommo:(\d+)$/.exec(sessionId.trim());
    if (canonicalKommo) {
      const { data, error } = await supabase
        .from('conversations')
        .select('id')
        .eq('user_id', userId)
        .eq('instance_id', 'kommo')
        .eq('contact_jid', `kommo:${canonicalKommo[1]}`)
        .maybeSingle();
      if (error || !data) return null;
      return data.id;
    }

    const legacyKommo = /^kommo-(\d+)$/.exec(sessionId.trim());
    if (legacyKommo) {
      const { data, error } = await supabase
        .from('conversations')
        .select('id')
        .eq('user_id', userId)
        .eq('instance_id', 'kommo')
        .eq('contact_jid', `kommo:${legacyKommo[1]}`)
        .maybeSingle();
      if (error || !data) return null;
      return data.id;
    }

    const dash = sessionId.lastIndexOf('-');
    if (dash <= 0) return null;
    const instanceId = sessionId.substring(0, dash);
    const contactJid = sessionId.substring(dash + 1);
    const { data, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('user_id', userId)
      .eq('instance_id', instanceId)
      .eq('contact_jid', contactJid)
      .maybeSingle();
    if (error || !data) return null;
    return data.id;
  },

  async saveHeatmap(userId: string, sessionId: string, heatmap: HeatmapAnalysis, session?: ChatSession): Promise<void> {
    const { persistHeatmapViaApi } = await import('./conversation-metrics-api');
    const sessionMeta = session
      ? {
          contactName: session.contactName,
          lastMessage: session.lastMessage,
          lastMessageTimestamp: session.lastMessageTimestamp,
          profilePicture: session.profilePicture ?? null,
          markedAsSale: session.markedAsSale,
          customPrompt: session.customPrompt ?? null,
        }
      : undefined;
    const ok = await persistHeatmapViaApi({
      sessionId,
      heatmap: heatmap as unknown as Record<string, unknown>,
      session: sessionMeta,
    });
    if (ok) return;

    if (!supabase) return;
    const conversationId = await this.getConversationId(userId, sessionId);
    if (!conversationId) {
      console.warn('[supabase-persistence] saveHeatmap: conversa não encontrada', sessionId);
      return;
    }
    const { error } = await supabase.from('conversation_heatmaps').insert({
      conversation_id: conversationId,
      user_id: userId,
      payload: heatmap as unknown as Record<string, unknown>,
    });
    if (error) console.warn('[supabase-persistence] saveHeatmap:', error.message);
  },

  async saveAnalysis(userId: string, sessionId: string, entry: AnalysisEntryPayload, session?: ChatSession): Promise<void> {
    const { persistAnalysisViaApi } = await import('./conversation-metrics-api');
    const sessionMeta = session
      ? {
          contactName: session.contactName,
          lastMessage: session.lastMessage,
          lastMessageTimestamp: session.lastMessageTimestamp,
          profilePicture: session.profilePicture ?? null,
          markedAsSale: session.markedAsSale,
          customPrompt: session.customPrompt ?? null,
        }
      : undefined;
    const ok = await persistAnalysisViaApi({
      sessionId,
      analysis: entry as unknown as Record<string, unknown>,
      session: sessionMeta,
    });
    if (ok) return;

    if (!supabase) return;
    const conversationId = await this.getConversationId(userId, sessionId);
    if (!conversationId) {
      console.warn('[supabase-persistence] saveAnalysis: conversa não encontrada', sessionId);
      return;
    }
    const { error } = await supabase.from('conversation_analyses').insert({
      conversation_id: conversationId,
      user_id: userId,
      payload: entry as unknown as Record<string, unknown>,
    });
    if (error) console.warn('[supabase-persistence] saveAnalysis:', error.message);
  },

  // ==================== CHAT COM O COACH ====================

  async saveCoachChatInteraction(params: {
    userId: string;
    userEmail: string;
    sessionId: string;
    leadId?: number | null;
    leadJid?: string | null;
    contactJid?: string | null;
    instanceId: string;
    provider?: 'kommo' | 'whatsapp' | 'other';
    kommoSubdomain?: string | null;
    questionText: string;
    answerText: string;
    idempotencyKey?: string;
    payload?: Record<string, unknown>;
  }): Promise<void> {
    if (!supabase) return;
    const conversationId = await this.getConversationId(params.userId, params.sessionId);
    await supabase.from('coach_chat_interactions').insert({
      user_id: params.userId,
      user_email: params.userEmail || '',
      conversation_id: conversationId,
      lead_id: params.leadId ?? null,
      lead_jid: params.leadJid || null,
      contact_jid: params.contactJid || null,
      instance_id: params.instanceId,
      provider: params.provider || 'other',
      kommo_subdomain: params.kommoSubdomain || null,
      question_text: params.questionText,
      answer_text: params.answerText,
      idempotency_key: params.idempotencyKey || null,
      payload: params.payload || {},
    });
  },

  async getCoachChatInteractionsBySession(
    userId: string,
    sessionId: string,
    options?: {
      limit?: number;
      provider?: 'kommo' | 'whatsapp' | 'other';
      leadId?: number | null;
      instanceId?: string | null;
      contactJid?: string | null;
      leadJid?: string | null;
    },
  ): Promise<CoachChatInteractionRow[]> {
    if (!supabase) return [];
    const limit = Math.max(1, Math.min(options?.limit ?? 20, 200));
    const conversationId = await this.getConversationId(userId, sessionId);
    const baseSelect =
      'id, user_id, user_email, conversation_id, lead_id, lead_jid, contact_jid, instance_id, provider, kommo_subdomain, question_text, answer_text, payload, created_at';

    if (conversationId) {
      const { data, error } = await supabase
        .from('coach_chat_interactions')
        .select(baseSelect)
        .eq('user_id', userId)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data && data.length > 0) {
        return (data as unknown as CoachChatInteractionRow[]).reverse();
      }
    }

    const provider = options?.provider || 'other';
    if (provider === 'kommo' && options?.leadId) {
      const { data, error } = await supabase
        .from('coach_chat_interactions')
        .select(baseSelect)
        .eq('user_id', userId)
        .eq('provider', 'kommo')
        .eq('lead_id', options.leadId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return (data as unknown as CoachChatInteractionRow[]).reverse();
    }

    if (provider === 'whatsapp' && options?.instanceId && options?.contactJid) {
      const { data, error } = await supabase
        .from('coach_chat_interactions')
        .select(baseSelect)
        .eq('user_id', userId)
        .eq('provider', 'whatsapp')
        .eq('instance_id', options.instanceId)
        .eq('contact_jid', options.contactJid)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return (data as unknown as CoachChatInteractionRow[]).reverse();
    }

    return [];
  },

  // ==================== BULK SAVE (debounced from App) ====================

  /** Últimas N mensagens por sessão ao persistir (aumentado para histórico mais completo ao recarregar) */
  MESSAGES_PER_SESSION_SAVE: 500,

  async saveSessions(userId: string, sessions: ChatSession[]) {
    if (!supabase || sessions.length === 0) return;

    for (const session of sessions) {
      await this.upsertConversation(userId, session);

      const lastN = session.messages.slice(-this.MESSAGES_PER_SESSION_SAVE);
      if (lastN.length > 0) {
        await this.saveMessages(userId, session, lastN);
      }
    }
  },

  // ==================== CRITERIA ====================

  /**
   * Salva apenas a seleção de frameworks (antes do questionário no onboarding).
   */
  async saveFrameworkSelections(
    userId: string,
    instanceId: string | null | undefined,
    frameworkIds: string[],
  ): Promise<void> {
    if (!supabase) return;
    const inst = normalizeCriteriaInstanceId(instanceId);
    const unique = [...new Set(frameworkIds.filter((id) => typeof id === 'string' && id.trim()))];
    await supabase.from('customer_framework_selections').delete().eq('workspace_id', userId).eq('instance_id', inst);
    const now = new Date().toISOString();
    for (const fid of unique) {
      await supabase.from('customer_framework_selections').insert({
        workspace_id: userId,
        instance_id: inst,
        framework_id: fid,
        created_at: now,
        updated_at: now,
      });
    }
  },

  /**
   * Salva respostas do onboarding em `customer_question_answers` + `customer_framework_selections`.
   * `instanceId` vazio/null = critério global (`instance_id` '' na BD).
   */
  async saveCriteriaAnswers(
    userId: string,
    instanceId: string | null | undefined,
    answers: CriteriaOnboardingAnswers,
    mode: OnboardingMode,
    frameworkId?: string | null,
  ): Promise<void> {
    if (!supabase) return;
    const inst = normalizeCriteriaInstanceId(instanceId);
    const pool = await loadResolutionPool();

    const selectedFw = [
      ...(answers.selectedFrameworkIds ?? []),
      ...(frameworkId ? [frameworkId] : []),
    ].filter((id, i, a) => typeof id === 'string' && id.length > 0 && a.indexOf(id) === i);

    await supabase.from('customer_question_answers').delete().eq('workspace_id', userId).eq('instance_id', inst);
    await supabase.from('customer_framework_selections').delete().eq('workspace_id', userId).eq('instance_id', inst);

    const now = new Date().toISOString();
    const insertRows: Array<Record<string, unknown>> = [];

    for (const bloco of BLOCO_IDS) {
      const block = answers[bloco] as Record<string, unknown> | undefined;
      if (!block || typeof block !== 'object') continue;
      for (const [answerKey, value] of Object.entries(block)) {
        if (value === undefined) continue;
        const qid = pickQuestionIdForAnswer(pool, mode, bloco, answerKey, selectedFw);
        if (!qid) continue;
        const { answer_text, answer_json } = serializeAnswerValue(value);
        insertRows.push({
          workspace_id: userId,
          instance_id: inst,
          question_id: qid,
          bloco,
          answer_key: answerKey,
          answer_text,
          answer_json,
          answered_at: now,
          created_at: now,
          updated_at: now,
        });
      }
    }

    if (insertRows.length > 0) {
      await supabase.from('customer_question_answers').insert(insertRows);
    }

    for (const fid of answers.selectedFrameworkIds ?? []) {
      if (typeof fid !== 'string' || !fid.trim()) continue;
      await supabase.from('customer_framework_selections').insert({
        workspace_id: userId,
        instance_id: inst,
        framework_id: fid,
        created_at: now,
        updated_at: now,
      });
    }

    await mergePlaybookOnboardingMode(userId, inst, mode);
  },

  /**
   * Reconstrói `CriteriaOnboardingAnswers` a partir de `customer_question_answers` + seleções.
   */
  async getCriteriaAnswers(
    userId: string,
    instanceId?: string | null,
  ): Promise<{
    answers: CriteriaOnboardingAnswers;
    onboarding_mode: OnboardingMode;
    framework_id: string | null;
  } | null> {
    if (!supabase) return null;
    const inst = normalizeCriteriaInstanceId(instanceId);

    const frameworkIds = await loadFrameworkSelectionsForScope(userId, inst);

    const { data: scopedAnsRows, error: scopedAnsErr } = await supabase
      .from('customer_question_answers')
      .select('bloco, answer_key, answer_text, answer_json')
      .eq('workspace_id', userId)
      .eq('instance_id', inst);

    if (scopedAnsErr) return null;

    let answers: CriteriaOnboardingAnswers | null = null;
    let onboarding_mode: OnboardingMode = 'full';
    let framework_id: string | null = null;

    if (scopedAnsRows?.length) {
      answers = answersFromRows(scopedAnsRows as Array<Record<string, unknown>>);
    } else {
      const { data: workspaceAnsRows } = await supabase
        .from('customer_question_answers')
        .select('bloco, answer_key, answer_text, answer_json, instance_id, updated_at')
        .eq('workspace_id', userId)
        .order('updated_at', { ascending: false });

      if (workspaceAnsRows?.length) {
        const mergedByKey = new Map<string, Record<string, unknown>>();
        for (const row of workspaceAnsRows as Array<Record<string, unknown>>) {
          const bloco = String(row.bloco ?? '');
          const answerKey = String(row.answer_key ?? '');
          const mapKey = `${bloco}:${answerKey}`;
          if (!mergedByKey.has(mapKey)) {
            mergedByKey.set(mapKey, row);
          }
        }
        answers = answersFromRows([...mergedByKey.values()]);
      } else {
        const { data: legacyRows } = await supabase
          .from('criteria_answers')
          .select('answers, onboarding_mode, framework_id')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(1);

        const legacy = legacyRows?.[0] as
          | {
              answers?: CriteriaOnboardingAnswers;
              onboarding_mode?: OnboardingMode;
              framework_id?: string | null;
            }
          | undefined;

        if (legacy?.answers && typeof legacy.answers === 'object') {
          answers = legacy.answers;
          if (legacy.onboarding_mode === 'quick' || legacy.onboarding_mode === 'full') {
            onboarding_mode = legacy.onboarding_mode;
          }
          framework_id =
            typeof legacy.framework_id === 'string' && legacy.framework_id.trim()
              ? legacy.framework_id.trim()
              : null;
        }
      }
    }

    if (!answers && frameworkIds.length === 0) {
      return null;
    }

    if (!answers) {
      answers = {};
    }

    if (frameworkIds.length > 0) {
      answers.selectedFrameworkIds = frameworkIds;
    } else if (
      Array.isArray(answers.selectedFrameworkIds) &&
      answers.selectedFrameworkIds.length > 0
    ) {
      // mantém ids já presentes no JSON legado
    } else if (framework_id) {
      answers.selectedFrameworkIds = [framework_id];
    }

    const { data: pbRows } = await supabase
      .from('analysis_playbooks')
      .select('prompt_context')
      .eq('workspace_id', userId)
      .eq('instance_id', inst)
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const pc = pbRows?.[0]?.prompt_context as Record<string, unknown> | undefined;
    if (pc?.onboarding_mode === 'quick' || pc?.onboarding_mode === 'full') {
      onboarding_mode = pc.onboarding_mode as OnboardingMode;
    }

    const resolvedFrameworkId =
      answers.selectedFrameworkIds?.[0] ?? framework_id ?? null;

    return {
      answers,
      onboarding_mode,
      framework_id: resolvedFrameworkId,
    };
  },

  /**
   * Frameworks selecionados no workspace (independente da instância).
   * Útil para reaproveitar configuração ao alternar canal ativo (Kommo/WhatsApp).
   */
  async getWorkspaceFrameworkSelections(userId: string): Promise<string[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('customer_framework_selections')
      .select('framework_id')
      .eq('workspace_id', userId);
    if (error || !data) return [];
    const ids = (data as Array<{ framework_id?: string }>)
      .map((r) => r.framework_id)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    return [...new Set(ids)];
  },

  /**
   * Qualquer configuração mínima (framework, pergunta, instância ou playbook).
   * Se true, o onboarding forçado não deve aparecer no login.
   */
  async hasAnyOnboardingProgress(
    userId: string,
    hints?: {
      savedInstances?: Array<{ instance_id?: string; status?: string }>;
      kommoRow?: { status?: string; webhook_url?: string } | null;
      activeConnections?: Array<{ status?: string }>;
    },
  ): Promise<boolean> {
    const [hasQuestionnaire, hasPlaybook] = await Promise.all([
      this.hasCompletedQuestionnaire(userId),
      this.hasPlaybookCriteria(userId),
    ]);
    if (hasQuestionnaire || hasPlaybook) return true;

    const instances =
      hints?.savedInstances ?? (await this.getInstances(userId));
    if ((instances?.length ?? 0) > 0) return true;

    if (hints?.activeConnections?.some(
      (c) => c.status === 'active' || c.status === 'connecting' || c.status === 'connected',
    )) {
      return true;
    }

    const kommo = hints?.kommoRow ?? (await this.getKommoWebhook(userId));
    if (isKommoWebhookRowActive(kommo)) return true;

    return false;
  },

  /**
   * Utilizador já respondeu questionário (frameworks / universais / exclusivas).
   */
  async hasCompletedQuestionnaire(userId: string): Promise<boolean> {
    if (!supabase) return false;

    const fwRes = await supabase
      .from('customer_framework_selections')
      .select('id')
      .eq('workspace_id', userId)
      .limit(1);
    if ((fwRes.data?.length ?? 0) > 0) return true;

    const cqaRes = await supabase
      .from('customer_question_answers')
      .select('id')
      .eq('workspace_id', userId)
      .limit(1);
    if ((cqaRes.data?.length ?? 0) > 0) return true;

    const legacyRes = await supabase
      .from('criteria_answers')
      .select('id')
      .eq('user_id', userId)
      .limit(1);
    return (legacyRes.data?.length ?? 0) > 0;
  },

  /**
   * Playbook / pilares Heat Map já configurados.
   */
  async hasPlaybookCriteria(userId: string): Promise<boolean> {
    if (!supabase) return false;

    const pbRes = await supabase
      .from('analysis_playbooks')
      .select('compiled_prompt, prompt_context')
      .eq('workspace_id', userId)
      .limit(1);
    const pb = pbRes.data?.[0] as
      | { compiled_prompt?: string; prompt_context?: unknown }
      | undefined;
    const pc = pb?.prompt_context as Record<string, unknown> | undefined;
    return Boolean(
      pb &&
        ((typeof pb.compiled_prompt === 'string' &&
          pb.compiled_prompt.trim().length > 0) ||
          (typeof pc?.estrutura === 'string' && pc.estrutura.trim().length > 0) ||
          (typeof pc?.rapport === 'string' && pc.rapport.trim().length > 0)),
    );
  },

  /**
   * Utilizador já configurou playbook ou completou onboarding legado.
   */
  async hasSavedCriteria(userId: string): Promise<boolean> {
    const [hasQuestionnaire, hasPlaybook] = await Promise.all([
      this.hasCompletedQuestionnaire(userId),
      this.hasPlaybookCriteria(userId),
    ]);
    return hasQuestionnaire || hasPlaybook;
  },

  /**
   * Critérios por instância (mesmo texto global do playbook activo).
   */
  async getCriteria(userId: string): Promise<Map<string, CriteriaConfig>> {
    if (!supabase) return new Map();
    const { data, error } = await supabase
      .from('analysis_playbooks')
      .select('*')
      .eq('workspace_id', userId)
      .eq('instance_id', PLAYBOOK_GLOBAL_INSTANCE_ID)
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = data?.[0];
    if (error || !row) return new Map();

    const pc =
      row.prompt_context && typeof row.prompt_context === 'object' && !Array.isArray(row.prompt_context)
        ? (row.prompt_context as Record<string, unknown>)
        : {};

    const frameworkText =
      (typeof pc.prompt_framework === 'string' && pc.prompt_framework) ||
      (typeof pc.spiced === 'string' && pc.spiced) ||
      '';

    const config: CriteriaConfig = {
      estrutura: typeof pc.estrutura === 'string' ? pc.estrutura : '',
      spiced: frameworkText,
      solucao: typeof pc.solucao === 'string' ? pc.solucao : '',
      objeções: typeof pc.objecoes === 'string' ? pc.objecoes : '',
      rapport: typeof pc.rapport === 'string' ? pc.rapport : '',
    };

    const instances = await this.getInstances(userId);
    const map = new Map<string, CriteriaConfig>();
    for (const inst of instances) {
      map.set(inst.instance_id, config);
    }

    const kommoRow = await this.getKommoWebhook(userId);
    const hasKommo = isKommoWebhookRowActive(kommoRow);
    if (hasKommo) {
      map.set(KOMMO_CHANNEL_INSTANCE_ID, config);
    }

    return map;
  },

  // ==================== IDEAL SCRIPT (vendas fechadas) ====================

  async saveIdealScript(
    userId: string,
    instanceId: string | null | undefined,
    script: SalesScript,
  ): Promise<void> {
    if (!supabase) return;
    await supabase.from('ideal_scripts').upsert({
      user_id: userId,
      instance_id: instanceId ?? null,
      payload: script as unknown as Record<string, unknown>,
    }, { onConflict: 'user_id,instance_id' });
  },

  async getIdealScript(
    userId: string,
    instanceId?: string | null,
  ): Promise<SalesScript | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('ideal_scripts')
      .select('payload')
      .eq('user_id', userId)
      .is('instance_id', instanceId ?? null)
      .maybeSingle();
    if (error || !data?.payload) return null;
    return data.payload as SalesScript;
  },
};
