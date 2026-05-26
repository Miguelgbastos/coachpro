import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { ensureAccountOwnerFromUserPlan } from "./account-owner-sync.js";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
/** URL pública do app (success/cancel do Stripe Checkout). */
const baseUrl = (process.env.BASE_URL || "https://app.coachpro.ia.br").replace(/\/$/, "");

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

const getStripe = (): Stripe => {
  if (!stripeSecretKey) {
    throw new Error("STRIPE_SECRET_KEY não configurado");
  }
  return new Stripe(stripeSecretKey);
};

const CHANNEL_PRICE = 99;
const ANALYSIS_PRICE = 1;

export interface CreateSubscriptionParams {
  userId: string;
  userEmail: string;
  channels: number;
  analysesPerMonth: number;
}

export interface CreateSubscriptionGuestParams {
  email: string;
  channels: number;
  analysesPerMonth: number;
  /** Legado Mercado Pago — ignorado; o pagamento é no Stripe Checkout. */
  cardTokenId?: string;
}

export interface CreateSubscriptionResult {
  initPoint: string | null;
  preapprovalId: string;
  planId: string;
  status?: string;
}

function monthlyTotalBRL(channels: number, analysesPerMonth: number): number {
  return channels * CHANNEL_PRICE + analysesPerMonth * ANALYSIS_PRICE;
}

async function createStripeSubscriptionSession(params: {
  externalRef: string;
  customerEmail: string;
  channels: number;
  analysesPerMonth: number;
  clientReferenceId?: string;
}): Promise<{ url: string; sessionId: string }> {
  const stripe = getStripe();
  const totalAmount = monthlyTotalBRL(
    params.channels,
    params.analysesPerMonth,
  );
  if (totalAmount < 1) {
    throw new Error("Valor mínimo de assinatura é R$1");
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer_email: params.customerEmail,
    client_reference_id: params.clientReferenceId,
    metadata: {
      external_ref: params.externalRef,
      channels: String(params.channels),
      analyses_per_month: String(params.analysesPerMonth),
    },
    line_items: [
      {
        price_data: {
          currency: "brl",
          product_data: {
            name: `Coach Pro — ${params.channels} canal(is), ${params.analysesPerMonth} análises/mês`,
          },
          unit_amount: Math.round(totalAmount * 100),
          recurring: { interval: "month" },
        },
        quantity: 1,
      },
    ],
    success_url: `${baseUrl}/?subscription=success`,
    cancel_url: `${baseUrl}/?subscription=cancel`,
    subscription_data: {
      metadata: {
        external_ref: params.externalRef,
        channels: String(params.channels),
        analyses_per_month: String(params.analysesPerMonth),
      },
    },
  });

  if (!session.url) {
    throw new Error("Stripe não retornou URL de checkout");
  }

  return { url: session.url, sessionId: session.id };
}

/**
 * Assinatura para usuário logado: redirect no Stripe Checkout.
 */
export async function createSubscription(
  params: CreateSubscriptionParams
): Promise<CreateSubscriptionResult> {
  const externalRef = `${params.userId}|${params.channels}|${params.analysesPerMonth}`;
  const { url, sessionId } = await createStripeSubscriptionSession({
    externalRef,
    customerEmail: params.userEmail,
    channels: params.channels,
    analysesPerMonth: params.analysesPerMonth,
    clientReferenceId: params.userId,
  });

  return {
    initPoint: url,
    preapprovalId: sessionId,
    planId: "",
    status: "open",
  };
}

/**
 * Checkout sem cadastro (email): grava pending_subscriptions com id da sessão (cs_…);
 * no webhook o id é trocado pelo da assinatura (sub_…).
 */
export async function createSubscriptionGuest(
  params: CreateSubscriptionGuestParams
): Promise<CreateSubscriptionResult> {
  const email = params.email.toLowerCase().trim();
  const externalRef = `pending|${email}|${params.channels}|${params.analysesPerMonth}`;
  const { url, sessionId } = await createStripeSubscriptionSession({
    externalRef,
    customerEmail: email,
    channels: params.channels,
    analysesPerMonth: params.analysesPerMonth,
  });

  if (supabaseAdmin) {
    await (supabaseAdmin.from("pending_subscriptions") as any).insert({
      preapproval_id: sessionId,
      email,
      channels_limit: params.channels,
      leads_per_month: params.analysesPerMonth,
      status: "pending",
    });
  }

  return {
    initPoint: url,
    preapprovalId: sessionId,
    planId: "",
    status: "open",
  };
}

/** Mesmo fluxo que guest com email (Checkout hospedado pela Stripe). */
export async function createSubscriptionGuestWithWallet(
  params: Omit<CreateSubscriptionGuestParams, "cardTokenId">
): Promise<CreateSubscriptionResult> {
  return createSubscriptionGuest({
    email: params.email,
    channels: params.channels,
    analysesPerMonth: params.analysesPerMonth,
  });
}

