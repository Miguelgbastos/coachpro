import { Router, Request, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  createSubscription,
  createSubscriptionGuest,
  createSubscriptionGuestWithWallet,
  upsertUserPlanFromSubscription,
  getAuthorizedPendingByEmail,
  completePendingSubscription,
  getStripeCustomerIdForSubscription,
  isStripeConfigured,
} from "./subscription-service.js";
import { getPlanAndUsage, incrementAnalysisUsage } from "./usage-service.js";
import { createClient } from "@supabase/supabase-js";

const router = Router();

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

/**
 * POST /api/checkout/create
 * Cria assinatura recorrente no Stripe Checkout
 * Body: { channels, analysesPerMonth } (compat: leadsPerMonth)
 */
router.post(
  "/checkout/create",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const channels = Number(req.body?.channels);
      const analysesPerMonth = Number(
        req.body?.analysesPerMonth ?? req.body?.leadsPerMonth,
      );
      if (
        Number.isNaN(channels) ||
        Number.isNaN(analysesPerMonth) ||
        channels < 1 ||
        channels > 10 ||
        analysesPerMonth < 50 ||
        analysesPerMonth > 1000
      ) {
        return res.status(400).json({
          error:
            "Canais (1-10) e analysesPerMonth (50-1000) são obrigatórios",
        });
      }

      if (!isStripeConfigured()) {
        return res.status(503).json({
          error: "Pagamentos não configurados. Contate o suporte.",
        });
      }

      const userEmail = req.userEmail || (req.body.userEmail as string) || "";
      if (!userEmail || !userEmail.includes("@")) {
        return res.status(400).json({ error: "Email do usuário é obrigatório" });
      }

      const result = await createSubscription({
        userId,
        userEmail,
        channels,
        analysesPerMonth,
      });

      res.json({ initPoint: result.initPoint });
    } catch (err: any) {
      console.error("Erro ao criar assinatura:", err);
      res.status(500).json({
        error: err.message || "Erro ao criar assinatura",
      });
    }
  }
);

/**
 * POST /api/checkout/create-guest
 * Cria checkout sem login (pagamento antes do cadastro)
 * Body: { email, channels, analysesPerMonth } (compat: leadsPerMonth)
 */
router.post("/checkout/create-guest", async (req: Request, res: Response) => {
  try {
    const { email, channels } = req.body;
    const analysesPerMonth = Number(
      req.body?.analysesPerMonth ?? req.body?.leadsPerMonth,
    );
    const emailStr = typeof email === "string" ? email.trim() : "";
    if (!emailStr || !emailStr.includes("@")) {
      return res.status(400).json({ error: "Email válido é obrigatório" });
    }
    if (
      typeof channels !== "number" ||
      Number.isNaN(analysesPerMonth) ||
      channels < 1 ||
      channels > 10 ||
      analysesPerMonth < 50 ||
      analysesPerMonth > 1000
    ) {
      return res.status(400).json({
        error:
          "Canais (1-10) e analysesPerMonth (50-1000) são obrigatórios",
      });
    }

    if (!isStripeConfigured()) {
      return res.status(503).json({
        error: "Pagamentos não configurados. Contate o suporte.",
      });
    }

    const result = await createSubscriptionGuest({
      email: emailStr,
      channels,
      analysesPerMonth,
    });

    if (!result.initPoint) {
      return res.status(500).json({ error: "Link de pagamento não disponível" });
    }
    return res.json({ initPoint: result.initPoint });
  } catch (err: any) {
    console.error("Erro ao criar checkout guest:", err);
    res.status(500).json({
      error: err.message || "Erro ao criar checkout",
    });
  }
});

/**
 * POST /api/checkout/create-guest-wallet
 * Cria checkout Stripe (redirect para página de pagamento)
 * Body: { email, channels, analysesPerMonth } (compat: leadsPerMonth)
 */
