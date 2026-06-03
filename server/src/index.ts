import "./env.js";
import express, { type Response } from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import { WhatsAppManager } from "./whatsapp-manager.js";
import { WhatsAppInstance, WhatsAppMessage } from "./types.js";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync, mkdirSync } from "fs";
import subscriptionRoutes from "./subscription-routes.js";
import accountMembersRoutes from "./account-members-routes.js";
import instanceRoutes from "./instance-routes.js";
import dashboardShareRoutes from "./dashboard-share-routes.js";
import kanbanRoutes from "./kanban/kanban-routes.js";
import { handleStripeWebhook } from "./stripe-webhook.js";
import { uploadAndGetSignedUrl } from "./media-storage.js";
import { generateDashboardInsights } from "./dashboard-insights.js";
import {
  generateAnalysisJson,
  generateAnalysisText,
} from "./llm-analysis-service.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { createKommoLeadNote, listKommoLeadNotes } from "./kommo-api.js";
import {
  analyzeKommoWidgetPayload,
  buildKommoWidgetNoteText,
  parseKommoWidgetNoteText,
} from "./kommo-widget-analysis-service.js";
import { getPlanAndUsage, incrementAnalysisUsage } from "./usage-service.js";
import {
  looksLikeJwt,
  refreshWidgetSession,
  resolveJwtUserId,
} from "./kommo-widget-auth.js";
import {
  buildKommoAnalysisPayload,
  persistKommoWidgetAnalysis,
} from "./kommo-widget-persistence.js";
import { resolveWidgetActor } from "./kommo-widget-team-service.js";
import kommoWidgetRoutes from "./kommo-widget-routes.js";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  getKommoLeadsSyncStatus,
  syncKommoLeadsForUser,
} from "./kommo-leads-sync.js";
import { fetchKommoLeadChatMessages } from "./kommo-lead-chat-events.js";
import {
  buildKommoOAuthStartUrl,
  completeKommoOAuthCode,
  getKommoApiCredentials,
  getKommoOAuthStatus,
  revokeKommoOAuthInstallation,
} from "./kommo-oauth-service.js";
import { syncAllAccountOwnersFromUserPlans } from "./account-owner-sync.js";
import { getAccountContext } from "./account-context-service.js";

/** Visível na aba Network (resposta) — sem dados sensíveis. */
const setKommoSyncTraceHeaders = (
  res: Response,
  line: string,
  requestId?: string,
) => {
  if (requestId) {
    res.setHeader("X-CoachPro-Request-Id", requestId);
  }
  res.setHeader("X-CoachPro-Kommo-Sync", line.slice(0, 600));
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Criar diretório auth se não existir
const authDir = join(__dirname, "..", "auth");
if (!existsSync(authDir)) {
  mkdirSync(authDir, { recursive: true });
}

const app = express();
const httpServer = createServer(app);
// Permitir CORS: ALLOWED_ORIGINS ou, em dev, qualquer origem (para acessar por IP na rede)
const allowedOriginsList = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim())
  : [
      "http://localhost:3000",
      "http://localhost:5173",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:5173",
      "https://coachpro.ia.br",
      "http://coachpro.ia.br",
    ];
const isDev = process.env.NODE_ENV !== "production";

const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const allowed =
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:") ||
        allowedOriginsList.includes(origin) ||
        (isDev && !process.env.ALLOWED_ORIGINS);
      if (allowed) return callback(null, true);
      callback(new Error("Não permitido pelo CORS"));
    },
    methods: ["GET", "POST"],
    credentials: true,
  },
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const extractBearerToken = (req: express.Request): string => {
  const auth = String(req.headers.authorization || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice("bearer ".length).trim();
  }
  return "";
};

const extractWidgetApiKeyHeader = (req: express.Request): string =>
  String(req.headers["x-coachpro-key"] || "").trim();

const extractWidgetRefreshToken = (req: express.Request): string =>
  String(req.headers["x-coachpro-refresh-token"] || req.body?.refresh_token || "")
    .trim();

const normalizeKommoSubdomain = (value: string): string => {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  const host = raw
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  if (host.endsWith(".kommo.com")) {
    return host.slice(0, -".kommo.com".length);
  }
  return host;
};