/**
 * Cria/atualiza user_plan quando a assinatura Stripe está ativa.
 */
export async function upsertUserPlanFromSubscription(
  userId: string,
  stripeSubscriptionId: string,
  stripeCustomerId: string | null,
  channelsLimit: number,
  analysesPerMonth: number
): Promise<void> {
  if (!supabaseAdmin) return;

  const now = new Date();
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  await (supabaseAdmin.from("user_plans") as any).upsert(
    {
      user_id: userId,
      channels_limit: channelsLimit,
      analyses_per_month: analysesPerMonth,
      current_usages: analysesPerMonth,
      analyses_used_this_month: 0,
      period_start: periodStart.toISOString().split("T")[0],
      period_end: periodEnd.toISOString().split("T")[0],
      status: "active",
      stripe_subscription_id: stripeSubscriptionId,
      stripe_customer_id: stripeCustomerId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  await ensureAccountOwnerFromUserPlan(userId);
}

/**
 * Troca id da sessão Checkout pelo id da assinatura e marca authorized.
 */
export async function finalizePendingSubscriptionFromStripeSession(
  checkoutSessionId: string,
  stripeSubscriptionId: string
): Promise<void> {
  if (!supabaseAdmin) return;

  await (supabaseAdmin.from("pending_subscriptions") as any)
    .update({
      preapproval_id: stripeSubscriptionId,
      status: "authorized",
    })
    .eq("preapproval_id", checkoutSessionId);
}

/**
 * Busca assinatura pendente autorizada por email
 */
export async function getAuthorizedPendingByEmail(
  email: string
): Promise<{ preapprovalId: string; channelsLimit: number; analysesPerMonth: number } | null> {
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
    analysesPerMonth: data.leads_per_month,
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
    .select("period_end, channels_limit, analyses_per_month")
    .eq("user_id", userId)
    .eq("status", "active")
    .single();

  if (!plan) return;

  const planTyped = plan as {
    period_end: string;
    channels_limit: number;
    analyses_per_month: number;
  };
  const currentEnd = new Date(planTyped.period_end);
  const newEnd = new Date(currentEnd.getFullYear(), currentEnd.getMonth() + 2, 0);

  await (supabaseAdmin.from("user_plans") as any).update({
    analyses_used_this_month: 0,
    current_usages: planTyped.analyses_per_month,
    period_end: newEnd.toISOString().split("T")[0],
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
}

/**
 * Obtém userId pelo id da assinatura (Stripe sub_…) ou legado MP (preapproval).
 */
export async function getUserIdByPreapprovalId(
  subscriptionOrPreapprovalId: string
): Promise<string | null> {
  if (!supabaseAdmin) return null;

  const { data: stripeRow } = await (supabaseAdmin
    .from("user_plans") as any)
    .select("user_id")
    .eq("stripe_subscription_id", subscriptionOrPreapprovalId)
    .maybeSingle();

  if (stripeRow?.user_id) return stripeRow.user_id;

  const { data: mpRow } = await (supabaseAdmin
    .from("user_plans") as any)
    .select("user_id")
    .eq("mp_preapproval_id", subscriptionOrPreapprovalId)
    .maybeSingle();

  return mpRow?.user_id ?? null;
}

/**
 * Obtém userId e plano (canais, análises) do external_reference no checkout
 * Formato: userId|channels|analysesPerMonth  OU  pending|email|channels|analysesPerMonth
 */
export function parseExternalRef(externalRef: string):
  | { userId: string; channels: number; analysesPerMonth: number; isPending: false }
  | { email: string; channels: number; analysesPerMonth: number; isPending: true }
  | null {
  const stored = externalRef?.split("|");
  if (!stored || stored.length < 3) return null;

  if (stored[0] === "pending" && stored.length >= 4) {
    const email = stored[1];
    const channels = parseInt(stored[2], 10);
    const leads = parseInt(stored[3], 10);
    if (!email || !email.includes("@") || isNaN(channels) || isNaN(leads))
      return null;
    return { email, channels, analysesPerMonth: leads, isPending: true };
  }

  const userId = stored[0];
  const channels = parseInt(stored[1], 10);
  const leads = parseInt(stored[2], 10);
  if (!userId || isNaN(channels) || isNaN(leads)) return null;
  return { userId, channels, analysesPerMonth: leads, isPending: false };
}

/** Recupera customer Stripe da assinatura (ex.: fluxo claim-pending). */
export async function getStripeCustomerIdForSubscription(
  stripeSubscriptionId: string
): Promise<string | null> {
  if (!stripeSecretKey) return null;
  try {
    const stripe = getStripe();
    const sub = await stripe.subscriptions.retrieve(stripeSubscriptionId);
    const c = sub.customer;
    if (typeof c === "string") return c;
    return c?.id ?? null;
  } catch {
    return null;
  }
}

export function isStripeConfigured(): boolean {
  return Boolean(stripeSecretKey);
}
