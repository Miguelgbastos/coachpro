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
import { createClient } from "@supabase/supabase-js";

const router = Router();

/** Linha retornada por select em user_plans (get_user_plan fallback) */
type UserPlanRow = {
  channels_limit?: number | null;
  leads_per_month?: number | null;
  leads_audited_this_month?: number | null;
  period_end?: string | null;
  status?: string | null;
};

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

/**
 * POST /api/checkout/create
 * Cria assinatura recorrente no Stripe Checkout
 * Body: { channels, leadsPerMonth }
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

      const { channels, leadsPerMonth } = req.body;
      if (
        typeof channels !== "number" ||
        typeof leadsPerMonth !== "number" ||
        channels < 1 ||
        channels > 10 ||
        leadsPerMonth < 50 ||
        leadsPerMonth > 1000
      ) {
        return res.status(400).json({
          error: "Canais (1-10) e leadsPerMonth (50-1000) são obrigatórios",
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
        leadsPerMonth,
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
 * Body: { email, channels, leadsPerMonth }
 */
router.post("/checkout/create-guest", async (req: Request, res: Response) => {
  try {
    const { email, channels, leadsPerMonth } = req.body;
    const emailStr = typeof email === "string" ? email.trim() : "";
    if (!emailStr || !emailStr.includes("@")) {
      return res.status(400).json({ error: "Email válido é obrigatório" });
    }
    if (
      typeof channels !== "number" ||
      typeof leadsPerMonth !== "number" ||
      channels < 1 ||
      channels > 10 ||
      leadsPerMonth < 50 ||
      leadsPerMonth > 1000
    ) {
      return res.status(400).json({
        error: "Canais (1-10) e leadsPerMonth (50-1000) são obrigatórios",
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
      leadsPerMonth,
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
 * Body: { email, channels, leadsPerMonth }
 */
router.post("/checkout/create-guest-wallet", async (req: Request, res: Response) => {
  try {
    const { email, channels: ch, leadsPerMonth: l } = req.body;
    const emailStr = typeof email === "string" ? email.trim() : "";
    const channels = typeof ch === "number" ? ch : parseInt(String(ch), 10);
    const leadsPerMonth = typeof l === "number" ? l : parseInt(String(l), 10);

    if (!emailStr || !emailStr.includes("@")) {
      return res.status(400).json({ error: "Email válido é obrigatório" });
    }
    if (
      Number.isNaN(channels) ||
      Number.isNaN(leadsPerMonth) ||
      channels < 1 ||
      channels > 10 ||
      leadsPerMonth < 50 ||
      leadsPerMonth > 1000
    ) {
      return res.status(400).json({
        error: "Canais (1-10) e leadsPerMonth (50-1000) são obrigatórios",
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
      leadsPerMonth,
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
        pending.leadsPerMonth
      );
      await completePendingSubscription(pending.preapprovalId);

      if (supabaseAdmin) {
        await (supabaseAdmin.from("payments") as any).insert({
          user_id: userId,
          stripe_subscription_id: pending.preapprovalId,
          amount_cents: 0,
          type: "initial_plan",
          channels_added: pending.channelsLimit,
          leads_added: pending.leadsPerMonth,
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
    const userId = req.userId;
    if (!userId || !supabaseAdmin) {
      return res.status(503).json({ error: "Serviço indisponível" });
    }

    const { data: planData, error: planError } = await supabaseAdmin.rpc(
      "get_user_plan_and_usage",
      { p_user_id: userId } as any
    );

    if (planError) {
      console.error("Erro ao buscar plano (RPC):", planError);
      // Fallback: buscar direto na tabela user_plans
      const { data: directData, error: directError } = await supabaseAdmin
        .from("user_plans")
        .select("channels_limit, leads_per_month, leads_audited_this_month, period_end, status")
        .eq("user_id", userId)
        .limit(1)
        .maybeSingle();

      const directRow = directData as UserPlanRow | null;
      const activeRow = !directError && directRow && (directRow.status === "active" || directRow.status == null);
      if (activeRow && directRow && (Number(directRow.channels_limit) || 0) > 0) {
        const channelsLimit = Number(directRow.channels_limit) || 0;
        return res.json({
          channelsLimit,
          leadsPerMonth: Number(directRow.leads_per_month) || 0,
          leadsAuditedThisMonth: Number(directRow.leads_audited_this_month) || 0,
          periodEnd: (directRow.period_end as string) ?? null,
          hasPlan: true,
        });
      }
      return res.status(500).json({ error: "Erro ao buscar plano" });
    }

    const row = (Array.isArray(planData) ? planData[0] : planData) as Record<string, unknown> | null;
    if (!row) {
      // Fallback: plano pode existir com status diferente de 'active'
      const { data: directData, error: directError } = await supabaseAdmin
        .from("user_plans")
        .select("channels_limit, leads_per_month, leads_audited_this_month, period_end, status")
        .eq("user_id", userId)
        .limit(1)
        .maybeSingle();

      const directRow = directData as UserPlanRow | null;
      const activeRow = !directError && directRow && (directRow.status === "active" || directRow.status == null);
      if (activeRow && directRow && (Number(directRow.channels_limit) || 0) > 0) {
        const channelsLimit = Number(directRow.channels_limit) || 0;
        return res.json({
          channelsLimit,
          leadsPerMonth: Number(directRow.leads_per_month) || 0,
          leadsAuditedThisMonth: Number(directRow.leads_audited_this_month) || 0,
          periodEnd: (directRow.period_end as string) ?? null,
          hasPlan: true,
        });
      }

      return res.json({
        channelsLimit: 0,
        leadsPerMonth: 0,
        leadsAuditedThisMonth: 0,
        periodEnd: null,
        hasPlan: false,
      });
    }

    const channelsLimit = Number(row.channels_limit) || 0;
    res.json({
      channelsLimit,
      leadsPerMonth: Number(row.leads_per_month) || 0,
      leadsAuditedThisMonth: Number(row.leads_audited_this_month) || 0,
      periodEnd: (row.period_end as string) ?? null,
      hasPlan: channelsLimit > 0,
    });
  } catch (err: any) {
    console.error("Erro ao buscar plano:", err);
    res.status(500).json({ error: "Erro ao buscar plano" });
  }
});

/**
 * POST /api/usage/increment
 * Incrementa contador de leads auditados
 */
router.post(
  "/usage/increment",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId || !supabaseAdmin) {
        return res.status(503).json({ error: "Serviço indisponível" });
      }

    const { data, error } = await supabaseAdmin.rpc("increment_lead_usage", {
      p_user_id: userId,
    } as any);

      if (error) {
        console.error("Erro ao incrementar uso:", error);
        return res.status(500).json({ error: "Erro ao registrar uso" });
      }

      res.json({ leadsAuditedThisMonth: data ?? 0 });
    } catch (err: any) {
      console.error("Erro ao incrementar uso:", err);
      res.status(500).json({ error: "Erro ao registrar uso" });
    }
  }
);

export default router;