const firstNumericMatch = (value: string): number | null => {
  const m = value.match(/\d{3,}/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const extractLeadIdFromUnknown = (value: unknown, depth = 0): number | null => {
  if (depth > 4 || value == null) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    return firstNumericMatch(value);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractLeadIdFromUnknown(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const key of ["lead_id", "leadId", "entity_id", "entityId"]) {
    if (key in value) {
      const found = extractLeadIdFromUnknown(value[key], depth + 1);
      if (found) return found;
    }
  }
  for (const nested of Object.values(value)) {
    const found = extractLeadIdFromUnknown(nested, depth + 1);
    if (found) return found;
  }
  return null;
};

const buildSafeKommoWebhookBody = (raw: unknown): Record<string, unknown> => {
  const leadId = extractLeadIdFromUnknown(raw);
  if (!isRecord(raw)) {
    return {
      redacted: true,
      lead_id: leadId,
      body_type: Array.isArray(raw) ? "array" : typeof raw,
    };
  }
  return {
    redacted: true,
    lead_id: leadId,
    body_type: "object",
    top_level_keys: Object.keys(raw).slice(0, 40),
  };
};

const resolveLatestKommoSubdomainForUser = async (
  userId: string,
): Promise<string> => {
  if (!supabaseAdmin) {
    throw new Error("Supabase não configurado no servidor.");
  }
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("kommo_oauth_installations")
    .select("kommo_subdomain")
    .eq("coachpro_user_id", userId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`Falha ao obter subdomínio Kommo: ${error.message}`);
  }
  const subdomain = normalizeKommoSubdomain(String((data as any)?.kommo_subdomain || ""));
  if (!subdomain) {
    throw new Error(
      "Subdomínio Kommo não encontrado para este usuário. Refaça a conexão OAuth.",
    );
  }
  return subdomain;
};

const resolveActiveKommoSubdomainsForUser = async (
  userId: string,
): Promise<string[]> => {
  if (!supabaseAdmin) {
    throw new Error("Supabase não configurado no servidor.");
  }
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("kommo_oauth_installations")
    .select("kommo_subdomain")
    .eq("coachpro_user_id", userId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(10);

  if (error) {
    throw new Error(
      `Falha ao obter subdomínios Kommo ativos: ${error.message}`,
    );
  }

  const unique = new Set<string>();
  for (const row of Array.isArray(data) ? data : []) {
    const subdomain = normalizeKommoSubdomain(
      String((row as any)?.kommo_subdomain || ""),
    );
    if (subdomain) unique.add(subdomain);
  }

  return Array.from(unique);
};

const resolveSharedKommoOwnerUserId = async (
  subdomainRaw: string,
): Promise<string | null> => {
  const subdomain = normalizeKommoSubdomain(subdomainRaw);
  if (!subdomain || !supabaseAdmin) return null;
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("kommo_oauth_installations")
    .select("coachpro_user_id,status,expires_at")
    .eq("kommo_subdomain", subdomain)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const status = String(data.status || "").toLowerCase();
  const ownerUserId = String(data.coachpro_user_id || "").trim();
  const expiresAt = String(data.expires_at || "").trim();
  const isExpired =
    !expiresAt || new Date(expiresAt).getTime() <= Date.now() + 60_000;
  if (status !== "active" || isExpired || !ownerUserId) return null;
  return ownerUserId;
};

app.use(cors());

app.post(
  "/api/webhooks/stripe",
  express.raw({ type: "application/json" }),
  (req, res) => {
    void handleStripeWebhook(req, res);
  },
);

app.use(express.json());

app.get("/api/integrations/kommo/oauth/start", async (req, res) => {
  try {
    const coachProUserId = String(
      req.query.coachpro_user_id || req.query.user_id || "",
    ).trim();
    const subdomain = normalizeKommoSubdomain(String(req.query.subdomain || ""));
    const returnUrl = String(req.query.return_url || "").trim();
    const url = buildKommoOAuthStartUrl({
      coachProUserId: coachProUserId || null,
      subdomain: subdomain || null,
      returnUrl: returnUrl || null,
    });
    return res.redirect(url);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao iniciar OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.get("/api/integrations/kommo/oauth/callback", async (req, res) => {
  const error = String(req.query.error || "").trim();
  const state = String(req.query.state || "").trim();
  const code = String(req.query.code || "").trim();
  const referer = String(req.query.referer || "").trim();
  const clientIdFromCallback = String(req.query.client_id || "").trim();

  const sendHtmlPostMessage = (
    status: "ok" | "error",
    payload: Record<string, unknown>,
  ) => {
    const payloadJson = JSON.stringify(payload).replace(/</g, "\\u003c");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(status === "ok" ? 200 : 400).send(`<!doctype html>
<html lang="pt-BR">
  <head><meta charset="utf-8"><title>Coach Pro OAuth</title></head>
  <body style="font-family:Arial,sans-serif;padding:14px;">
    <p>${status === "ok" ? "Conexão Kommo concluída." : "Falha na conexão Kommo."}</p>
    <script>
      (function(){
        var data = ${payloadJson};
        try {
          if (window.opener) {
            window.opener.postMessage({
              type: "COACHPRO_KOMMO_OAUTH_DONE",
              payload: data
            }, "*");
          }
        } catch (e) {}
        setTimeout(function(){ window.close(); }, 250);
      })();
    </script>
  </body>
</html>`);
  };

  try {
    if (error) {
      return sendHtmlPostMessage("error", {
        ok: false,
        error,
      });
    }
    if (!state || !code) {
      return sendHtmlPostMessage("error", {
        ok: false,
        error: "Parâmetros OAuth ausentes no callback.",
      });
    }

    const installed = await completeKommoOAuthCode({
      code,
      state,
      referer: referer || null,
      clientIdFromCallback: clientIdFromCallback || null,
    });

    return sendHtmlPostMessage("ok", {
      ok: true,
      installation_id: installed.installationId,
      subdomain: installed.subdomain,
      account_id: installed.accountId,
      coachpro_user_id: installed.coachProUserId,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Erro ao concluir OAuth Kommo.";
    return sendHtmlPostMessage("error", {
      ok: false,
      error: message,
    });
  }
});

app.get("/api/integrations/kommo/oauth/status", async (req, res) => {
  try {
    const status = await getKommoOAuthStatus({
      subdomain: String(req.query.subdomain || "").trim() || null,
      accountId: Number(String(req.query.account_id || "").trim() || 0) || null,
      coachProUserId: String(
        req.query.coachpro_user_id || req.query.user_id || "",
      ).trim(),
    });
    return res.status(200).json(status);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao consultar status OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.post(
  "/api/integrations/kommo/oauth/refresh",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado." });
      }
      const subdomain = normalizeKommoSubdomain(String(req.body?.subdomain || ""));
      if (!subdomain) {
        return res.status(400).json({ error: "subdomain é obrigatório." });
      }
      const credentials = await getKommoApiCredentials({
        subdomain,
        coachProUserId: userId,
      });
      return res.status(200).json({
        ok: true,
        subdomain,
        account_id: credentials.accountId,
        refreshed: true,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Erro ao atualizar token OAuth Kommo.";
      return res.status(500).json({ error: message });
    }
  },
);

app.get("/api/integrations/kommo/webhook/revoke", async (req, res) => {
  try {
    await revokeKommoOAuthInstallation({
      accountId: Number(String(req.query.account_id || "").trim() || 0) || null,
      subdomain: String(req.query.referer || req.query.subdomain || "").trim() || null,
    });
    return res.status(200).json({ ok: true, revoked: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao processar revoke OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.post("/api/integrations/kommo/webhook/revoke", async (req, res) => {
  try {
    await revokeKommoOAuthInstallation({
      accountId: Number(String(req.body?.account_id || "").trim() || 0) || null,
      subdomain: String(req.body?.referer || req.body?.subdomain || "").trim() || null,
    });
    return res.status(200).json({ ok: true, revoked: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao processar revoke OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.get("/integrations/kommo/oauth/start", async (req, res) => {
  try {
    const coachProUserId = String(
      req.query.coachpro_user_id || req.query.user_id || "",
    ).trim();
    const subdomain = normalizeKommoSubdomain(String(req.query.subdomain || ""));
    const returnUrl = String(req.query.return_url || "").trim();
    const url = buildKommoOAuthStartUrl({
      coachProUserId: coachProUserId || null,
      subdomain: subdomain || null,
      returnUrl: returnUrl || null,
    });
    return res.redirect(url);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao iniciar OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.get("/integrations/kommo/oauth/callback", async (req, res) => {
  const error = String(req.query.error || "").trim();
  const state = String(req.query.state || "").trim();
  const code = String(req.query.code || "").trim();
  const referer = String(req.query.referer || "").trim();
  const clientIdFromCallback = String(req.query.client_id || "").trim();

  const sendHtmlPostMessage = (
    status: "ok" | "error",
    payload: Record<string, unknown>,
  ) => {
    const payloadJson = JSON.stringify(payload).replace(/</g, "\\u003c");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(status === "ok" ? 200 : 400).send(`<!doctype html>
<html lang="pt-BR">
  <head><meta charset="utf-8"><title>Coach Pro OAuth</title></head>
  <body style="font-family:Arial,sans-serif;padding:14px;">
    <p>${status === "ok" ? "Conexão Kommo concluída." : "Falha na conexão Kommo."}</p>
    <script>
      (function(){
        var data = ${payloadJson};
        try {
          if (window.opener) {
            window.opener.postMessage({
              type: "COACHPRO_KOMMO_OAUTH_DONE",
              payload: data
            }, "*");
          }
        } catch (e) {}
        setTimeout(function(){ window.close(); }, 250);
      })();
    </script>
  </body>
</html>`);
  };

  try {
    if (error) {
      return sendHtmlPostMessage("error", {
        ok: false,
        error,
      });
    }
    if (!state || !code) {
      return sendHtmlPostMessage("error", {
        ok: false,
        error: "Parâmetros OAuth ausentes no callback.",
      });
    }

    const installed = await completeKommoOAuthCode({
      code,
      state,
      referer: referer || null,
      clientIdFromCallback: clientIdFromCallback || null,
    });

    return sendHtmlPostMessage("ok", {
      ok: true,
      installation_id: installed.installationId,
      subdomain: installed.subdomain,
      account_id: installed.accountId,
      coachpro_user_id: installed.coachProUserId,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Erro ao concluir OAuth Kommo.";
    return sendHtmlPostMessage("error", {
      ok: false,
      error: message,
    });
  }
});

app.get("/integrations/kommo/oauth/status", async (req, res) => {
  try {
    const status = await getKommoOAuthStatus({
      subdomain: String(req.query.subdomain || "").trim() || null,
      accountId: Number(String(req.query.account_id || "").trim() || 0) || null,
      coachProUserId: String(
        req.query.coachpro_user_id || req.query.user_id || "",
      ).trim(),
    });
    return res.status(200).json(status);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao consultar status OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.post(
  "/integrations/kommo/oauth/refresh",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const subdomain = normalizeKommoSubdomain(String(req.body?.subdomain || ""));
    if (!subdomain) {
      return res.status(400).json({ error: "subdomain é obrigatório." });
    }
    const credentials = await getKommoApiCredentials({
      subdomain,
      coachProUserId: userId,
    });
    return res.status(200).json({
      ok: true,
      subdomain,
      account_id: credentials.accountId,
      refreshed: true,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao atualizar token OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
  },
);

app.get("/integrations/kommo/webhook/revoke", async (req, res) => {
  try {
    await revokeKommoOAuthInstallation({
      accountId: Number(String(req.query.account_id || "").trim() || 0) || null,
      subdomain: String(req.query.referer || req.query.subdomain || "").trim() || null,
    });
    return res.status(200).json({ ok: true, revoked: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao processar revoke OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

app.post("/integrations/kommo/webhook/revoke", async (req, res) => {
  try {
    await revokeKommoOAuthInstallation({
      accountId: Number(String(req.body?.account_id || "").trim() || 0) || null,
      subdomain: String(req.body?.referer || req.body?.subdomain || "").trim() || null,
    });
    return res.status(200).json({ ok: true, revoked: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao processar revoke OAuth Kommo.";
    return res.status(500).json({ error: message });
  }
});

/**
 * Endpoint síncrono para o Widget do Kommo CRM.
 * Entrada: { lead_id, historico_bruto }
 * Saída: { output: { perfil_disc, bant, dor_real, erros_conversao, proxima_acao }, ... }
 */
app.post("/api/kommo/widget/analyze", async (req, res) => {
  try {
    const requestedSubdomain = normalizeKommoSubdomain(
      String(req.body?.kommo_subdomain ?? req.body?.kommo_referer ?? ""),
    );
    const sharedOwnerUserId = await resolveSharedKommoOwnerUserId(
      requestedSubdomain,
    );

    const requiredToken = String(process.env.KOMMO_WIDGET_API_KEY || "").trim();
    const bearer = extractBearerToken(req);
    const xApiKey = extractWidgetApiKeyHeader(req);

    let jwtUserId: string | null = null;
    let refreshedSession:
      | {
          access_token: string;
          refresh_token: string;
          expires_at: number;
          user_id: string;
          user_email: string;
        }
      | null = null;

    if (bearer && looksLikeJwt(bearer)) {
      const jwtResult = await resolveJwtUserId(bearer);
      if (!jwtResult.userId) {
        const refreshToken = extractWidgetRefreshToken(req);
        if (refreshToken) {
          const refreshed = await refreshWidgetSession(refreshToken);
          if (refreshed.ok && refreshed.session) {
            refreshedSession = refreshed.session;
            jwtUserId = refreshed.session.user_id;
          } else {
            if (sharedOwnerUserId) {
              jwtUserId = sharedOwnerUserId;
            } else {
              return res.status(401).json({
                error:
                  refreshed.error ||
                  jwtResult.error ||
                  "JWT inválido ou expirado. Faça login novamente no widget.",
              });
            }
          }
        } else {
          if (sharedOwnerUserId) {
            jwtUserId = sharedOwnerUserId;
          } else {
            return res.status(401).json({
              error:
                jwtResult.error ||
                "JWT inválido ou expirado. Faça login novamente no widget.",
            });
          }
        }
      } else {
        jwtUserId = jwtResult.userId;
      }
    } else if (requiredToken) {
      const incoming =
        (bearer && bearer === requiredToken) ||
        (xApiKey && xApiKey === requiredToken);
      if (!incoming && !sharedOwnerUserId) {
        return res.status(401).json({
          error: "Não autorizado para usar endpoint do widget.",
        });
      }
      if (!incoming && sharedOwnerUserId) {
        jwtUserId = sharedOwnerUserId;
      }
    } else if (!jwtUserId && sharedOwnerUserId) {
      jwtUserId = sharedOwnerUserId;
    }

    const leadId = Number(String(req.body?.lead_id ?? "").trim());
    const historicoBruto = String(req.body?.historico_bruto ?? "").trim();
    if (!Number.isFinite(leadId) || leadId <= 0) {
      return res.status(400).json({ error: "lead_id inválido." });
    }
    if (!historicoBruto) {
      return res.status(400).json({ error: "historico_bruto é obrigatório." });
    }

    const leadName = String(req.body?.lead_name ?? "").trim();
    const kommoSubdomain = requestedSubdomain;
    const idempotencyKey = String(
      req.body?.idempotency_key ||
        `kommo_widget:${jwtUserId || "legacy"}:${leadId}:${new Date().toISOString()}`,
    ).trim();

    if (!kommoSubdomain) {
      return res.status(400).json({
        error:
          "Subdomínio Kommo ausente. Reabra o widget e refaça a conexão OAuth.",
      });
    }

    const kommoUserId = Number(String(req.body?.kommo_user_id ?? "").trim());
    const jwtActorId = jwtUserId || null;

    let widgetActor;
    try {
      widgetActor = await resolveWidgetActor({
        authUserId: jwtActorId,
        authEmail: refreshedSession?.user_email,
        subdomain: kommoSubdomain,
        kommoUserId: Number.isFinite(kommoUserId) && kommoUserId > 0 ? kommoUserId : null,
      });
    } catch (actorErr: unknown) {
      const message =
        actorErr instanceof Error
          ? actorErr.message
          : "Não foi possível identificar o usuário Coach Pro.";
      return res.status(401).json({ error: message });
    }

    if (!widgetActor.canRunAnalysis) {
      return res.status(403).json({
        error:
          "Este usuário não tem permissão para executar análises no Coach Pro. Peça ao administrador para habilitar em Equipe.",
      });
    }

    const widgetUserId = widgetActor.workspaceUserId;

    const kommoOauthStatus = await getKommoOAuthStatus({
      subdomain: kommoSubdomain,
      coachProUserId: widgetUserId,
    });
    if (!kommoOauthStatus.connected) {
      return res.status(403).json({
        error:
          "Conta Kommo sem OAuth ativo para este usuário. Conecte em Configurações do widget.",
        kommo_oauth_status: kommoOauthStatus.status,
      });
    }

    const plan = await getPlanAndUsage(widgetUserId);
    if (!plan.hasPlan || plan.currentUsages <= 0) {
      return res.status(402).json({
        error:
          "Assinatura Coach Pro sem créditos para análise. Atualize seu plano para continuar.",
      });
    }

    const kommoApiCredentials = await getKommoApiCredentials({
      subdomain: kommoSubdomain,
      coachProUserId: widgetUserId,
    });

    const analysis = await analyzeKommoWidgetPayload(leadId, historicoBruto);
    const noteText = buildKommoWidgetNoteText(
      leadId,
      analysis.output,
      analysis.usedFallback,
    );

    const noteResult = await createKommoLeadNote({
      leadId,
      noteText,
      overrideConfig: {
        baseUrl: kommoApiCredentials.baseUrl,
        bearerToken: kommoApiCredentials.bearerToken,
      },
    });

    let analysesUsedThisMonth: number | null = null;
    let usageTrackingError: string | null = null;

    if (widgetUserId) {
      try {
        analysesUsedThisMonth = await incrementAnalysisUsage({
          userId: widgetUserId,
          source: "kommo_widget",
          instanceId: "kommo",
          idempotencyKey,
          metadata: {
            route: "/api/kommo/widget/analyze",
            kommo_lead_id: leadId,
            kommo_user_id: kommoUserId > 0 ? kommoUserId : null,
            actor_user_id: widgetActor.actorUserId,
            resolved_via: widgetActor.resolvedVia,
            fallback_used: analysis.usedFallback,
          },
        });
      } catch (err: unknown) {
        usageTrackingError =
          err instanceof Error ? err.message : "Erro ao contabilizar análise.";
      }
    }

    let conversationId: string | null = null;
    let analysisId: string | null = null;
    let analysisSaved = false;
    let persistenceError: string | null = null;

    if (widgetUserId) {
      const persist = await persistKommoWidgetAnalysis({
        userId: widgetUserId,
        leadId,
        leadName,
        historicoBruto,
        output: analysis.output,
        idempotencyKey,
      });
      conversationId = persist.conversationId;
      analysisId = persist.analysisId;
      analysisSaved = persist.analysisSaved;
      persistenceError = persist.persistenceError ?? null;
    }

    return res.status(200).json({
      output: analysis.output,
      lead_id: leadId,
      note_posted: noteResult.ok,
      note_details: noteResult.data,
      fallback_used: analysis.usedFallback,
      fallback_reason: analysis.fallbackReason ?? null,
      kommo_subdomain: kommoSubdomain,
      kommo_oauth_status: "active",
      analyses_used_this_month: analysesUsedThisMonth,
      usage_tracking_error: usageTrackingError,
      conversation_id: conversationId,
      analysis_id: analysisId,
      analysis_saved: analysisSaved,
      persistence_error: persistenceError,
      workspace_user_id: widgetUserId,
      actor_user_id: widgetActor.actorUserId,
      resolved_via: widgetActor.resolvedVia,
      refreshed_session: refreshedSession,
    });
  } catch (error: any) {
    return res.status(500).json({
      error: error?.message || "Erro inesperado ao processar análise do widget.",
    });
  }
});

app.post("/api/kommo/widget/session/refresh", async (req, res) => {
  try {
    const refreshToken = extractWidgetRefreshToken(req);
    if (!refreshToken) {
      return res.status(400).json({ error: "refresh_token é obrigatório." });
    }
    const refreshed = await refreshWidgetSession(refreshToken);
    if (!refreshed.ok || !refreshed.session) {
      return res
        .status(401)
        .json({ error: refreshed.error || "Não foi possível renovar a sessão." });
    }
    return res.status(200).json({
      ok: true,
      session: refreshed.session,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Erro ao renovar sessão do widget.";
    return res.status(500).json({ error: message });
  }
});

/**
 * Cria nota no lead diretamente na API do Kommo usando OAuth ativo do utilizador.
 * Tenta todos os subdomínios OAuth ativos (como o GET de notas) e fallback global KOMMO_*.
 */
app.post("/api/kommo/leads/:leadId/notes", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = String(req.userId || "").trim();
    if (!userId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const leadId = Number(String(req.params.leadId || "").trim());
    if (!Number.isFinite(leadId) || leadId <= 0) {
      return res.status(400).json({ error: "leadId invalido." });
    }

    const noteText = String(req.body?.note_text || "").trim();
    if (!noteText) {
      return res.status(400).json({ error: "note_text e obrigatorio." });
    }

    const requestedSubdomain = normalizeKommoSubdomain(
      String(req.query.subdomain || ""),
    );
    let subdomains: string[] = [];
    try {
      subdomains = requestedSubdomain
        ? [requestedSubdomain]
        : await resolveActiveKommoSubdomainsForUser(userId);
    } catch (error: any) {
      console.warn(
        "[kommo/leads/notes POST] falha ao resolver subdomínios:",
        error?.message || error,
      );
    }

    let firstError: { status: number; data: unknown; subdomain?: string } | null =
      null;
    let successSubdomain = "";

    for (const subdomain of subdomains) {
      try {
        const credentials = await getKommoApiCredentials({
          subdomain,
          coachProUserId: userId,
        });
        const result = await createKommoLeadNote({
          leadId,
          noteText,
          overrideConfig: {
            baseUrl: credentials.baseUrl,
            bearerToken: credentials.bearerToken,
          },
        });
        if (result.ok) {
          successSubdomain = subdomain;
          return res.status(200).json({
            success: true,
            lead_id: leadId,
            subdomain: successSubdomain,
            kommo: result.data,
          });
        }
        if (!firstError) {
          firstError = {
            status: result.status,
            data: result.data,
            subdomain,
          };
        }
      } catch (error: any) {
        if (!firstError) {
          firstError = {
            status: 500,
            data: { subdomain, message: error?.message || "Erro OAuth Kommo." },
          };
        }
      }
    }

    const fallbackResult = await createKommoLeadNote({ leadId, noteText });
    if (fallbackResult.ok) {
      return res.status(200).json({
        success: true,
        lead_id: leadId,
        subdomain: "global",
        kommo: fallbackResult.data,
      });
    }

    if (!firstError) {
      firstError = {
        status: fallbackResult.status,
        data: fallbackResult.data,
      };
    }

    return res.status(firstError?.status || 500).json({
      error: "Falha ao criar nota no Kommo.",
      details: firstError?.data || null,
    });
  } catch (error: any) {
    res.status(500).json({
      error: error?.message || "Erro inesperado ao enviar nota para o Kommo.",
    });
  }
});

/**
 * Lista notas do lead no Kommo (para exibir no histórico do chat sem guardar conversas).
 */
app.get(
  "/api/kommo/leads/:leadId/notes",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = String(req.userId || "").trim();
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado." });
      }
      const leadId = Number(String(req.params.leadId || "").trim());
      if (!Number.isFinite(leadId) || leadId <= 0) {
        return res.status(400).json({ error: "leadId inválido." });
      }

      const requestedSubdomain = normalizeKommoSubdomain(
        String(req.query.subdomain || ""),
      );
      let subdomains: string[] = [];
      try {
        subdomains = requestedSubdomain
          ? [requestedSubdomain]
          : await resolveActiveKommoSubdomainsForUser(userId);
      } catch (error: any) {
        console.warn(
          "[kommo/leads/notes] falha ao resolver subdomínios ativos:",
          error?.message || error,
        );
      }

      let selectedSubdomain = subdomains[0];
      let selectedNotes: Array<{
        id: string;
        createdAt: string | null;
        text: string;
      }> = [];
      let firstError: { status: number; data: unknown } | null = null;

      for (const subdomain of subdomains) {
        let notesResult: Awaited<ReturnType<typeof listKommoLeadNotes>> | null =
          null;
        try {
          const credentials = await getKommoApiCredentials({
            subdomain,
            coachProUserId: userId,
          });
          notesResult = await listKommoLeadNotes({
            leadId,
            limit: 200,
            overrideConfig: {
              baseUrl: credentials.baseUrl,
              bearerToken: credentials.bearerToken,
            },
          });
        } catch (error: any) {
          if (!firstError) {
            firstError = {
              status: 500,
              data: { subdomain, message: error?.message || "Erro ao obter credenciais Kommo." },
            };
          }
          console.warn(
            `[kommo/leads/notes] credenciais inválidas para subdomínio ${subdomain}:`,
            error?.message || error,
          );
          continue;
        }

        if (!notesResult || !notesResult.ok) {
          if (!firstError) {
            firstError = {
              status: notesResult?.status || 500,
              data: notesResult?.data || null,
            };
          }
          continue;
        }

        const notes = Array.isArray(notesResult.notes) ? notesResult.notes : [];
        selectedSubdomain = subdomain;
        selectedNotes = notes;
        if (notes.length > 0) {
          break;
        }
      }

      // Fallback: usa credenciais globais de ambiente (KOMMO_*) quando OAuth por subdomínio não resolve.
      if (!selectedNotes.length) {
        try {
          const fallbackResult = await listKommoLeadNotes({
            leadId,
            limit: 200,
          });
          if (fallbackResult.ok) {
            const fallbackNotes = Array.isArray(fallbackResult.notes)
              ? fallbackResult.notes
              : [];
            if (fallbackNotes.length > 0) {
              selectedSubdomain = selectedSubdomain || "global";
              selectedNotes = fallbackNotes;
            }
          } else if (!firstError) {
            firstError = {
              status: fallbackResult.status || 500,
              data: fallbackResult.data,
            };
          }
        } catch (error: any) {
          if (!firstError) {
            firstError = {
              status: 500,
              data: { message: error?.message || "Falha no fallback global Kommo." },
            };
          }
        }
      }

      if (!selectedNotes.length && firstError && requestedSubdomain) {
        return res.status(firstError.status).json({
          error: "Falha ao listar notas do lead no Kommo.",
          details: firstError.data,
        });
      }

      if (!selectedSubdomain) {
        selectedSubdomain = requestedSubdomain || "unknown";
      }

      return res.status(200).json({
        ok: true,
        lead_id: leadId,
        subdomain: selectedSubdomain,
        count: selectedNotes.length,
        notes: selectedNotes.map((n) => ({
          id: n.id,
          created_at: n.createdAt,
          text: n.text,
        })),
      });
    } catch (error: any) {
      return res.status(500).json({
        error: error?.message || "Erro inesperado ao listar notas no Kommo.",
      });
    }
  },
);

app.get(
  "/api/kommo/leads/:leadId/widget-analysis-note",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const authUserId = String(req.userId || "").trim();
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado." });
      }
      const accountContext = await getAccountContext(authUserId, req.userEmail);
      const userId = accountContext.workspaceUserId;
      const leadId = Number(String(req.params.leadId || "").trim());
      if (!Number.isFinite(leadId) || leadId <= 0) {
        return res.status(400).json({ error: "leadId inválido." });
      }

      let subdomain = normalizeKommoSubdomain(String(req.query.subdomain || ""));
      if (!subdomain && supabaseAdmin) {
        const { data: install } = await supabaseAdmin
          .from("kommo_oauth_installations")
          .select("kommo_subdomain")
          .eq("coachpro_user_id", userId)
          .eq("status", "active")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        subdomain = normalizeKommoSubdomain(String((install as any)?.kommo_subdomain || ""));
      }
      if (!subdomain) {
        return res.status(400).json({
          error:
            "Subdomínio Kommo não encontrado para este usuário. Refaça a conexão OAuth.",
        });
      }

      const credentials = await getKommoApiCredentials({
        subdomain,
        coachProUserId: userId,
      });
      const notesResult = await listKommoLeadNotes({
        leadId,
        limit: 100,
        overrideConfig: {
          baseUrl: credentials.baseUrl,
          bearerToken: credentials.bearerToken,
        },
      });
      if (!notesResult.ok) {
        return res.status(notesResult.status || 500).json({
          error: "Falha ao buscar notas do lead no Kommo.",
          details: notesResult.data,
        });
      }

      const notes = Array.isArray(notesResult.notes) ? notesResult.notes : [];
      const target = notes.find((n) =>
        String(n.text || "").includes("Coach Pro - Analise via Widget Kommo"),
      );
      if (!target) {
        return res.status(200).json({
          ok: true,
          found: false,
          lead_id: leadId,
          subdomain,
        });
      }

      const parsed = parseKommoWidgetNoteText(target.text);
      if (!parsed) {
        return res.status(200).json({
          ok: true,
          found: false,
          lead_id: leadId,
          subdomain,
        });
      }

      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Supabase não configurado." });
      }
      const db = supabaseAdmin as any;
      const contactJid = `kommo:${leadId}`;
      const { data: convRows, error: convErr } = await db
        .from("conversations")
        .upsert(
          {
            user_id: userId,
            instance_id: "kommo",
            contact_jid: contactJid,
            contact_name: `Lead ${leadId}`,
            last_message: "Análise sincronizada da nota do widget Kommo",
            last_message_timestamp: Date.now(),
          },
          { onConflict: "user_id,instance_id,contact_jid" },
        )
        .select("id")
        .limit(1);
      if (convErr || !convRows?.[0]?.id) {
        return res
          .status(500)
          .json({ error: convErr?.message || "Falha ao preparar conversa Kommo." });
      }
      const conversationId = String(convRows[0].id);
      const noteStamp = target.createdAt || parsed.generatedAt || new Date().toISOString();
      const idempotencyKey = `kommo_widget_note:${leadId}:${target.id || noteStamp}`;
      const payload = buildKommoAnalysisPayload(parsed.output, idempotencyKey, {
        timestamp: new Date(noteStamp).toLocaleString("pt-BR"),
        promptUsed: "Análise Kommo Widget (nota CRM)",
      });

      const { data: existingRows } = await db
        .from("conversation_analyses")
        .select("id,payload")
        .eq("user_id", userId)
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(100);
      const exists = Array.isArray(existingRows)
        ? existingRows.some(
            (row: any) =>
              String((row?.payload || {})?.id || "").trim() === idempotencyKey,
          )
        : false;

      let analysisId: string | null = null;
      if (!exists) {
        const { data: inserted, error: insertErr } = await db
          .from("conversation_analyses")
          .insert({
            conversation_id: conversationId,
            user_id: userId,
            payload,
          })
          .select("id")
          .limit(1);
        if (insertErr) {
          return res
            .status(500)
            .json({ error: insertErr.message || "Falha ao salvar análise no banco." });
        }
        analysisId = String(inserted?.[0]?.id || "");
      }

      const payloadObj = payload as Record<string, any>;
      return res.status(200).json({
        ok: true,
        found: true,
        lead_id: leadId,
        subdomain,
        note_id: target.id,
        note_created_at: noteStamp,
        conversation_id: conversationId,
        analysis_id: analysisId,
        already_saved: exists,
        analysis_entry: {
          id: String(payloadObj.id || idempotencyKey),
          timestamp: String(payloadObj.timestamp || ""),
          promptUsed: String(payloadObj.promptUsed || "Análise Kommo Widget (nota CRM)"),
          result: payloadObj.result || {
            score: 0,
            strengths: [],
            improvements: [],
            coachingTips: "",
          },
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        error:
          error?.message ||
          "Erro inesperado ao sincronizar nota de análise do widget no lead.",
      });
    }
  },
);

/**
 * Webhook Kommo/CRM (sem auth JWT).
 * Valida `:secret` na tabela `webhooks_kommo` e registra evento bruto em `webhooks_events`.
 */
app.post("/api/webhooks/kommo/:secret", async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          "Supabase admin não configurado. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
      });
    }

    const secret = String(req.params.secret || "").trim();
    if (!secret) {
      return res.status(400).json({ error: "Secret ausente na URL." });
    }

    // Supabase Admin sem tipagem das tabelas custom: usar cast explícito para evitar `never`.
    const db = supabaseAdmin as any;

    const { data: hookRow, error: hookErr } = await db
      .from("webhooks_kommo")
      .select("id, user_id, status")
      .eq("secret", secret)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

    if (hookErr) {
      return res.status(500).json({ error: `Erro ao validar webhook: ${hookErr.message}` });
    }
    if (!hookRow?.user_id) {
      return res.status(401).json({ error: "Webhook inválido ou desativado." });
    }

    const envelope = Array.isArray(req.body) ? req.body[0] : req.body;
    const envelopeObj = isRecord(envelope) ? envelope : {};

    const headersPayload = isRecord(envelopeObj.headers)
      ? envelopeObj.headers
      : (req.headers as unknown as Record<string, unknown>);
    const paramsPayload = isRecord(envelopeObj.params)
      ? envelopeObj.params
      : {};
    const queryPayload = isRecord(envelopeObj.query)
      ? envelopeObj.query
      : (req.query as unknown as Record<string, unknown>);
    const bodyPayload =
      Object.prototype.hasOwnProperty.call(envelopeObj, "body")
        ? envelopeObj.body
        : req.body;
    const safeBodyPayload = buildSafeKommoWebhookBody(bodyPayload);

    const xfwd = req.headers["x-forwarded-for"];
    const sourceIp =
      (Array.isArray(xfwd) ? xfwd[0] : xfwd)?.split(",")[0]?.trim() ||
      (req.headers["x-real-ip"] as string | undefined) ||
      req.ip ||
      null;
    const userAgent = (req.headers["user-agent"] as string | undefined) || null;

    const { error: logErr } = await db.from("webhooks_events").insert({
      user_id: String(hookRow.user_id),
      provider: "kommo",
      received_at: new Date().toISOString(),
      headers: headersPayload,
      params: paramsPayload,
      query: queryPayload,
      body: safeBodyPayload,
      source_ip: sourceIp,
      user_agent: userAgent,
      status: "processed",
      error: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    if (logErr) {
      return res.status(500).json({ error: `Erro ao salvar evento: ${logErr.message}` });
    }

    res.status(200).json({ success: true, provider: "kommo" });
  } catch (error: any) {
    res.status(500).json({
      error: error?.message || "Erro inesperado ao processar webhook Kommo.",
    });
  }
});

/**
 * Estado da importação inicial de leads Kommo (para não repetir a cada login).
 */
app.get(
  "/api/kommo/sync-leads/status",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado." });
      }
      const status = await getKommoLeadsSyncStatus(userId);
      return res.status(200).json({
        completed: status.completed,
        hasMore: status.hasMore,
        nextPage: status.nextPage,
        totalSynced: status.totalSynced,
        lastSyncAt: status.lastSyncAt,
        lastError: null,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ error: message });
    }
  },
);

/**
 * Sincroniza leads do Kommo (API v4) para `conversations` — upsert sem duplicar; retoma se incompleto.
 * Requer JWT + webhook Kommo ativo para o utilizador + env KOMMO_* no servidor.
 */
app.post(
  "/api/kommo/sync-leads",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const requestId = String(
      req.get("x-request-id") || req.get("X-Request-Id") || "",
    ).trim();
    try {
      const userId = req.userId;
      if (!userId) {
        setKommoSyncTraceHeaders(
          res,
          "blocked;reason=unauthorized",
          requestId || undefined,
        );
        return res.status(401).json({ error: "Não autenticado." });
      }

      if (!supabaseAdmin) {
        setKommoSyncTraceHeaders(
          res,
          "blocked;reason=supabase_admin_missing",
          requestId || undefined,
        );
        return res.status(503).json({
          error: "Supabase não configurado no servidor.",
        });
      }

      const db = supabaseAdmin as any;
      const { data: hook, error: hookErr } = await db
        .from("webhooks_kommo")
        .select("status")
        .eq("user_id", userId)
        .maybeSingle();

      if (hookErr) {
        setKommoSyncTraceHeaders(
          res,
          `error;reason=db_hook_query;detail=${hookErr.message.slice(0, 120)}`,
          requestId || undefined,
        );
        return res.status(500).json({ error: hookErr.message });
      }

      const st = String(hook?.status || "").toLowerCase();
      if (!hook || st !== "active") {
        setKommoSyncTraceHeaders(
          res,
          `blocked;reason=webhook_not_active;status=${st || "none"}`,
          requestId || undefined,
        );
        console.warn(
          `[kommo/sync-leads] 403 user=${userId} hookStatus=${st || "none"} requestId=${requestId || "—"}`,
        );
        return res.status(403).json({
          error:
            "Ative o Kommo CRM em Ajustes (webhook) antes de sincronizar os leads.",
        });
      }

      const t0 = Date.now();
      const result = await syncKommoLeadsForUser(userId);
      const ms = Date.now() - t0;
      console.log(
        `[kommo/sync-leads] user=${userId} ok=${result.ok} synced=${result.synced} pages=${result.pages} ${ms}ms requestId=${requestId || "—"}`,
      );
      if (!result.ok) {
        const errShort = (result.error ?? "unknown").replace(/\s+/g, " ").slice(0, 180);
        setKommoSyncTraceHeaders(
          res,
          `error;synced=${result.synced};pages=${result.pages};ms=${ms};detail=${errShort}`,
          requestId || undefined,
        );
        return res.status(502).json({
          ok: false,
          synced: result.synced,
          pages: result.pages,
          error: result.error ?? "Falha na sincronização.",
        });
      }

      setKommoSyncTraceHeaders(
        res,
        `ok;synced=${result.synced};pages=${result.pages};ms=${ms}`,
        requestId || undefined,
      );
      return res.status(200).json({
        ok: true,
        synced: result.synced,
        pages: result.pages,
        skipped: result.skipped === true,
        completed: result.completed === true,
        hasMore: result.hasMore === true,
        totalSynced: result.totalSynced,
        nextPage: result.nextPage,
        message: result.message,
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "Erro ao sincronizar leads Kommo.";
      setKommoSyncTraceHeaders(
        res,
        `error;reason=exception;detail=${msg.slice(0, 180)}`,
        requestId || undefined,
      );
      return res.status(500).json({ error: msg });
    }
  },
);

/**
 * Mensagens de chat do lead (Kommo: eventos e/ou Chats API Amojo).
 * Não persiste texto em `messages` — só devolve JSON para o cliente renderizar (igual regra WhatsApp local).
 */
app.get(
  "/api/kommo/leads/:leadId/messages",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado." });
      }

      const leadId = parseInt(String(req.params.leadId), 10);
      if (!Number.isFinite(leadId) || leadId <= 0) {
        return res.status(400).json({ error: "leadId inválido." });
      }

      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Supabase não configurado no servidor." });
      }

      const db = supabaseAdmin as any;
      const { data: hook, error: hookErr } = await db
        .from("webhooks_kommo")
        .select("status")
        .eq("user_id", userId)
        .maybeSingle();

      if (hookErr) {
        return res.status(500).json({ error: hookErr.message });
      }

      const st = String(hook?.status || "").toLowerCase();
      if (!hook || st !== "active") {
        res.setHeader(
          "X-CoachPro-Kommo-Messages",
          `lead=${leadId};error=webhook_inactive`,
        );
        return res.status(403).json({
          error:
            "Ative o Kommo CRM em Ajustes (webhook) antes de carregar mensagens.",
        });
      }

      const chat = await fetchKommoLeadChatMessages(leadId);
      if (!chat.ok) {
        res.setHeader(
          "X-CoachPro-Kommo-Messages",
          `lead=${leadId};error=kommo_events`,
        );
        return res.status(502).json({
          ok: false,
          error: chat.error ?? "Falha ao obter eventos de chat no Kommo.",
        });
      }

      console.log(
        `[kommo/leads/messages] user=${userId} lead=${leadId} count=${chat.lines.length} (sem persistência BD)`,
      );

      res.setHeader(
        "X-CoachPro-Kommo-Messages",
        `count=${chat.lines.length};lead=${leadId};persist=skipped`,
      );

      return res.json({
        ok: true,
        count: chat.lines.length,
        messages: chat.lines.map((l) => ({
          id: l.eventId,
          sender: l.sender,
          body: l.text,
          timestamp: Math.round(l.rawTs),
        })),
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "Erro ao carregar mensagens Kommo.";
      return res.status(500).json({ error: msg });
    }
  },
);

app.use("/api", subscriptionRoutes);
app.use("/api", accountMembersRoutes);
app.use("/api/instances", instanceRoutes);
app.use("/api", dashboardShareRoutes);
app.use("/api/kanban", kanbanRoutes);
app.use("/api/kommo/widget", kommoWidgetRoutes);

const whatsappManager = new WhatsAppManager(authDir);

// Event listeners do WhatsApp Manager
whatsappManager.on("qr", (instanceId: string, qrCode: string) => {
  io.emit("qr", { instanceId, qrCode });
});

whatsappManager.on("connected", (instanceId: string, phoneNumber?: string) => {
  console.log(`📡 Emitindo evento 'connected' para instância ${instanceId}`);
  io.emit("connected", { instanceId, phoneNumber });
});

whatsappManager.on("disconnected", (instanceId: string) => {
  io.emit("disconnected", { instanceId });
});

whatsappManager.on(
  "message",
  (instanceId: string, message: WhatsAppMessage) => {
    console.log(
      `📤 Enviando mensagem via WebSocket para instância ${instanceId}:`,
      message.body.substring(0, 50),
    );
    io.emit("message", { instanceId, message });
  },
);

whatsappManager.on(
  "historyBatch",
  (instanceId: string, batches: Array<{ sessionId: string; contactName: string; contactJid: string; messages: WhatsAppMessage[] }>) => {
    console.log(
      `📚 Enviando lote de histórico via WebSocket: ${batches.length} conversas para instância ${instanceId}`,
    );
    io.emit("historyBatch", { instanceId, batches });
  },
);

whatsappManager.on("error", (instanceId: string, error: any) => {
  io.emit("error", { instanceId, error: error.message });
});

whatsappManager.on("historySyncStarted", (instanceId: string) => {
  io.emit("historySyncStarted", { instanceId });
});

whatsappManager.on(
  "historySyncComplete",
  (instanceId: string, data: { chatsCount: number; contactsCount: number; messagesCount: number; syncType: any }) => {
    io.emit("historySyncComplete", { instanceId, ...data });
  },
);

// Ao conectar um novo cliente, reenviar histórico em cache; se cache vazio, solicitar ao dispositivo
io.on("connection", (socket) => {
  const instances = whatsappManager.getAllInstances();
  for (const inst of instances) {
    if (inst.status !== "connected") continue;
    const batches = whatsappManager.getCachedHistoryBatch(inst.id);
    if (batches && batches.length > 0) {
      socket.emit("historyBatch", { instanceId: inst.id, batches });
      console.log(
        `📚 Histórico em cache reenviado ao novo cliente: ${batches.length} conversas (instância ${inst.id})`,
      );
    } else {
      // Cache vazio: histórico inicial virá automaticamente pelo evento messaging-history.set (Baileys)
      // após a conexão estar aberta; não chamamos fetchMessageHistory sem chat (não suportado pela API).
      console.log(`📥 Cache vazio para ${inst.id}; histórico virá via messaging-history.set quando disponível.`);
    }
  }
});

// Rotas REST API

const getWorkspaceInstanceIdSet = async (
  workspaceUserId: string,
): Promise<Set<string>> => {
  if (!supabaseAdmin) return new Set();
  const { data, error } = await supabaseAdmin
    .from("instances")
    .select("instance_id")
    .eq("user_id", workspaceUserId);
  if (error) throw error;
  return new Set(
    (data || []).map((row) =>
      String((row as { instance_id?: string }).instance_id ?? "").trim(),
    ),
  );
};

const resolveWorkspaceUserIdFromRequest = async (
  req: AuthenticatedRequest,
): Promise<string | null> => {
  const authUserId = String(req.userId || "").trim();
  if (!authUserId) return null;
  const context = await getAccountContext(authUserId, req.userEmail);
  return context.workspaceUserId;
};

const instanceBelongsToWorkspace = async (
  workspaceUserId: string,
  instanceId: string,
): Promise<boolean> => {
  const allowed = await getWorkspaceInstanceIdSet(workspaceUserId);
  return allowed.has(instanceId);
};

// Criar nova instância (apenas utilizador autenticado)
app.post("/api/instances", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const authUserId = String(req.userId || "").trim();
    if (!authUserId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const context = await getAccountContext(authUserId, req.userEmail);
    const workspaceUserId = context.workspaceUserId;

    const { name } = req.body;
    const instanceId = `instance-${Date.now()}-${Math.random().toString(36).substring(7)}`;

    const instance = await whatsappManager.createInstance(
      instanceId,
      name || `Instância ${instanceId.slice(-6)}`,
    );

    if (supabaseAdmin) {
      const now = new Date().toISOString();
      await (supabaseAdmin.from("instances") as any).upsert(
        {
          user_id: workspaceUserId,
          instance_id: instanceId,
          name: instance.name,
          status: "connecting",
          phone_number: null,
          connected_at: null,
          updated_at: now,
        },
        { onConflict: "user_id,instance_id" },
      );
    }

    res.json(instance);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Listar instâncias WhatsApp do workspace autenticado (não expõe sessões de outros utilizadores)
app.get("/api/instances", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const authUserId = String(req.userId || "").trim();
    if (!authUserId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const context = await getAccountContext(authUserId, req.userEmail);
    const workspaceUserId = context.workspaceUserId;

    const allowedIds = await getWorkspaceInstanceIdSet(workspaceUserId);

    const instances = whatsappManager
      .getAllInstances()
      .filter((inst) => allowedIds.has(inst.id));
    res.json(instances);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Obter instância específica (apenas do workspace autenticado)
app.get("/api/instances/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const workspaceUserId = await resolveWorkspaceUserIdFromRequest(req);
    if (!workspaceUserId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const instanceId = String(req.params.id || "").trim();
    if (!(await instanceBelongsToWorkspace(workspaceUserId, instanceId))) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }
    const instance = whatsappManager.getInstance(instanceId);
    if (!instance) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }
    res.json(instance);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Endpoint para buscar QR Code rapidamente (polling)
app.get("/api/instances/:id/qr", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const workspaceUserId = await resolveWorkspaceUserIdFromRequest(req);
    if (!workspaceUserId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const instanceId = String(req.params.id || "").trim();
    if (!(await instanceBelongsToWorkspace(workspaceUserId, instanceId))) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }
    const instance = whatsappManager.getInstance(instanceId);
    if (!instance) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }

    res.json({
      qrCode: instance.qrCode,
      status: instance.status,
      hasQR: !!instance.qrCode,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Deletar instância (apenas do workspace autenticado)
app.delete("/api/instances/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const workspaceUserId = await resolveWorkspaceUserIdFromRequest(req);
    if (!workspaceUserId) {
      return res.status(401).json({ error: "Não autenticado." });
    }
    const instanceId = String(req.params.id || "").trim();
    if (!(await instanceBelongsToWorkspace(workspaceUserId, instanceId))) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }
    const deleted = await whatsappManager.deleteInstance(instanceId);
    if (!deleted) {
      return res.status(404).json({ error: "Instância não encontrada" });
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Enviar mensagem
app.post("/api/instances/:id/send", async (req, res) => {
  try {
    const { to, message } = req.body;
    if (!to || !message) {
      return res
        .status(400)
        .json({ error: 'Campos "to" e "message" são obrigatórios' });
    }

    const success = await whatsappManager.sendMessage(
      req.params.id,
      to,
      message,
    );
    if (!success) {
      return res
        .status(400)
        .json({ error: "Não foi possível enviar a mensagem" });
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Pedido de histórico: Baileys envia o histórico inicial via evento "messaging-history.set" após connection open.
// fetchMessageHistory do Baileys é por chat (exige oldestMsgKey); sem chatJid retornamos success e o cliente
// recebe os dados via WebSocket (historyBatch) quando o sync terminar.
const DEBUG_LOG_PATH = "/var/www/coach-pro-ai/.cursor/debug-e67c65.log";
app.post("/api/instances/:id/fetch-history", async (req, res) => {
  const fs = await import("fs");
  try {
    const { id } = req.params;
    const count = Math.min(
      Math.max(Number(req.body?.count) || 50, 1),
      500,
    );
    const chatJid = (req.body?.chatJid as string)?.trim();
    const oldestMsgKey = req.body?.oldestMsgKey as
      | { remoteJid: string; fromMe: boolean; id: string }
      | undefined;
    const oldestMsgTimestamp = req.body?.oldestMsgTimestamp as number | undefined;
    // #region agent log
    fs.appendFileSync(DEBUG_LOG_PATH, JSON.stringify({ sessionId: "e67c65", location: "index.ts:fetch-history:entry", message: "fetch-history route hit", data: { id, count }, timestamp: Date.now(), hypothesisId: "H3" }) + "\n");
    // #endregion

    const success = await whatsappManager.fetchMessageHistory(
      id,
      count,
      chatJid,
      oldestMsgKey,
      oldestMsgTimestamp,
    );

    /** Reaproveitar o último lote já processado quando o cliente liga/Reativar antes de novo messaging-history.set. */
    const cachedBatch = whatsappManager.getCachedHistoryBatch(id);
    if (cachedBatch && cachedBatch.length > 0) {
      io.emit("historyBatch", { instanceId: id, batches: cachedBatch });
    }

    // #region agent log
    fs.appendFileSync(DEBUG_LOG_PATH, JSON.stringify({ sessionId: "e67c65", location: "index.ts:fetch-history:result", message: "fetch-history result", data: { id, success, willSend200: true }, timestamp: Date.now(), hypothesisId: "H3" }) + "\n");
    // #endregion
    if (success) {
      return res.json({
        success: true,
        count,
        fromCacheReplay: Boolean(cachedBatch?.length),
      });
    }
    // Instância ainda conectando: aguardar em background; historyBatch virá quando messaging-history.set disparar.
    whatsappManager
      .fetchMessageHistoryWhenReady(id, count, 10000)
      .then((ok) => {
        if (ok) console.log(`📜 Instância ${id} conectada; histórico virá via messaging-history.set.`);
      })
      .catch(() => {});
    res.json({ success: false, message: "Histórico será enviado via WebSocket quando disponível." });
  } catch (error: any) {
    // #region agent log
    fs.appendFileSync(DEBUG_LOG_PATH, JSON.stringify({ sessionId: "e67c65", location: "index.ts:fetch-history:catch", message: "fetch-history error", data: { error: error?.message }, timestamp: Date.now(), hypothesisId: "H5" }) + "\n");
    // #endregion
    res.status(500).json({ error: error.message });
  }
});

// Baixar mídia de uma mensagem (áudio) para reprodução no chat
// Tenta enviar para o Supabase Storage e redirecionar para URL assinada (melhor para CORS/reprodução no navegador)
app.get("/api/instances/:instanceId/media", async (req, res) => {
  const instanceId = req.params.instanceId;
  const contactJid = (req.query.contactJid as string)?.trim();
  const messageId = (req.query.messageId as string)?.trim();
  const fromMe = req.query.fromMe === "true";

  try {
    if (!contactJid || !messageId) {
      return res.status(400).json({ error: "contactJid e messageId são obrigatórios" });
    }

    const instance = whatsappManager.getInstance(instanceId);
    if (!instance) {
      console.warn(`[media] 404 Instância não encontrada: ${instanceId}`);
      return res.status(404).json({ error: "Instância não encontrada", code: "INSTANCE_NOT_FOUND" });
    }
    if (instance.status !== "connected") {
      console.warn(`[media] 404 Instância não conectada: ${instanceId} status=${instance.status}`);
      return res.status(404).json({ error: "Instância não conectada", code: "INSTANCE_DISCONNECTED" });
    }

    const result = await whatsappManager.getMediaForMessage(
      instanceId,
      contactJid,
      messageId,
      fromMe,
    );
    if (!result) {
      console.warn(`[media] 404 Mídia não encontrada: instanceId=${instanceId} contactJid=${contactJid} messageId=${messageId} fromMe=${fromMe}`);
      return res.status(404).json({ error: "Mídia não encontrada", code: "MEDIA_NOT_FOUND" });
    }

    const signedUrl = await uploadAndGetSignedUrl(
      instanceId,
      contactJid,
      messageId,
      result.buffer,
      result.mimetype || "audio/ogg",
    );

    if (signedUrl) {
      res.redirect(302, signedUrl);
      return;
    }

    // Fallback: stream direto do backend (se Supabase não configurado ou upload falhar)
    res.setHeader("Content-Type", result.mimetype || "audio/ogg");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(result.buffer);
  } catch (err: unknown) {
    console.error("[media] Erro ao obter mídia:", err);
    res.status(500).json({
      error: err instanceof Error ? err.message : "Erro ao obter mídia",
      code: "MEDIA_ERROR",
    });
  }
});

// Obter foto de perfil de um contato
app.get("/api/instances/:id/profile-picture/:jid", async (req, res) => {
  try {
    const { id, jid } = req.params;
    const highRes = req.query.highRes === "true";

    const url = await whatsappManager.getProfilePicture(id, jid, highRes);

    res.json({ jid, profilePicture: url });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Obter fotos de perfil de múltiplos contatos
app.post("/api/instances/:id/profile-pictures", async (req, res) => {
  try {
    const { id } = req.params;
    const { jids, highRes } = req.body;

    if (!jids || !Array.isArray(jids)) {
      return res
        .status(400)
        .json({ error: 'Campo "jids" deve ser um array de JIDs' });
    }

    const results = await whatsappManager.getProfilePictures(
      id,
      jids,
      highRes === true,
    );

    // Converter Map para objeto
    const profilePictures: { [jid: string]: string | null } = {};
    results.forEach((url, jid) => {
      profilePictures[jid] = url;
    });

    res.json({ profilePictures });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Obter informações completas de um contato
app.get("/api/instances/:id/contacts/:jid", async (req, res) => {
  try {
    const { id, jid } = req.params;

    const contactInfo = await whatsappManager.getContactInfo(id, jid);
    if (!contactInfo) {
      return res
        .status(404)
        .json({ error: "Não foi possível obter informações do contato" });
    }

    res.json(contactInfo);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Verificar se número está no WhatsApp
app.get("/api/instances/:id/check/:phoneNumber", async (req, res) => {
  try {
    const { id, phoneNumber } = req.params;

    const exists = await whatsappManager.isOnWhatsApp(id, phoneNumber);
    res.json({ phoneNumber, exists });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Insights do dashboard (IA no backend; OpenAI primário + fallback Gemini)
app.post("/api/llm/generate-json", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const systemInstruction = String(req.body?.systemInstruction || "").trim();
    const userText = String(req.body?.userText || "").trim();
    const responseJsonSchema =
      req.body?.responseJsonSchema &&
      typeof req.body.responseJsonSchema === "object"
        ? (req.body.responseJsonSchema as Record<string, unknown>)
        : undefined;

    if (!systemInstruction || !userText) {
      return res.status(400).json({
        error: "systemInstruction e userText são obrigatórios.",
      });
    }

    const text = await generateAnalysisJson(
      systemInstruction,
      userText,
      responseJsonSchema,
    );
    return res.json({ text });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao gerar JSON via LLM.";
    console.error("[api/llm/generate-json]", message);
    return res.status(500).json({ error: message });
  }
});

app.post("/api/llm/generate-text", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const systemInstruction = String(req.body?.systemInstruction || "").trim();
    const userText = String(req.body?.userText || "").trim();

    if (!systemInstruction || !userText) {
      return res.status(400).json({
        error: "systemInstruction e userText são obrigatórios.",
      });
    }

    const text = await generateAnalysisText(systemInstruction, userText);
    return res.json({ text });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao gerar texto via LLM.";
    console.error("[api/llm/generate-text]", message);
    return res.status(500).json({ error: message });
  }
});

app.post("/api/dashboard/insights", async (req, res) => {
  try {
    const { mediaGeral, pilares, metodologias } = req.body;
    if (
      typeof mediaGeral !== "number" ||
      !pilares ||
      typeof pilares !== "object" ||
      !metodologias ||
      typeof metodologias !== "object"
    ) {
      return res.status(400).json({
        error:
          "Corpo inválido. Envie { mediaGeral: number, pilares: object, metodologias: object }",
      });
    }
    const result = await generateDashboardInsights({
      mediaGeral,
      pilares,
      metodologias,
    });
    res.json(result);
  } catch (error: any) {
    console.error("Erro ao gerar insights do dashboard:", error);
    res.status(500).json({
      error: error.message || "Não foi possível gerar os insights.",
    });
  }
});

// Listar sessões salvas (disco + Supabase)
app.get("/api/sessions/saved", async (req, res) => {
  try {
    const savedSessions = await whatsappManager.getSavedSessionIds();
    res.json({ sessions: savedSessions });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Restaurar/reconectar uma sessão salva
app.post("/api/sessions/:id/restore", async (req, res) => {
  try {
    const { id } = req.params;

    // Verificar se já está na memória e conectada
    const existingInstance = whatsappManager.getInstance(id);
    if (existingInstance && existingInstance.status === "connected") {
      return res.json(existingInstance);
    }

    const instance = await whatsappManager.restoreInstance(id);
    if (!instance) {
      return res
        .status(404)
        .json({ error: "Sessão não encontrada ou não autenticada" });
    }

    res.json(instance);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, async () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);
  console.log(`📡 WebSocket disponível em ws://localhost:${PORT}`);

  // Restaurar sessões salvas automaticamente
  console.log("🔄 Iniciando restauração automática de sessões...");
  await whatsappManager.restoreAllSessions();

  void syncAllAccountOwnersFromUserPlans().then(() => {
    console.log("✅ Sincronização de owners em account_members concluída.");
  });
});
