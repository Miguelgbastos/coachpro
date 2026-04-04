import { supabase } from '../lib/supabase';
import { ChatSession, Message, CriteriaConfig, HeatmapAnalysis, SalesScript } from '../../types';
import type { CriteriaOnboardingAnswers, OnboardingMode } from '../../components/criteria-onboarding/types';

export type AnalysisEntryPayload = {
  id: string;
  timestamp: string;
  promptUsed: string;
  result: { score: number; strengths: string[]; improvements: string[]; coachingTips: string };
};

export const supabasePersistence = {
  // ==================== INSTANCES ====================

  async saveInstance(userId: string, instanceId: string, name: string, phoneNumber?: string) {
    if (!supabase) return;
    await supabase.from('instances').upsert({
      user_id: userId,
      instance_id: instanceId,
      name,
      status: 'connected',
      phone_number: phoneNumber || null,
      connected_at: new Date().toISOString(),
    }, { onConflict: 'user_id,instance_id' });
  },

  async removeInstance(userId: string, instanceId: string) {
    if (!supabase) return;
    await supabase.from('instances').delete()
      .eq('user_id', userId)
      .eq('instance_id', instanceId);
  },

  async removeAllInstances(userId: string) {
    if (!supabase) return;
    await supabase.from('instances').delete().eq('user_id', userId);
  },

  async getInstances(userId: string) {
    if (!supabase) return [];
    const { data } = await supabase.from('instances').select('*').eq('user_id', userId);
    return data || [];
  },

  // ==================== CONVERSATIONS ====================

  async upsertConversation(userId: string, session: ChatSession) {
    if (!supabase) return;
    const instanceId = session.id.substring(0, session.id.lastIndexOf('-'));
    await supabase.from('conversations').upsert({
      user_id: userId,
      instance_id: instanceId,
      contact_jid: session.contactJid || '',
      contact_name: session.contactName,
      last_message: session.lastMessage,
      last_message_timestamp: session.lastMessageTimestamp || 0,
      profile_picture: session.profilePicture || null,
      marked_as_sale: session.markedAsSale || false,
      custom_prompt: session.customPrompt || null,
    }, { onConflict: 'user_id,instance_id,contact_jid' });
  },

  /** Tamanho da página ao carregar mensagens sob demanda (paginação) */
  MESSAGES_PAGE_SIZE: 500,

  /**
   * Lista conversas sem carregar mensagens (apenas metadados + heatmaps e análises).
   * As mensagens são carregadas sob demanda ao abrir cada conversa via getMessagesForConversation.
   */
  async getConversations(userId: string): Promise<ChatSession[]> {
    if (!supabase) return [];
    const { data: convs } = await supabase
      .from('conversations')
      .select('*')
      .eq('user_id', userId)
      .order('last_message_timestamp', { ascending: false })
      .limit(200);

    if (!convs || convs.length === 0) return [];

    const convIds = convs.map((c: { id: string }) => c.id);

    // Carregar apenas heatmaps e análises em massa (mensagens não vêm mais aqui)
    const [heatmapsRes, analysesRes] = await Promise.all([
      supabase
        .from('conversation_heatmaps')
        .select('id, conversation_id, payload, created_at')
        .in('conversation_id', convIds)
        .order('created_at', { ascending: false }),
      supabase
        .from('conversation_analyses')
        .select('id, conversation_id, payload, created_at')
        .in('conversation_id', convIds)
        .order('created_at', { ascending: false }),
    ]);

    const allHeatmaps = (heatmapsRes.data || []) as Array<{ id: string; conversation_id: string; payload: HeatmapAnalysis; created_at: string }>;
    const allAnalyses = (analysesRes.data || []) as Array<{ id: string; conversation_id: string; payload: any; created_at: string }>;

    const heatmapsByConv: Record<string, Array<{ id: string; timestamp: string; analysis: HeatmapAnalysis; created_at?: string }>> = {};
    const analysesByConv: Record<string, Array<{ id: string; timestamp: string; promptUsed: string; result: any; created_at?: string }>> = {};

    for (const h of allHeatmaps) {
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

    for (const a of allAnalyses) {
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

    const sessions: ChatSession[] = convs.map((conv: any) => ({
      id: `${conv.instance_id}-${conv.contact_jid}`,
      contactName: conv.contact_name,
      lastMessage: conv.last_message || '',
      timestamp: conv.last_message_timestamp
        ? new Date(conv.last_message_timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : '',
      lastMessageTimestamp: conv.last_message_timestamp || 0,
      messages: [], // Carregado sob demanda ao abrir a conversa (getMessagesForConversation)
      analysisHistory: analysesByConv[conv.id] || [],
      heatmapHistory: heatmapsByConv[conv.id] || [],
      contactJid: conv.contact_jid,
      profilePicture: conv.profile_picture,
      markedAsSale: conv.marked_as_sale || false,
      customPrompt: conv.custom_prompt || undefined,
    }));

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

  async deleteConversationsByInstance(userId: string, instanceId: string) {
    if (!supabase) return;
    await supabase.from('conversations').delete()
      .eq('user_id', userId)
      .eq('instance_id', instanceId);
  },

  async deleteAllConversations(userId: string) {
    if (!supabase) return;
    await supabase.from('conversations').delete().eq('user_id', userId);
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

  async saveHeatmap(userId: string, sessionId: string, heatmap: HeatmapAnalysis): Promise<void> {
    if (!supabase) return;
    const conversationId = await this.getConversationId(userId, sessionId);
    if (!conversationId) return;
    await supabase.from('conversation_heatmaps').insert({
      conversation_id: conversationId,
      user_id: userId,
      payload: heatmap as unknown as Record<string, unknown>,
    });
  },

  async saveAnalysis(userId: string, sessionId: string, entry: AnalysisEntryPayload): Promise<void> {
    if (!supabase) return;
    const conversationId = await this.getConversationId(userId, sessionId);
    if (!conversationId) return;
    await supabase.from('conversation_analyses').insert({
      conversation_id: conversationId,
      user_id: userId,
      payload: entry as unknown as Record<string, unknown>,
    });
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
   * Salva respostas do onboarding de critérios (24 perguntas em 5 blocos).
   * instanceId opcional: se null/undefined, salva como critério global do usuário.
   */
  async saveCriteriaAnswers(
    userId: string,
    instanceId: string | null | undefined,
    answers: CriteriaOnboardingAnswers,
    mode: OnboardingMode,
    frameworkId?: string | null,
  ): Promise<void> {
    if (!supabase) return;
    const row: Record<string, unknown> = {
      user_id: userId,
      instance_id: instanceId ?? null,
      answers: answers as unknown as Record<string, unknown>,
      onboarding_mode: mode,
    };
    if (frameworkId !== undefined) {
      row.framework_id = frameworkId;
    }
    await supabase.from('criteria_answers').upsert(row, { onConflict: 'user_id,instance_id' });
  },

  /**
   * Retorna respostas salvas do onboarding de critérios.
   * Se instanceId for passado, busca por (userId, instanceId); senão busca por (userId, null).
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
    const { data, error } = await supabase
      .from('criteria_answers')
      .select('answers, onboarding_mode, framework_id')
      .eq('user_id', userId)
      .is('instance_id', instanceId ?? null)
      .maybeSingle();

    if (error || !data) return null;
    const fid = (data as { framework_id?: string | null }).framework_id;
    return {
      answers: (data.answers as CriteriaOnboardingAnswers) ?? {},
      onboarding_mode: (data.onboarding_mode as OnboardingMode) ?? 'full',
      framework_id: typeof fid === 'string' ? fid : null,
    };
  },

  /**
   * Verifica se o usuário já tem critérios e prompt salvos (tabela prompts) ou respostas do onboarding (criteria_answers).
   * Se tiver, pode pular a tela "Configurar Critérios de Avaliação".
   */
  async hasSavedCriteria(userId: string): Promise<boolean> {
    if (!supabase) return false;
    const [promptsRes, criteriaRes] = await Promise.all([
      supabase
        .from('prompts')
        .select('estrutura, generated_prompt')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(1),
      supabase.from('criteria_answers').select('id').eq('user_id', userId).limit(1),
    ]);
    const promptRow = promptsRes.data?.[0] as { estrutura?: string; generated_prompt?: string } | undefined;
    const hasPrompt =
      promptRow &&
      typeof promptRow.estrutura === 'string' &&
      promptRow.estrutura.trim().length > 0 &&
      typeof promptRow.generated_prompt === 'string' &&
      promptRow.generated_prompt.trim().length > 0;
    const hasCriteriaAnswers = (criteriaRes.data?.length ?? 0) > 0;
    return hasPrompt || hasCriteriaAnswers;
  },

  /**
   * Retorna critérios salvos por usuário (prompts) mapeados por instância.
   */
  async getCriteria(userId: string): Promise<Map<string, CriteriaConfig>> {
    if (!supabase) return new Map();
    const { data, error } = await supabase
      .from('prompts')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = data?.[0];
    if (error || !row) return new Map();

    const r = row as Record<string, unknown>;
    const frameworkText =
      (typeof r.spiced === 'string' && r.spiced) ||
      (typeof r.prompt_framework === 'string' && r.prompt_framework) ||
      '';

    const config: CriteriaConfig = {
      estrutura: typeof row.estrutura === 'string' ? row.estrutura : '',
      spiced: frameworkText,
      solucao: typeof row.solucao === 'string' ? row.solucao : '',
      objeções: typeof (row as { objecoes?: string }).objecoes === 'string' ? (row as { objecoes: string }).objecoes : '',
      rapport: typeof row.rapport === 'string' ? row.rapport : '',
    };

    const instances = await this.getInstances(userId);
    const map = new Map<string, CriteriaConfig>();
    for (const inst of instances) {
      map.set(inst.instance_id, config);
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
