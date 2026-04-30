import { supabaseAdmin } from "./supabase-admin.js";

type UsageSource =
  | "app_classic"
  | "app_heatmap"
  | "kommo_widget"
  | "kommo_note"
  | "unknown";

type PlanUsageResult = {
  channelsLimit: number;
  analysesPerMonth: number;
  analysesUsedThisMonth: number;
  periodEnd: string | null;
  hasPlan: boolean;
};

type IncrementUsageInput = {
  userId: string;
  source?: string;
  conversationId?: string | null;
  leadId?: string | number | null;
  instanceId?: string | null;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown> | null;
};

const db = (): any => {
  if (!supabaseAdmin) {
    throw new Error(
      "Supabase admin não configurado. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return supabaseAdmin;
};

const toMonthDate = (date = new Date()): string => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
};

const normalizeSource = (source?: string): UsageSource => {
  const value = String(source || "").trim();
  if (
    value === "app_classic" ||
    value === "app_heatmap" ||
    value === "kommo_widget" ||
    value === "kommo_note"
  ) {
    return value;
  }
  return "unknown";
};

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

const getCurrentUsageCount = async (userId: string): Promise<number> => {
  const periodMonth = toMonthDate();
  const { data, error } = await db()
    .from("usage")
    .select("leads_audited")
    .eq("user_id", userId)
    .eq("period_month", periodMonth)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return Number(data?.leads_audited || 0);
};

const syncUserPlanUsageCounter = async (
  userId: string,
  analysesUsedThisMonth: number,
): Promise<void> => {
  await db()
    .from("user_plans")
    .update({
      analyses_used_this_month: analysesUsedThisMonth,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
};

export const getPlanAndUsage = async (userId: string): Promise<PlanUsageResult> => {
  const { data, error } = await db()
    .from("user_plans")
    .select(
      "channels_limit, analyses_per_month, analyses_used_this_month, period_end, status",
    )
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    return {
      channelsLimit: 0,
      analysesPerMonth: 0,
      analysesUsedThisMonth: 0,
      periodEnd: null,
      hasPlan: false,
    };
  }

  const channelsLimit = Number(data.channels_limit || 0);
  const analysesPerMonth = Number(data.analyses_per_month || 0);
  const active = !data.status || String(data.status) === "active";

  const usageCount = await getCurrentUsageCount(userId);
  const planCounter = Number(data.analyses_used_this_month || 0);
  if (usageCount !== planCounter) {
    await syncUserPlanUsageCounter(userId, usageCount);
  }

  return {
    channelsLimit,
    analysesPerMonth,
    analysesUsedThisMonth: usageCount,
    periodEnd: (data.period_end as string | null) ?? null,
    hasPlan: active && channelsLimit > 0 && analysesPerMonth > 0,
  };
};

const insertUsageEvent = async (input: IncrementUsageInput): Promise<boolean> => {
  const { error } = await db()
    .from("usage_events")
    .insert({
      user_id: input.userId,
      source: normalizeSource(input.source),
      conversation_id: isUuid(input.conversationId) ? input.conversationId : null,
      lead_id: isUuid(input.leadId) ? input.leadId : null,
      instance_id: input.instanceId || null,
      idempotency_key: input.idempotencyKey || null,
      metadata: input.metadata || {},
      occurred_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

  if (!error) return true;
  if (String(error.code) === "23505" && input.idempotencyKey) {
    // Evento já registado (idempotência): não cobra novamente.
    return false;
  }
  throw error;
};

const incrementUsageAggregate = async (userId: string): Promise<number> => {
  const periodMonth = toMonthDate();
  const table = db().from("usage");

  const { data: existing, error: selectError } = await table
    .select("id, leads_audited")
    .eq("user_id", userId)
    .eq("period_month", periodMonth)
    .limit(1)
    .maybeSingle();

  if (selectError) throw selectError;

  if (!existing?.id) {
    const { error: insertError } = await table.insert({
      user_id: userId,
      period_month: periodMonth,
      leads_audited: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    if (!insertError) return 1;
    if (String(insertError.code) !== "23505") throw insertError;
  }

  const latest = await table
    .select("id, leads_audited")
    .eq("user_id", userId)
    .eq("period_month", periodMonth)
    .limit(1)
    .maybeSingle();

  if (latest.error) throw latest.error;
  if (!latest.data?.id) throw new Error("Não foi possível encontrar linha de usage.");

  const nextCount = Number(latest.data.leads_audited || 0) + 1;
  const { error: updateError } = await table
    .update({
      leads_audited: nextCount,
      updated_at: new Date().toISOString(),
    })
    .eq("id", latest.data.id);

  if (updateError) throw updateError;
  return nextCount;
};

export const incrementAnalysisUsage = async (
  input: IncrementUsageInput,
): Promise<number> => {
  const created = await insertUsageEvent(input);
  if (!created) {
    return getCurrentUsageCount(input.userId);
  }

  const usageCount = await incrementUsageAggregate(input.userId);
  await syncUserPlanUsageCounter(input.userId, usageCount);
  return usageCount;
};
