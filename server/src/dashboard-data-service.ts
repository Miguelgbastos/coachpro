import { supabaseAdmin } from "./supabase-admin.js";
import {
  loadUsageMetricsForUser,
  type UsageBySource,
} from "./conversation-metrics-service.js";
import {
  heatmapFromUsageSummary,
  recoverHeatmapsFromKommoNotes,
} from "./kommo-heatmap-recovery.js";

const KOMMO_SYNC_COMPLETE_JID = "kommo:__sync_complete__";
const PAGE_SIZE = 1000;

export type HeatmapAverage = {
  estrutura: number;
  spiced: number;
  solucao: number;
  objeções: number;
  rapport: number;
  nota_final: number;
};

export type DashboardSummary = {
  totalSessions: number;
  totalAnalyses: number;
  totalHeatmaps: number;
  analysesUsedThisMonth: number;
  sessionsBySource: Record<string, number>;
  usageBySource: Record<string, UsageBySource>;
  averageHeatmapBySource: Record<string, HeatmapAverage>;
  overallAverageHeatmap: number | null;
};

export type DashboardDataPayload = {
  userId: string;
  sessions: Array<Record<string, unknown>>;
  connections: Array<Record<string, unknown>>;
  hasKommoWebhook: boolean;
  summary: DashboardSummary;
};

type ConversationRow = {
  id: string;
  instance_id: string;
  contact_jid: string;
  contact_name: string | null;
  last_message: string | null;
  last_message_timestamp: number | null;
  profile_picture: string | null;
  marked_as_sale: boolean | null;
  custom_prompt: string | null;
};

type HeatmapRow = {
  id: string;
  conversation_id: string;
  payload: Record<string, unknown>;
  created_at: string | null;
};

type AnalysisRow = {
  id: string;
  conversation_id: string;
  payload: Record<string, unknown>;
  created_at: string | null;
};

type InstanceRow = {
  instance_id: string;
  name: string | null;
  status: string | null;
  connected_at: string | null;
  phone_number: string | null;
};

type SessionPayload = {
  id: string;
  contactName: string;
  lastMessage: string;
  timestamp: string;
  lastMessageTimestamp: number;
  messages: Array<Record<string, unknown>>;
  analysisHistory: Array<Record<string, unknown>>;
  heatmapHistory: Array<Record<string, unknown>>;
  contactJid: string;
  profilePicture?: string;
  markedAsSale: boolean;
  customPrompt?: string;
};

const fetchAllRows = async <T>(
  fetchPage: (
    from: number,
    to: number,
  ) => Promise<{ data: T[] | null; error: unknown }>,
): Promise<T[]> => {
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    if (page.length === 0) break;
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
};

