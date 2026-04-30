import type { Request, Response } from "express";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import {
  upsertUserPlanFromSubscription,
  extendUserPlanPeriod,
  getUserIdByPreapprovalId,
  parseExternalRef,
  finalizePendingSubscriptionFromStripeSession,
} from "./subscription-service.js";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

const processCheckoutSessionCompleted = async (
  stripe: Stripe,
  session: Stripe.Checkout.Session
): Promise<void> => {
  if (session.mode !== "subscription") return;
  const subscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : session.subscription?.id;
  if (!subscriptionId) {
    console.warn("checkout.session.completed sem subscription id", session.id);
    return;
  }

  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;

  const meta =
    session.metadata?.external_ref ??
    sub.metadata?.external_ref ??
    "";
  const parsed = parseExternalRef(meta);
  if (!parsed) {
    console.error("external_ref inválido no checkout:", meta);
    return;
  }

  if (parsed.isPending) {
    await finalizePendingSubscriptionFromStripeSession(session.id, subscriptionId);
    console.log(`Assinatura pendente ${subscriptionId} autorizada (sessão ${session.id})`);
    return;
  }

  await upsertUserPlanFromSubscription(
    parsed.userId,
    subscriptionId,
    customerId,
    parsed.channels,
    parsed.analysesPerMonth
  );

  if (supabaseAdmin) {
    const { data: existingInit } = await (supabaseAdmin.from("payments") as any)
      .select("id")
      .eq("user_id", parsed.userId)
      .eq("type", "initial_plan")
      .contains("metadata", { session_id: session.id })
      .maybeSingle();
    if (!existingInit) {
      const amountCents = session.amount_total ?? 0;
      await (supabaseAdmin.from("payments") as any).insert({
        user_id: parsed.userId,
        stripe_subscription_id: subscriptionId,
        stripe_invoice_id: null,
        amount_cents: amountCents,
        type: "initial_plan",
        channels_added: parsed.channels,
        leads_added: parsed.analysesPerMonth,
        status: "approved",
        metadata: { webhook: "checkout.session.completed", session_id: session.id },
      });
    }
  }

  console.log(`Plano Stripe criado para usuário ${parsed.userId}`);
};

const processInvoicePaid = async (invoice: Stripe.Invoice): Promise<void> => {
  if (invoice.billing_reason !== "subscription_cycle") return;
  const subscriptionId =
    typeof invoice.subscription === "string"
      ? invoice.subscription
      : invoice.subscription?.id;
  if (!subscriptionId) return;

  const userId = await getUserIdByPreapprovalId(subscriptionId);
  if (!userId) {
    console.warn("Renovação: usuário não encontrado para assinatura:", subscriptionId);
    return;
  }

  await extendUserPlanPeriod(userId);

  if (supabaseAdmin && invoice.id) {
    const { data: existingRenewal } = await (supabaseAdmin.from("payments") as any)
      .select("id")
      .eq("stripe_invoice_id", invoice.id)
      .maybeSingle();
    if (!existingRenewal) {
      await (supabaseAdmin.from("payments") as any).insert({
        user_id: userId,
        stripe_subscription_id: subscriptionId,
        stripe_invoice_id: invoice.id,
        amount_cents: invoice.amount_paid,
        type: "renewal",
        status: "approved",
        metadata: { webhook: "invoice.paid" },
      });
    }
  }

  console.log(`Renovação Stripe processada para usuário ${userId}`);
};

const processStripeEvent = async (event: Stripe.Event): Promise<void> => {
  if (!stripeSecretKey) return;
  const stripe = new Stripe(stripeSecretKey);

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      await processCheckoutSessionCompleted(stripe, session);
      break;
    }
    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      await processInvoicePaid(invoice);
      break;
    }
    default:
      break;
  }
};

/**
 * Body deve ser Buffer (express.raw). Responde 200 antes do processamento pesado.
 */
export const handleStripeWebhook = async (req: Request, res: Response): Promise<void> => {
  if (!stripeSecretKey || !webhookSecret) {
    console.error("Stripe webhook: STRIPE_SECRET_KEY ou STRIPE_WEBHOOK_SECRET ausente");
    res.status(503).send("Stripe webhook não configurado");
    return;
  }

  const sig = req.headers["stripe-signature"];
  if (!sig || typeof sig !== "string") {
    res.status(400).send("Missing stripe-signature");
    return;
  }

  const rawBody = req.body;
  if (!Buffer.isBuffer(rawBody)) {
    res.status(400).send("Body must be raw");
    return;
  }

  let event: Stripe.Event;
  try {
    const stripe = new Stripe(stripeSecretKey);
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "signature verification failed";
    console.error("Stripe webhook signature:", msg);
    res.status(400).send(`Webhook Error: ${msg}`);
    return;
  }

  res.status(200).json({ received: true });

  try {
    await processStripeEvent(event);
  } catch (err) {
    console.error("Erro ao processar evento Stripe:", err);
  }
};