router.post("/checkout/create-guest-wallet", async (req: Request, res: Response) => {
  try {
    const { email, channels: ch } = req.body;
    const analysesRaw = req.body?.analysesPerMonth ?? req.body?.leadsPerMonth;
    const emailStr = typeof email === "string" ? email.trim() : "";
    const channels = typeof ch === "number" ? ch : parseInt(String(ch), 10);
    const analysesPerMonth =
      typeof analysesRaw === "number"
        ? analysesRaw
        : parseInt(String(analysesRaw), 10);

    if (!emailStr || !emailStr.includes("@")) {
      return res.status(400).json({ error: "Email válido é obrigatório" });
    }
    if (
      Number.isNaN(channels) ||
      Number.isNaN(analysesPerMonth) ||
      channels < 1 ||
      channels > 10 ||
      analysesPerMonth < 50 ||
      analysesPerMonth > 1000
    ) {
      return res.status(400).json({
        error:
          "Canais (1-10) e analysesPerMonth (50-1000) são obrigatórios",
      });
    }

    if (!isStripeConfigured()) {
      return res.status(503).json({
        error: "Pagamentos não configurados. Contate o suporte.",
      });
    }

    const result = await createSubscriptionGuestWithWallet({
      email: emailStr,
      channels,
      analysesPerMonth,
    });

    if (!result.initPoint) {
      return res.status(500).json({ error: "Link de pagamento não disponível" });
    }
    res.json({ initPoint: result.initPoint });
  } catch (err: any) {
    console.error("Erro ao criar checkout wallet:", err);

    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({
      error: msg || "Erro ao gerar link de pagamento",
    });
  }
});

/**
 * POST /api/me/claim-pending
 * Vincula assinatura pendente (paga antes de cadastrar) ao usuário logado
 */
router.post(
  "/me/claim-pending",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      const userEmail = req.userEmail;
      if (!userId || !userEmail || !supabaseAdmin) {
        return res.status(503).json({ error: "Serviço indisponível" });
      }

      const pending = await getAuthorizedPendingByEmail(userEmail);
      if (!pending) {
        return res.json({ claimed: false });
      }

      const customerId = await getStripeCustomerIdForSubscription(pending.preapprovalId);
      await upsertUserPlanFromSubscription(
        userId,
        pending.preapprovalId,
        customerId,
        pending.channelsLimit,
        pending.analysesPerMonth
      );
      await completePendingSubscription(pending.preapprovalId);

      if (supabaseAdmin) {
        await (supabaseAdmin.from("payments") as any).insert({
          user_id: userId,
          stripe_subscription_id: pending.preapprovalId,
          amount_cents: 0,
          type: "initial_plan",
          channels_added: pending.channelsLimit,
          leads_added: pending.analysesPerMonth,
          status: "approved",
          metadata: { webhook: "claim_pending" },
        });
      }

      res.json({ claimed: true });
    } catch (err: any) {
      console.error("Erro ao vincular assinatura pendente:", err);
      res.status(500).json({ error: err.message || "Erro ao vincular plano" });
    }
  }
);

/**
 * GET /api/me/plan
 * Retorna plano e uso do usuário
 */
router.get("/me/plan", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.workspaceUserId || req.userId;
    if (!userId || !supabaseAdmin) {
      return res.status(503).json({ error: "Serviço indisponível" });
    }

    const summary = await getPlanAndUsage(userId);
    res.json({
      channelsLimit: summary.channelsLimit,
      analysesPerMonth: summary.analysesPerMonth,
      analysesUsedThisMonth: summary.analysesUsedThisMonth,
      currentUsages: summary.currentUsages,
      periodEnd: summary.periodEnd,
      hasPlan: summary.hasPlan,
    });
  } catch (err: any) {
    console.error("Erro ao buscar plano:", err);
    res.status(500).json({ error: "Erro ao buscar plano" });
  }
});

/**
 * POST /api/usage/increment
 * Incrementa contador de análises do mês e registra evento em usage_events
 */
router.post(
  "/usage/increment",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const billingUserId = req.workspaceUserId || req.userId;
      const authUserId = req.userId;
      if (!billingUserId || !supabaseAdmin) {
        return res.status(503).json({ error: "Serviço indisponível" });
      }

      const analysesUsedThisMonth = await incrementAnalysisUsage({
        userId: billingUserId,
        source: req.body?.source,
        conversationId: req.body?.conversationId,
        leadId: req.body?.leadId,
        instanceId: req.body?.instanceId,
        idempotencyKey: req.body?.idempotencyKey,
        metadata: {
          ...(req.body?.metadata && typeof req.body.metadata === "object"
            ? req.body.metadata
            : {}),
          performed_by_user_id: authUserId,
        },
      });

      const summary = await getPlanAndUsage(billingUserId);
      res.json({
        analysesUsedThisMonth,
        currentUsages: summary.currentUsages,
      });
    } catch (err: any) {
      console.error("Erro ao incrementar uso:", err);
      res.status(500).json({ error: "Erro ao registrar uso" });
    }
  }
);

export default router;