const toPtTime = (timestampMs: number): string => {
  try {
    return new Date(timestampMs).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const normalizeConnectionStatus = (
  status: string | null | undefined,
): "active" | "inactive" | "connecting" => {
  const value = String(status || "").trim().toLowerCase();
  if (value === "connecting") return "connecting";
  if (value === "connected" || value === "active") return "active";
  return "inactive";
};

const canonicalSessionId = (session: {
  id?: string;
  contactJid?: string;
}): string => {
  const match = /^kommo:(\d+)$/.exec(String(session.contactJid || ""));
  if (match) return `kommo-kommo:${match[1]}`;
  return String(session.id || "");
};

const mergeSessionsLikeApp = (
  sessions: SessionPayload[],
): SessionPayload[] => {
  const map = new Map<string, SessionPayload>();

  const upsert = (row: SessionPayload) => {
    const key = canonicalSessionId({
      id: String(row.id || ""),
      contactJid: String(row.contactJid || ""),
    });
    if (!key) return;

    const normalized = { ...row, id: key };
    const existing = map.get(key);
    if (!existing) {
      map.set(key, normalized);
      return;
    }

    const mergedAnalyses: Array<Record<string, unknown>> = [];
    const seenA = new Set<string>();
    for (const a of [
      ...(existing.analysisHistory || []),
      ...(normalized.analysisHistory || []),
    ]) {
      const id = String(a.id || "");
      if (!id || seenA.has(id)) continue;
      seenA.add(id);
      mergedAnalyses.push(a);
    }

    const mergedHeatmaps: Array<Record<string, unknown>> = [];
    const seenH = new Set<string>();
    for (const h of [
      ...(existing.heatmapHistory || []),
      ...(normalized.heatmapHistory || []),
    ]) {
      const id = String(h.id || "");
      if (!id || seenH.has(id)) continue;
      seenH.add(id);
      mergedHeatmaps.push(h);
    }

    const existingTs = Number(existing.lastMessageTimestamp || 0) || 0;
    const incomingTs = Number(normalized.lastMessageTimestamp || 0) || 0;
    const newer = incomingTs >= existingTs;

    map.set(key, {
      ...existing,
      ...normalized,
      id: key,
      analysisHistory: mergedAnalyses.slice(0, 50),
      heatmapHistory: mergedHeatmaps.slice(0, 20),
      lastMessageTimestamp: Math.max(existingTs, incomingTs),
      contactName: String(normalized.contactName || existing.contactName || ""),
      lastMessage: newer
        ? String(normalized.lastMessage || "")
        : String(existing.lastMessage || ""),
      timestamp: newer
        ? String(normalized.timestamp || "")
        : String(existing.timestamp || ""),
    });
  };

  for (const s of sessions) upsert(s);

  return Array.from(map.values()).sort(
    (a, b) =>
      (Number(b.lastMessageTimestamp || 0) || 0) -
      (Number(a.lastMessageTimestamp || 0) || 0),
  );
};

const countConversationsForUser = async (
  userId: string,
  instanceId?: string,
): Promise<number> => {
  if (!supabaseAdmin) return 0;
  let query = supabaseAdmin
    .from("conversations")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .neq("contact_jid", KOMMO_SYNC_COMPLETE_JID);
  if (instanceId) query = query.eq("instance_id", instanceId);
  const { count, error } = await query;
  if (error) {
    console.warn("[dashboard-data] count:", error.message);
    return 0;
  }
  return typeof count === "number" ? count : 0;
};

const extractLeadIdFromPayload = (
  payload: Record<string, unknown> | null | undefined,
): string | null => {
  if (!payload) return null;
  const kommo = payload.kommo_analysis as Record<string, unknown> | undefined;
  if (kommo?.lead_id != null) {
    const n = String(kommo.lead_id).replace(/\D/g, "");
    if (n) return n;
  }
  if (payload.lead_id != null) {
    const n = String(payload.lead_id).replace(/\D/g, "");
    if (n) return n;
  }
  const m = String(payload.id || "").match(/(\d{5,})/);
  return m ? m[1] : null;
};

const loadConversationsByIds = async (
  userId: string,
  ids: string[],
): Promise<Map<string, ConversationRow>> => {
  const map = new Map<string, ConversationRow>();
  if (!supabaseAdmin || ids.length === 0) return map;
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await supabaseAdmin
      .from("conversations")
      .select(
        "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp, profile_picture, marked_as_sale, custom_prompt",
      )
      .eq("user_id", userId)
      .in("id", chunk);
    if (error) continue;
    for (const row of (data || []) as ConversationRow[]) {
      if (row.contact_jid === KOMMO_SYNC_COMPLETE_JID) continue;
      map.set(row.id, row);
    }
  }
  return map;
};

const loadConversationByKommoLead = async (
  userId: string,
  leadId: string,
): Promise<ConversationRow | null> => {
  if (!supabaseAdmin || !leadId) return null;
  const { data, error } = await supabaseAdmin
    .from("conversations")
    .select(
      "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp, profile_picture, marked_as_sale, custom_prompt",
    )
    .eq("user_id", userId)
    .eq("instance_id", "kommo")
    .eq("contact_jid", `kommo:${leadId}`)
    .maybeSingle();
  if (error || !data) return null;
  return data as ConversationRow;
};

const syntheticKommoConversation = (leadId: string): ConversationRow => ({
  id: `synthetic-kommo-${leadId}`,
  instance_id: "kommo",
  contact_jid: `kommo:${leadId}`,
  contact_name: `Lead #${leadId}`,
  last_message: "",
  last_message_timestamp: 0,
  profile_picture: null,
  marked_as_sale: false,
  custom_prompt: null,
});

const resolveConversationForMetric = async (
  userId: string,
  conversationId: string,
  payload: Record<string, unknown> | null | undefined,
  convCache: Map<string, ConversationRow>,
): Promise<ConversationRow | null> => {
  const cached = convCache.get(conversationId);
  if (cached) return cached;

  const leadId = extractLeadIdFromPayload(payload);
  if (leadId) {
    const byJid = await loadConversationByKommoLead(userId, leadId);
    if (byJid) {
      convCache.set(byJid.id, byJid);
      return byJid;
    }
    const synthetic = syntheticKommoConversation(leadId);
    convCache.set(synthetic.id, synthetic);
    return synthetic;
  }

  if (!supabaseAdmin) return null;
  const { data } = await supabaseAdmin
    .from("conversations")
    .select(
      "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp, profile_picture, marked_as_sale, custom_prompt",
    )
    .eq("user_id", userId)
    .eq("id", conversationId)
    .maybeSingle();
  if (data && (data as ConversationRow).contact_jid !== KOMMO_SYNC_COMPLETE_JID) {
    const row = data as ConversationRow;
    convCache.set(row.id, row);
    return row;
  }
  return null;
};

const convToSessionPayload = (
  conv: ConversationRow,
  analysesByConversation: Record<string, Array<Record<string, unknown>>>,
  heatmapsByConversation: Record<string, Array<Record<string, unknown>>>,
): SessionPayload => {
  const timestampMs = Number(conv.last_message_timestamp || 0) || 0;
  const canonicalId =
    conv.instance_id === "kommo" && /^kommo:\d+$/i.test(conv.contact_jid)
      ? `kommo-kommo:${conv.contact_jid.replace(/^kommo:/i, "")}`
      : `${conv.instance_id}-${conv.contact_jid}`;

  return {
    id: canonicalId,
    contactName: conv.contact_name || "",
    lastMessage: conv.last_message || "",
    timestamp: timestampMs ? toPtTime(timestampMs) : "",
    lastMessageTimestamp: timestampMs,
    messages: [],
    analysisHistory: analysesByConversation[conv.id] || [],
    heatmapHistory: heatmapsByConversation[conv.id] || [],
    contactJid: conv.contact_jid || "",
    profilePicture: conv.profile_picture || undefined,
    markedAsSale: Boolean(conv.marked_as_sale),
    customPrompt: conv.custom_prompt || undefined,
  };
};

const computeHeatmapAverage = (
  payloads: Array<Record<string, unknown>>,
): HeatmapAverage | null => {
  if (payloads.length === 0) return null;
  const getObjeçõesNota = (h: Record<string, unknown>) => {
    const analise = (h.analise || {}) as Record<
      string,
      { nota?: number } | undefined
    >;
    return Number(analise.objeções?.nota ?? analise.objecoes?.nota ?? 0) || 0;
  };
  const initial: HeatmapAverage = {
    estrutura: 0,
    spiced: 0,
    solucao: 0,
    objeções: 0,
    rapport: 0,
    nota_final: 0,
  };
  const totals = payloads.reduce<HeatmapAverage>((acc, h) => {
    const analise = (h.analise || {}) as Record<
      string,
      { nota?: number } | undefined
    >;
    return {
      estrutura:
        acc.estrutura + (Number(analise.estrutura?.nota ?? 0) || 0),
      spiced: acc.spiced + (Number(analise.spiced?.nota ?? 0) || 0),
      solucao: acc.solucao + (Number(analise.solucao?.nota ?? 0) || 0),
      objeções: acc.objeções + getObjeçõesNota(h),
      rapport: acc.rapport + (Number(analise.rapport?.nota ?? 0) || 0),
      nota_final: acc.nota_final + (Number(h.nota_final ?? 0) || 0),
    };
  }, initial);
  const n = payloads.length;
  return {
    estrutura: totals.estrutura / n,
    spiced: totals.spiced / n,
    solucao: totals.solucao / n,
    objeções: totals.objeções / n,
    rapport: totals.rapport / n,
    nota_final: totals.nota_final / n,
  };
};

const loadUsageHeatmapSummaries = async (
  userId: string,
): Promise<Array<{ instanceId: string; payload: Record<string, unknown> }>> => {
  if (!supabaseAdmin) return [];
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("usage_events")
    .select("instance_id, metadata")
    .eq("user_id", userId)
    .eq("source", "app_heatmap");
  const rows: Array<{ instanceId: string; payload: Record<string, unknown> }> =
    [];
  for (const event of data || []) {
    const metadata = (event.metadata || {}) as Record<string, unknown>;
    const summary = metadata.heatmap_summary as Record<string, unknown> | undefined;
    if (!summary) continue;
    const payload = heatmapFromUsageSummary(summary);
    if (!payload) continue;
    rows.push({
      instanceId: String(event.instance_id || "kommo"),
      payload,
    });
  }
  return rows;
};

export async function buildDashboardDataForUser(
  userId: string,
): Promise<DashboardDataPayload> {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const [totalSessions, kommoSessionCount, usageMetrics] = await Promise.all([
    countConversationsForUser(userId),
    countConversationsForUser(userId, "kommo"),
    loadUsageMetricsForUser(userId),
  ]);

  if (usageMetrics.totalHeatmaps > 0) {
    try {
      await recoverHeatmapsFromKommoNotes(userId);
    } catch (err) {
      console.warn("[dashboard-data] kommo heatmap recovery:", err);
    }
  }

  let heatmaps: HeatmapRow[] = [];
  let analyses: AnalysisRow[] = [];
  try {
    [heatmaps, analyses] = await Promise.all([
      fetchAllRows<HeatmapRow>(async (from, to) =>
        supabaseAdmin!
          .from("conversation_heatmaps")
          .select("id, conversation_id, payload, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .range(from, to),
      ),
      fetchAllRows<AnalysisRow>(async (from, to) =>
        supabaseAdmin!
          .from("conversation_analyses")
          .select("id, conversation_id, payload, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .range(from, to),
      ),
    ]);
  } catch (err) {
    console.warn("[dashboard-data] heatmaps/analyses:", err);
  }

  const usageHeatmapSummaries = await loadUsageHeatmapSummaries(userId);

  const metricConvIds = [
    ...new Set([
      ...heatmaps.map((h) => h.conversation_id),
      ...analyses.map((a) => a.conversation_id),
    ]),
  ].filter(Boolean);

  const convCache = await loadConversationsByIds(userId, metricConvIds);
  const heatmapsByConversation: Record<string, Array<Record<string, unknown>>> =
    {};
  const analysesByConversation: Record<string, Array<Record<string, unknown>>> =
    {};

  for (const h of heatmaps) {
    const conv =
      convCache.get(h.conversation_id) ??
      (await resolveConversationForMetric(
        userId,
        h.conversation_id,
        h.payload,
        convCache,
      ));
    const targetId = conv?.id ?? h.conversation_id;
    if (!heatmapsByConversation[targetId]) heatmapsByConversation[targetId] = [];
    heatmapsByConversation[targetId].push({
      id: h.id,
      timestamp: h.created_at
        ? new Date(h.created_at).toLocaleString("pt-BR")
        : "",
      analysis: h.payload || {},
      created_at: h.created_at || "",
    });
  }

  for (const a of analyses) {
    const payload = (a.payload || {}) as Record<string, unknown>;
    const conv =
      convCache.get(a.conversation_id) ??
      (await resolveConversationForMetric(
        userId,
        a.conversation_id,
        payload,
        convCache,
      ));
    const targetId = conv?.id ?? a.conversation_id;
    if (!analysesByConversation[targetId]) analysesByConversation[targetId] = [];
    const fallbackTimestamp = a.created_at
      ? new Date(a.created_at).toLocaleString("pt-BR")
      : "";
    analysesByConversation[targetId].push({
      id: String(payload.id || a.id),
      timestamp: String(payload.timestamp || fallbackTimestamp),
      promptUsed: String(payload.promptUsed || ""),
      result:
        (payload.result as Record<string, unknown> | undefined) || {
          score: 0,
          strengths: [],
          improvements: [],
          coachingTips: "",
        },
      created_at: a.created_at || "",
    });
  }

  for (const cid of Object.keys(heatmapsByConversation)) {
    heatmapsByConversation[cid].sort((a, b) =>
      String((b.created_at as string) || "").localeCompare(
        String((a.created_at as string) || ""),
      ),
    );
    heatmapsByConversation[cid] = heatmapsByConversation[cid]
      .slice(0, 20)
      .map(({ created_at, ...rest }) => rest);
  }
  for (const cid of Object.keys(analysesByConversation)) {
    analysesByConversation[cid].sort((a, b) =>
      String((b.created_at as string) || "").localeCompare(
        String((a.created_at as string) || ""),
      ),
    );
    analysesByConversation[cid] = analysesByConversation[cid]
      .slice(0, 50)
      .map(({ created_at, ...rest }) => rest);
  }

  const metricConvIdSet = new Set([
    ...Object.keys(heatmapsByConversation),
    ...Object.keys(analysesByConversation),
  ]);

  const rawSessions: SessionPayload[] = [];
  for (const convId of metricConvIdSet) {
    const conv =
      convCache.get(convId) ??
      (await resolveConversationForMetric(userId, convId, null, convCache));
    if (!conv) continue;
    rawSessions.push(
      convToSessionPayload(conv, analysesByConversation, heatmapsByConversation),
    );
  }

  const sessions = mergeSessionsLikeApp(rawSessions);

  const heatmapsBySource: Record<string, Array<Record<string, unknown>>> = {};
  for (const h of heatmaps) {
    const conv =
      convCache.get(h.conversation_id) ??
      (await resolveConversationForMetric(
        userId,
        h.conversation_id,
        h.payload,
        convCache,
      ));
    const sourceKey = conv?.instance_id || "kommo";
    if (!heatmapsBySource[sourceKey]) heatmapsBySource[sourceKey] = [];
    heatmapsBySource[sourceKey].push(h.payload || {});
  }
  for (const item of usageHeatmapSummaries) {
    if (!heatmapsBySource[item.instanceId]) {
      heatmapsBySource[item.instanceId] = [];
    }
    heatmapsBySource[item.instanceId].push(item.payload);
  }

  const averageHeatmapBySource: Record<string, HeatmapAverage> = {};
  for (const [sourceKey, payloads] of Object.entries(heatmapsBySource)) {
    const avg = computeHeatmapAverage(payloads);
    if (avg) averageHeatmapBySource[sourceKey] = avg;
  }
  const overallHeatmapAvg = computeHeatmapAverage(
    heatmaps
      .map((h) => h.payload || {})
      .filter((p) => Number.isFinite(Number(p.nota_final))),
  );
  const overallAverageHeatmap = overallHeatmapAvg?.nota_final ?? null;

  let instances: InstanceRow[] = [];
  try {
    const { data } = await supabaseAdmin
      .from("instances")
      .select("instance_id, name, status, connected_at, phone_number")
      .eq("user_id", userId);
    instances = (data || []) as InstanceRow[];
  } catch {
    console.warn("[dashboard-data] instances");
  }

  const sessionsBySource: Record<string, number> = { kommo: kommoSessionCount };
  for (const inst of instances) {
    const iid = String(inst.instance_id || "");
    if (!iid || iid === "kommo") continue;
    sessionsBySource[iid] = await countConversationsForUser(userId, iid);
  }

  const connections = instances.map((instance) => ({
    id: String(instance.instance_id || ""),
    name: String(instance.name || instance.instance_id || "Instância"),
    status: normalizeConnectionStatus(instance.status),
    connectedAt: instance.connected_at || undefined,
    phoneNumber: instance.phone_number || undefined,
  }));

  let hasKommoWebhook = false;
  try {
    const { data: webhookRows } = await supabaseAdmin
      .from("webhooks_kommo")
      .select("status, webhook_url")
      .eq("user_id", userId)
      .limit(5);
    hasKommoWebhook = (webhookRows || []).some(
      (row: { webhook_url?: string | null; status?: string | null }) =>
        String(row?.webhook_url || "").trim().length > 0 &&
        String(row?.status || "").trim().toLowerCase() === "active",
    );
  } catch {
    console.warn("[dashboard-data] webhooks_kommo");
  }

  if (hasKommoWebhook && !connections.some((c) => c.id === "kommo")) {
    connections.push({
      id: "kommo",
      name: "Kommo CRM",
      status: "active",
      connectedAt: undefined,
      phoneNumber: undefined,
    });
  }

  const persistedAnalyses = analyses.length;
  const persistedHeatmaps = heatmaps.length;
  const totalAnalyses = Math.max(
    persistedAnalyses,
    usageMetrics.totalAnalyses,
  );
  const totalHeatmaps = Math.max(
    persistedHeatmaps,
    usageMetrics.totalHeatmaps,
  );

  return {
    userId,
    sessions,
    connections,
    hasKommoWebhook,
    summary: {
      totalSessions,
      totalAnalyses,
      totalHeatmaps,
      analysesUsedThisMonth: usageMetrics.analysesUsedThisMonth,
      sessionsBySource,
      usageBySource: usageMetrics.bySource,
      averageHeatmapBySource,
      overallAverageHeatmap,
    },
  };
}

export type ConversationSearchRow = {
  id: string;
  instance_id: string;
  contact_jid: string;
  contact_name: string;
  last_message: string | null;
  last_message_timestamp: number | null;
};

export async function searchConversationsForUser(
  userId: string,
  query: string,
  limit = 50,
): Promise<ConversationSearchRow[]> {
  if (!supabaseAdmin) return [];
  const term = query.trim();
  if (!term) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 100);

  if (/^\d+$/.test(term)) {
    const exact = await supabaseAdmin
      .from("conversations")
      .select(
        "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp",
      )
      .eq("user_id", userId)
      .eq("instance_id", "kommo")
      .eq("contact_jid", `kommo:${term}`)
      .limit(1);
    if (!exact.error && exact.data?.length) {
      return exact.data as ConversationSearchRow[];
    }

    const partial = await supabaseAdmin
      .from("conversations")
      .select(
        "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp",
      )
      .eq("user_id", userId)
      .eq("instance_id", "kommo")
      .neq("contact_jid", KOMMO_SYNC_COMPLETE_JID)
      .ilike("contact_jid", `%${term}%`)
      .order("last_message_timestamp", { ascending: false })
      .limit(safeLimit);
    if (partial.error) return [];
    return (partial.data || []) as ConversationSearchRow[];
  }

  const { data, error } = await supabaseAdmin
    .from("conversations")
    .select(
      "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp",
    )
    .eq("user_id", userId)
    .neq("contact_jid", KOMMO_SYNC_COMPLETE_JID)
    .or(`contact_name.ilike.%${term}%,contact_jid.ilike.%${term}%`)
    .order("last_message_timestamp", { ascending: false })
    .limit(safeLimit);
  if (error) return [];
  return (data || []) as ConversationSearchRow[];
}

export async function getConversationStatsForUser(userId: string): Promise<{
  total: number;
  kommo: number;
}> {
  const [total, kommo] = await Promise.all([
    countConversationsForUser(userId),
    countConversationsForUser(userId, "kommo"),
  ]);
  return { total, kommo };
}
