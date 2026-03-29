import { MercadoPagoConfig, PreApprovalPlan, PreApproval } from "mercadopago";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const mpAccessToken = process.env.MP_ACCESS_TOKEN;
const baseUrl = process.env.BASE_URL || "https://coachpro.ia.br";

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

const CHANNEL_PRICE = 99;
const LEAD_PRICE = 1;

export interface CreateSubscriptionParams {
  userId: string;
  userEmail: string;
  channels: number;
  leadsPerMonth: number;
}

export interface CreateSubscriptionGuestParams {
  email: string;
  channels: number;
  leadsPerMonth: number;
  cardTokenId: string;
}

export interface CreateSubscriptionResult {
  initPoint: string | null;
  preapprovalId: string;
  planId: string;
  status?: string;
}

/**
 * Cria plano de assinatura e assinatura no Mercado Pago
 */
export async function createSubscription(
  params: CreateSubscriptionParams
): Promise<CreateSubscriptionResult> {
  if (!mpAccessToken) {
    throw new Error("MP_ACCESS_TOKEN não configurado");
  }

  const totalAmount = params.channels * CHANNEL_PRICE + params.leadsPerMonth * LEAD_PRICE;
  if (totalAmount < 1) {
    throw new Error("Valor mínimo de assinatura é R$1");
  }

  const client = new MercadoPagoConfig({ accessToken: mpAccessToken });
  const preApprovalPlan = new PreApprovalPlan(client);
  const preApproval = new PreApproval(client);

  const now = new Date();
  const startDate = now.toISOString();
  const endDate = new Date(now.getFullYear() + 2, now.getMonth(), now.getDate()).toISOString();

  const planBody = {
    reason: `Coach Pro - ${params.channels} canal(is), ${params.leadsPerMonth} leads/mês`,
    auto_recurring: {
      frequency: 1,
      frequency_type: "months" as const,
      transaction_amount: totalAmount,
      currency_id: "BRL",
      start_date: startDate,
      end_date: endDate,
    },
    back_url: `${baseUrl}/app?subscription=success`,
  };

  const plan = await preApprovalPlan.create({ body: planBody });
  if (!plan.id) {
    throw new Error("Falha ao criar plano no Mercado Pago");
  }

  const subscriptionBody = {
    preapproval_plan_id: plan.id,
    reason: planBody.reason,
    external_reference: `${params.userId}|${params.channels}|${params.leadsPerMonth}`,
    payer_email: params.userEmail,
    back_url: planBody.back_url,
  };

  const subscription = await preApproval.create({ body: subscriptionBody });
  if (!subscription.id) {
    throw new Error("Falha ao criar assinatura no Mercado Pago");
  }

  if (!subscription.init_point) {
    throw new Error("Mercado Pago não retornou URL de checkout");
  }

  return {
    initPoint: subscription.init_point,
    preapprovalId: subscription.id,
    planId: plan.id,
  };
}

/**
 * Cria assinatura no MP para pagamento com conta Mercado Pago (redirect)
 * Status "pending" = cliente paga no ambiente MP (conta, cartão salvo, etc.)
 * Retorna init_point para redirecionar o usuário.
 */
