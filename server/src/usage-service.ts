import { supabaseAdmin } from "./supabase-admin.js";

type UsageSource =
  | "app_classic"
  | "app_heatmap"
  | "app_full_analysis"
  | "kommo_widget"
  | "kommo_note"
  | "unknown";

type PlanUsageResult = {
  channelsLimit: number;
  analysesPerMonth: number;
  analysesUsedThisMonth: number;
  currentUsages: number;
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

const normalizeSource = (source?: string): UsageSource => {
  const value = String(source || "").trim();
  if (
    value === "app_classic" ||
    value === "app_heatmap" ||
    value === "app_full_analysis" ||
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

const normalizeNumber = (value: unknown): number => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return n;
};

const normalizeInt = (value: unknown): number => {
  const n = Math.floor(normalizeNumber(value));
  return n < 0 ? 0 : n;
};

const initializeCurrentUsagesIfNeeded = async (
  userId: string,
  analysesPerMonth: number,
  analysesUsedThisMonth: number,
  currentUsagesRaw: unknown,
): Promise<number> => {
  if (currentUsagesRaw !== null && currentUsagesRaw !== undefined) {
    return normalizeInt(currentUsagesRaw);
  }

  const fallback = Math.max(analysesPerMonth - analysesUsedThisMonth, 0);
  const { error } = await db()
    .from("user_plans")
    .update({
      current_usages: fallback,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .is("current_usages", null);
  if (error) throw error;
  return fallback;
};

export const getPlanAndUsage = async (userId: string): Promise<PlanUsageResult> => {
  const { data, error } = await db()
    .from("user_plans")
    .select(
      "channels_limit, analyses_per_month, analyses_used_this_month, current_usages, period_end, status",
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
      currentUsages: 0,
      periodEnd: null,
      hasPlan: false,
    };
  }

  const channelsLimit = normalizeInt(data.channels_limit);
  const analysesPerMonth = normalizeInt(data.analyses_per_month);
  const analysesUsedThisMonth = normalizeInt(data.analyses_used_this_month);
  const currentUsages = await initializeCurrentUsagesIfNeeded(
    userId,
    analysesPerMonth,
    analysesUsedThisMonth,
    data.current_usages,
  );
  const active = !data.status || String(data.status) === "active";

  return {
    channelsLimit,
    analysesPerMonth,
    analysesUsedThisMonth,
    currentUsages,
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

export const incrementAnalysisUsage = async (
  input: IncrementUsageInput,
): Promise<number> => {
  const created = await insertUsageEvent(input);
  if (!created) {
    const summary = await getPlanAndUsage(input.userId);
    return summary.analysesUsedThisMonth;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: row, error } = await db()
      .from("user_plans")
      .select("analyses_used_this_month, analyses_per_month, current_usages")
      .eq("user_id", input.userId)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!row) throw new Error("Plano do usuário não encontrado.");

    const analysesPerMonth = normalizeInt(row.analyses_per_month);
    const currentUsages = await initializeCurrentUsagesIfNeeded(
      input.userId,
      analysesPerMonth,
      normalizeInt(row.analyses_used_this_month),
      row.current_usages,
    );

    if (currentUsages <= 0) {
      throw new Error("Limite de análises atingido.");
    }

    const nextUsed = normalizeInt(row.analyses_used_this_month) + 1;
    const nextCurrent = currentUsages - 1;

    const update = await db()
      .from("user_plans")
      .update({
        analyses_used_this_month: nextUsed,
        current_usages: nextCurrent,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", input.userId)
      .eq("current_usages", currentUsages)
      .eq("analyses_used_this_month", normalizeInt(row.analyses_used_this_month))
      .select("analyses_used_this_month")
      .limit(1)
      .maybeSingle();

    if (!update.error && update.data) {
      return normalizeInt(update.data.analyses_used_this_month);
    }

    if (update.error && String(update.error.code) !== "PGRST116") {
      throw update.error;
    }
  }

  throw new Error("Não foi possível contabilizar análise por concorrência.");
};
