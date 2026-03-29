import { Router, Request, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  createSubscription,
  createSubscriptionGuest,
  createSubscriptionGuestWithWallet,
  upsertUserPlanFromSubscription,
  extendUserPlanPeriod,
  getUserIdByPreapprovalId,
  getAuthorizedPendingByEmail,
  completePendingSubscription,
  authorizePendingSubscription,
  parseExternalRef,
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
const mpAccessToken = process.env.MP_ACCESS_TOKEN;

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

/**
 * POST /api/checkout/create
 * Cria assinatura recorrente no Mercado Pago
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

      if (!mpAccessToken) {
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
    const { email, channels, leadsPerMonth, card_token_id } = req.body;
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
    const cardTokenId = typeof card_token_id === "string" ? card_token_id.trim() : "";
    if (!cardTokenId) {
      return res.status(400).json({ error: "Dados do cartão são obrigatórios" });
    }

    if (!mpAccessToken) {
      return res.status(503).json({
        error: "Pagamentos não configurados. Contate o suporte.",
      });
    }

    const result = await createSubscriptionGuest({
      email: emailStr,
      channels,
      leadsPerMonth,
      cardTokenId,
    });

    if (result.initPoint) {
      return res.json({ initPoint: result.initPoint });
    }
    res.json({ success: true, preapprovalId: result.preapprovalId });
  } catch (err: any) {
    console.error("Erro ao criar checkout guest:", err);
    res.status(500).json({
      error: err.message || "Erro ao criar checkout",
    });
  }
});

/**
 * POST /api/checkout/create-guest-wallet
 * Cria checkout para pagar com conta Mercado Pago (redirect para MP)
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

    if (!mpAccessToken) {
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

    const mpMessage =
      err?.cause?.[0]?.description ??
      err?.cause?.[0]?.message ??
      err?.message;
    const safeMessage =
      typeof mpMessage === "string" && mpMessage.length > 0
        ? mpMessage
        : "Erro ao gerar link de pagamento";

    res.status(500).json({ error: safeMessage });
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

      await upsertUserPlanFromSubscription(
        userId,
        pending.preapprovalId,
        pending.channelsLimit,
        pending.leadsPerMonth
      );
      await completePendingSubscription(pending.preapprovalId);

      if (supabaseAdmin) {
        await (supabaseAdmin.from("payments") as any).insert({
          user_id: userId,
          mp_preapproval_id: pending.preapprovalId,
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

/**
 * POST /api/webhooks/mercadopago
 * Webhook do Mercado Pago - assinaturas
 * Não exige autenticação (MP chama diretamente)
 */
router.post("/webhooks/mercadopago", async (req: Request, res: Response) => {
  res.status(200).send("OK");

  try {
    const { type, data } = req.body || {};
    if (!type || !data?.id) {
      console.warn("Webhook MP sem type ou data.id");
      return;
    }

    if (type === "subscription_preapproval") {
      const preapprovalId = data.id;
      const { MercadoPagoConfig, PreApproval } = await import("mercadopago");
      const client = new MercadoPagoConfig({
        accessToken: mpAccessToken || "",
      });
      const preApprovalClient = new PreApproval(client);
      const subscription = await preApprovalClient.get({
        id: preapprovalId,
      });

      if (subscription.status !== "authorized") {
        console.log(`Assinatura ${preapprovalId} status: ${subscription.status}`);
        return;
      }

      const parsed = parseExternalRef(subscription.external_reference || "");
      if (!parsed) {
        console.error("external_reference inválido:", subscription.external_reference);
        return;
      }

      if (parsed.isPending) {
        await authorizePendingSubscription(preapprovalId);
        console.log(`Assinatura pendente ${preapprovalId} autorizada - aguardando cadastro`);
        return;
      }

      await upsertUserPlanFromSubscription(
        parsed.userId,
        preapprovalId,
        parsed.channels,
        parsed.leadsPerMonth
      );

      if (supabaseAdmin) {
        await (supabaseAdmin.from("payments") as any).insert({
          user_id: parsed.userId,
          mp_preapproval_id: preapprovalId,
          amount_cents: 0,
          type: "initial_plan",
          channels_added: parsed.channels,
          leads_added: parsed.leadsPerMonth,
          status: "approved",
          metadata: { webhook: "subscription_preapproval" },
        });
      }

      console.log(`Plano criado para usuário ${parsed.userId}`);
    } else if (type === "subscription_authorized_payment") {
      const paymentId = data.id;
      const mpToken = mpAccessToken;
      if (!mpToken) return;

      const paymentRes = await fetch(
        `https://api.mercadopago.com/authorized_payments/${paymentId}`,
        {
          headers: { Authorization: `Bearer ${mpToken}` },
        }
      );
      const paymentData = (await paymentRes.json()) as Record<string, unknown>;
      const preapprovalId = (paymentData.preapproval_id || paymentData.subscription_id) as string;
      if (!preapprovalId) {
        console.warn("Pagamento autorizado sem preapproval_id:", paymentData);
        return;
      }

      const userId = await getUserIdByPreapprovalId(preapprovalId);
      if (!userId) {
        console.warn("Usuário não encontrado para preapproval:", preapprovalId);
        return;
      }

      await extendUserPlanPeriod(userId);

      if (supabaseAdmin) {
        const amountCents = Math.round(
          ((paymentData.transaction_amount as number) || 0) * 100
        );
        await (supabaseAdmin.from("payments") as any).insert({
          user_id: userId,
          mp_payment_id: paymentId,
          mp_preapproval_id: preapprovalId,
          amount_cents: amountCents,
          type: "renewal",
          status: "approved",
          metadata: { webhook: "subscription_authorized_payment" },
        });
      }

      console.log(`Renovação processada para usuário ${userId}`);
    }
  } catch (err) {
    console.error("Erro no webhook Mercado Pago:", err);
  }
});

export default router;