export async function createSubscriptionGuestWithWallet(
  params: Omit<CreateSubscriptionGuestParams, "cardTokenId">
): Promise<CreateSubscriptionResult> {
  if (!mpAccessToken) {
    throw new Error("MP_ACCESS_TOKEN não configurado");
  }

  const totalAmount = params.channels * CHANNEL_PRICE + params.leadsPerMonth * LEAD_PRICE;
  if (totalAmount < 1) {
    throw new Error("Valor mínimo de assinatura é R$1");
  }

  const client = new MercadoPagoConfig({ accessToken: mpAccessToken });
  const preApproval = new PreApproval(client);

  const now = new Date();
  const endDate = new Date(now.getFullYear() + 2, now.getMonth(), now.getDate()).toISOString();
  const startDate = now.toISOString();
  const externalRef = `pending|${params.email}|${params.channels}|${params.leadsPerMonth}`;

  const body = {
    reason: `Coach Pro - ${params.channels} canal(is), ${params.leadsPerMonth} leads/mês`,
    external_reference: externalRef,
    payer_email: params.email,
    auto_recurring: {
      frequency: 1,
      frequency_type: "months",
      start_date: startDate,
      end_date: endDate,
      transaction_amount: totalAmount,
      currency_id: "BRL",
    },
    back_url: `${baseUrl}/app?subscription=success`,
    status: "pending",
  };

  const subscription = await preApproval.create({ body });
  if (!subscription.id) {
    throw new Error("Falha ao criar assinatura no Mercado Pago");
  }

  if (!subscription.init_point) {
    throw new Error("Mercado Pago não retornou link de pagamento");
  }

  if (supabaseAdmin) {
    await (supabaseAdmin.from("pending_subscriptions") as any).insert({
      preapproval_id: subscription.id,
      email: params.email.toLowerCase().trim(),
      channels_limit: params.channels,
      leads_per_month: params.leadsPerMonth,
      status: "pending",
    });
  }

  return {
    initPoint: subscription.init_point,
    preapprovalId: subscription.id,
    planId: "",
    status: subscription.status,
  };
}

/**
 * Cria assinatura no MP sem usuário (pagamento antes do cadastro)
 * external_reference: pending|email|channels|leads
 * back_url leva para /app?subscription=success para criar conta
 */
export async function createSubscriptionGuest(
  params: CreateSubscriptionGuestParams
): Promise<CreateSubscriptionResult> {
  if (!mpAccessToken) {
    throw new Error("MP_ACCESS_TOKEN não configurado");
  }

  const totalAmount = params.channels * CHANNEL_PRICE + params.leadsPerMonth * LEAD_PRICE;
  if (totalAmount < 1) {
    throw new Error("Valor mínimo de assinatura é R$1");
  }

  const client = new MercadoPagoConfig({ accessToken: mpAccessToken });
  const preApprovalPlan = new PreApprovalPlan(client);
  const preApproval = new PreApproval(client);

  const now = new Date();
  const startDate = now.toISOString();
  const endDate = new Date(now.getFullYear() + 2, now.getMonth(), now.getDate()).toISOString();
  const externalRef = `pending|${params.email}|${params.channels}|${params.leadsPerMonth}`;

  const planBody = {
    reason: `Coach Pro - ${params.channels} canal(is), ${params.leadsPerMonth} leads/mês`,
    auto_recurring: {
      frequency: 1,
      frequency_type: "months" as const,
      transaction_amount: totalAmount,
      currency_id: "BRL",
      start_date: startDate,
      end_date: endDate,
    },
    back_url: `${baseUrl}/app?subscription=success`,
  };

  const plan = await preApprovalPlan.create({ body: planBody });
  if (!plan.id) {
    throw new Error("Falha ao criar plano no Mercado Pago");
  }

  const subscriptionBody = {
    preapproval_plan_id: plan.id,
    reason: planBody.reason,
    external_reference: externalRef,
    payer_email: params.email,
    back_url: planBody.back_url,
    card_token_id: params.cardTokenId,
    status: "authorized",
  };

  const subscription = await preApproval.create({ body: subscriptionBody });
  if (!subscription.id) {
    throw new Error("Falha ao criar assinatura no Mercado Pago");
  }

  // Com cartão a assinatura já é autorizada; init_point pode não vir
  if (supabaseAdmin) {
    await (supabaseAdmin.from("pending_subscriptions") as any).insert({
      preapproval_id: subscription.id,
      email: params.email.toLowerCase().trim(),
      channels_limit: params.channels,
      leads_per_month: params.leadsPerMonth,
      status: "authorized",
    });
  }

  return {
    initPoint: subscription.init_point || null,
    preapprovalId: subscription.id,
    planId: plan.id,
    status: subscription.status,
  };
}

/**
 * Cria/atualiza user_plan no Supabase quando assinatura é autorizada
 */
