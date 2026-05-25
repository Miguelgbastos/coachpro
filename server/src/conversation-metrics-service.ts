import { supabaseAdmin } from "./supabase-admin.js";

type SessionMeta = {
  contactName?: string;
  lastMessage?: string;
  lastMessageTimestamp?: number;
  profilePicture?: string | null;
  markedAsSale?: boolean;
  customPrompt?: string | null;
};

type UsageEventRow = {
  source: string;
  instance_id: string | null;
};

export type UsageBySource = {
  heatmaps: number;
  classicAnalyses: number;
  widgetAnalyses: number;
  totalAnalyses: number;
};

export type UsageMetrics = {
  totalHeatmaps: number;
  totalClassicAnalyses: number;
  totalWidgetAnalyses: number;
  totalAnalyses: number;
  analysesUsedThisMonth: number;
  bySource: Record<string, UsageBySource>;
};

const resolveSessionKeys = (
  sessionId: string,
): { instanceId: string; contactJid: string } | null => {
  const trimmed = sessionId.trim();
  const kommoCanonical = /^kommo-kommo:(\d+)$/.exec(trimmed);
  if (kommoCanonical) {
    return { instanceId: "kommo", contactJid: `kommo:${kommoCanonical[1]}` };
  }
  const kommoLegacy = /^kommo-(\d+)$/.exec(trimmed);
  if (kommoLegacy) {
    return { instanceId: "kommo", contactJid: `kommo:${kommoLegacy[1]}` };
  }
  const dash = trimmed.lastIndexOf("-");
  if (dash <= 0) return null;
  return {
    instanceId: trimmed.slice(0, dash),
    contactJid: trimmed.slice(dash + 1),
  };
};

const ensureConversationId = async (
  userId: string,
  sessionId: string,
  meta?: SessionMeta,
): Promise<string | null> => {
  if (!supabaseAdmin) return null;
  const db = supabaseAdmin as any;
  const keys = resolveSessionKeys(sessionId);
  if (!keys) return null;

  const now = Date.now();
  const { data, error } = await db
    .from("conversations")
    .upsert(
      {
        user_id: userId,
        instance_id: keys.instanceId,
        contact_jid: keys.contactJid,
        contact_name: meta?.contactName?.trim() || keys.contactJid,
        last_message: meta?.lastMessage || "",
        last_message_timestamp: meta?.lastMessageTimestamp || now,
        profile_picture: meta?.profilePicture ?? null,
        marked_as_sale: meta?.markedAsSale === true,
        custom_prompt: meta?.customPrompt ?? null,
      },
      { onConflict: "user_id,instance_id,contact_jid" },
    )
    .select("id")
    .maybeSingle();

  if (error) {
    console.warn("[conversation-metrics] upsert conversation:", error.message);
    return null;
  }
  return (data?.id as string | undefined) ?? null;
};

export const persistHeatmapForUser = async (params: {
  userId: string;
  sessionId: string;
  heatmap: Record<string, unknown>;
  session?: SessionMeta;
}): Promise<{ ok: boolean; conversationId?: string; error?: string }> => {
  if (!supabaseAdmin) {
    return { ok: false, error: "Supabase não configurado" };
  }
  const db = supabaseAdmin as any;

  const conversationId = await ensureConversationId(
    params.userId,
    params.sessionId,
    params.session,
  );
  if (!conversationId) {
    return { ok: false, error: "Conversa não encontrada para gravar heatmap" };
  }

  const { error } = await db.from("conversation_heatmaps").insert({
    conversation_id: conversationId,
    user_id: params.userId,
    payload: params.heatmap,
  });

  if (error) {
    console.warn("[conversation-metrics] insert heatmap:", error.message);
    return { ok: false, conversationId, error: error.message };
  }

  return { ok: true, conversationId };
};

export const persistAnalysisForUser = async (params: {
  userId: string;
  sessionId: string;
  analysis: Record<string, unknown>;
  session?: SessionMeta;
}): Promise<{ ok: boolean; conversationId?: string; error?: string }> => {
  if (!supabaseAdmin) {
    return { ok: false, error: "Supabase não configurado" };
  }
  const db = supabaseAdmin as any;

  const conversationId = await ensureConversationId(
    params.userId,
    params.sessionId,
    params.session,
  );
  if (!conversationId) {
    return { ok: false, error: "Conversa não encontrada para gravar análise" };
  }

  const { error } = await db.from("conversation_analyses").insert({
    conversation_id: conversationId,
    user_id: params.userId,
    payload: params.analysis,
  });

  if (error) {
    console.warn("[conversation-metrics] insert analysis:", error.message);
    return { ok: false, conversationId, error: error.message };
  }

  return { ok: true, conversationId };
};

const aggregateUsageEvents = (events: UsageEventRow[]): UsageMetrics => {
  const bySource: Record<string, UsageBySource> = {};
  let totalHeatmaps = 0;
  let totalClassicAnalyses = 0;
  let totalWidgetAnalyses = 0;

  for (const event of events) {
    const sourceKey = String(event.instance_id || "unknown").trim() || "unknown";
    if (!bySource[sourceKey]) {
      bySource[sourceKey] = {
        heatmaps: 0,
        classicAnalyses: 0,
        widgetAnalyses: 0,
        totalAnalyses: 0,
      };
    }
    const bucket = bySource[sourceKey];

    if (event.source === "app_full_analysis") {
      bucket.heatmaps += 1;
      bucket.classicAnalyses += 1;
      bucket.totalAnalyses += 1;
      totalHeatmaps += 1;
      totalClassicAnalyses += 1;
    } else if (event.source === "app_heatmap") {
      bucket.heatmaps += 1;
      totalHeatmaps += 1;
    } else if (event.source === "app_classic") {
      bucket.classicAnalyses += 1;
      bucket.totalAnalyses += 1;
      totalClassicAnalyses += 1;
    } else if (event.source === "kommo_widget") {
      bucket.widgetAnalyses += 1;
      bucket.totalAnalyses += 1;
      totalWidgetAnalyses += 1;
    }
  }

  return {
    totalHeatmaps,
    totalClassicAnalyses,
    totalWidgetAnalyses,
    totalAnalyses: totalClassicAnalyses + totalWidgetAnalyses,
    analysesUsedThisMonth: 0,
    bySource,
  };
};

export const loadUsageMetricsForUser = async (
  userId: string,
): Promise<UsageMetrics> => {
  if (!supabaseAdmin) {
    return {
      totalHeatmaps: 0,
      totalClassicAnalyses: 0,
      totalWidgetAnalyses: 0,
      totalAnalyses: 0,
      analysesUsedThisMonth: 0,
      bySource: {},
    };
  }

  const events: UsageEventRow[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("usage_events")
      .select("source, instance_id")
      .eq("user_id", userId)
      .range(from, from + pageSize - 1);
    if (error) {
      console.warn("[conversation-metrics] usage_events:", error.message);
      break;
    }
    const page = (data || []) as UsageEventRow[];
    if (page.length === 0) break;
    events.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  const metrics = aggregateUsageEvents(events);

  try {
    const db = supabaseAdmin as any;
    const { data: planRow } = await db
      .from("user_plans")
      .select("analyses_used_this_month")
      .eq("user_id", userId)
      .maybeSingle();
    metrics.analysesUsedThisMonth = Number(
      planRow?.analyses_used_this_month ?? 0,
    );
  } catch {
    // ignora
  }

  return metrics;
};