export async function upsertUserPlanFromSubscription(
  userId: string,
  preapprovalId: string,
  channelsLimit: number,
  leadsPerMonth: number
): Promise<void> {
  if (!supabaseAdmin) return;

  const now = new Date();
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  await (supabaseAdmin.from("user_plans") as any).upsert(
    {
      user_id: userId,
      channels_limit: channelsLimit,
      leads_per_month: leadsPerMonth,
      period_start: periodStart.toISOString().split("T")[0],
      period_end: periodEnd.toISOString().split("T")[0],
      status: "active",
      mp_preapproval_id: preapprovalId,
      mp_preference_id: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );
}

/**
 * Atualiza status de pending_subscription para authorized (webhook)
 */
export async function authorizePendingSubscription(
  preapprovalId: string
): Promise<void> {
  if (!supabaseAdmin) return;

  await (supabaseAdmin.from("pending_subscriptions") as any)
    .update({ status: "authorized" })
    .eq("preapproval_id", preapprovalId);
}

/**
 * Busca assinatura pendente autorizada por email
 */
export async function getAuthorizedPendingByEmail(
  email: string
): Promise<{ preapprovalId: string; channelsLimit: number; leadsPerMonth: number } | null> {
  if (!supabaseAdmin) return null;

  const { data } = await (supabaseAdmin.from("pending_subscriptions") as any)
    .select("preapproval_id, channels_limit, leads_per_month")
    .eq("email", email.toLowerCase().trim())
    .eq("status", "authorized")
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  return {
    preapprovalId: data.preapproval_id,
    channelsLimit: data.channels_limit,
    leadsPerMonth: data.leads_per_month,
  };
}

/**
 * Marca pending como completed após vincular ao user
 */
export async function completePendingSubscription(
  preapprovalId: string
): Promise<void> {
  if (!supabaseAdmin) return;

  await (supabaseAdmin.from("pending_subscriptions") as any)
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("preapproval_id", preapprovalId);
}

/**
 * Estende período do plano na renovação mensal
 */
export async function extendUserPlanPeriod(userId: string): Promise<void> {
  if (!supabaseAdmin) return;

  const { data: plan } = await (supabaseAdmin
    .from("user_plans") as any)
    .select("period_end, channels_limit, leads_per_month")
    .eq("user_id", userId)
    .eq("status", "active")
    .single();

  if (!plan) return;

  const planTyped = plan as { period_end: string; channels_limit: number; leads_per_month: number };
  const currentEnd = new Date(planTyped.period_end);
  const newEnd = new Date(currentEnd.getFullYear(), currentEnd.getMonth() + 2, 0);

  await (supabaseAdmin.from("user_plans") as any).update({
    period_end: newEnd.toISOString().split("T")[0],
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
}

/**
 * Obtém userId pelo preapproval_id (para webhook)
 */
export async function getUserIdByPreapprovalId(
  preapprovalId: string
): Promise<string | null> {
  if (!supabaseAdmin) return null;

  const { data } = await (supabaseAdmin
    .from("user_plans") as any)
    .select("user_id")
    .eq("mp_preapproval_id", preapprovalId)
    .maybeSingle();

  return data?.user_id ?? null;
}

/**
 * Obtém userId e plano (canais, leads) do external_reference no preapproval
 * Formato: userId|channels|leadsPerMonth  OU  pending|email|channels|leadsPerMonth
 */
export function parseExternalRef(externalRef: string):
  | { userId: string; channels: number; leadsPerMonth: number; isPending: false }
  | { email: string; channels: number; leadsPerMonth: number; isPending: true }
  | null {
  const stored = externalRef?.split("|");
  if (!stored || stored.length < 3) return null;

  if (stored[0] === "pending" && stored.length >= 4) {
    const email = stored[1];
    const channels = parseInt(stored[2], 10);
    const leads = parseInt(stored[3], 10);
    if (!email || !email.includes("@") || isNaN(channels) || isNaN(leads))
      return null;
    return { email, channels, leadsPerMonth: leads, isPending: true };
  }

  const userId = stored[0];
  const channels = parseInt(stored[1], 10);
  const leads = parseInt(stored[2], 10);
  if (!userId || isNaN(channels) || isNaN(leads)) return null;
  return { userId, channels, leadsPerMonth: leads, isPending: false };
}
