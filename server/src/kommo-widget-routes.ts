import { Router, type Request, type Response } from "express";
import {
  getAccountContext,
  isBillingWorkspaceOwner,
} from "./account-context-service.js";
import { createAccountMember } from "./account-members-service.js";
import { DEFAULT_MEMBER_PERMISSIONS } from "./types/account-members.js";
import { getKommoApiCredentials, getKommoOAuthStatus } from "./kommo-oauth-service.js";
import {
  looksLikeJwt,
  refreshWidgetSession,
  resolveJwtUserId,
} from "./kommo-widget-auth.js";

const extractBearerToken = (req: Request): string => {
  const header = String(req.headers.authorization || "").trim();
  if (!header.toLowerCase().startsWith("bearer ")) return "";
  return header.slice(7).trim();
};

const extractWidgetRefreshToken = (req: Request): string =>
  String(req.headers["x-coachpro-refresh-token"] || req.body?.refresh_token || "").trim();
import {
  getKommoWidgetUserMappings,
  listKommoCrmUsers,
  listKommoWidgetMemberOptions,
  saveKommoWidgetUserMappings,
  type KommoWidgetUserMapping,
} from "./kommo-widget-team-service.js";

const router = Router();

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

const resolveWidgetJwt = async (
  req: Request,
): Promise<{
  userId: string | null;
  userEmail: string;
  refreshedSession: {
    access_token: string;
    refresh_token: string;
    expires_at: number;
    user_id: string;
    user_email: string;
  } | null;
}> => {
  const bearer = extractBearerToken(req);
  let userId: string | null = null;
  let userEmail = "";
  let refreshedSession: {
    access_token: string;
    refresh_token: string;
    expires_at: number;
    user_id: string;
    user_email: string;
  } | null = null;

  if (bearer && looksLikeJwt(bearer)) {
    const jwtResult = await resolveJwtUserId(bearer);
    if (jwtResult.userId) {
      userId = jwtResult.userId;
    } else {
      const refreshToken = extractWidgetRefreshToken(req);
      if (refreshToken) {
        const refreshed = await refreshWidgetSession(refreshToken);
        if (refreshed.ok && refreshed.session) {
          refreshedSession = refreshed.session;
          userId = refreshed.session.user_id;
          userEmail = refreshed.session.user_email;
        }
      }
    }
  }

  return { userId, userEmail, refreshedSession };
};

router.get("/team/bootstrap", async (req: Request, res: Response) => {
  try {
    const { userId, userEmail, refreshedSession } = await resolveWidgetJwt(req);
    if (!userId) {
      return res.status(401).json({ error: "Faça login na Coach Pro." });
    }

    const subdomain = normalizeKommoSubdomain(
      String(req.query.kommo_subdomain ?? req.query.subdomain ?? ""),
    );
    if (!subdomain) {
      return res.status(400).json({ error: "Subdomínio Kommo ausente." });
    }

    const context = await getAccountContext(userId, userEmail);
    const billingOwner = await isBillingWorkspaceOwner(userId);
    const effectiveOwner =
      context.isOwner ||
      (billingOwner && context.workspaceUserId === userId);

    let kommoOauth = {
      connected: false,
      status: "missing",
      subdomain: subdomain || null,
      accountId: null as number | null,
      expiresAt: null as string | null,
    };
    try {
      kommoOauth = await getKommoOAuthStatus({
        subdomain,
        coachProUserId: context.workspaceUserId,
      });
    } catch (oauthErr: unknown) {
      console.warn(
        "[kommo-widget] bootstrap oauth:",
        oauthErr instanceof Error ? oauthErr.message : oauthErr,
      );
    }

    const canManageTeam =
      effectiveOwner ||
      context.permissions.can_manage_team === true ||
      context.permissions.can_manage_kommo === true;

    const members = canManageTeam
      ? await listKommoWidgetMemberOptions(
          context.workspaceUserId,
          effectiveOwner ? context.memberEmail || userEmail : undefined,
        )
      : [];

    let mappings: KommoWidgetUserMapping[] = [];
    if (canManageTeam) {
      try {
        mappings = await getKommoWidgetUserMappings(
          subdomain,
          context.workspaceUserId,
        );
      } catch (mapErr: unknown) {
        console.warn(
          "[kommo-widget] bootstrap mappings:",
          mapErr instanceof Error ? mapErr.message : mapErr,
        );
      }
    }

    return res.json({
      account: {
        auth_user_id: userId,
        workspace_user_id: context.workspaceUserId,
        email: context.memberEmail || userEmail,
        role: effectiveOwner ? "owner" : context.role,
        is_owner: effectiveOwner,
        is_member: context.isMember && !effectiveOwner,
        is_billing_owner: billingOwner,
        status: context.status,
        permissions: context.permissions,
        can_run_analysis: context.permissions.can_run_analysis === true,
        can_manage_team: canManageTeam,
        can_manage_mappings: canManageTeam,
        can_create_members: canManageTeam,
      },
      kommo_oauth: kommoOauth,
      members,
      mappings,
      bootstrap_error: null,
      refreshed_session: refreshedSession,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao carregar equipe do widget.";
    return res.status(500).json({ error: message });
  }
});

router.get("/team/kommo-users", async (req: Request, res: Response) => {
  try {
    const { userId } = await resolveWidgetJwt(req);
    if (!userId) {
      return res.status(401).json({ error: "Faça login na Coach Pro." });
    }

    const subdomain = normalizeKommoSubdomain(
      String(req.query.kommo_subdomain ?? req.query.subdomain ?? ""),
    );
    if (!subdomain) {
      return res.status(400).json({ error: "Subdomínio Kommo ausente." });
    }

    const context = await getAccountContext(userId);
    const billingOwner = await isBillingWorkspaceOwner(userId);
    const canManageTeam =
      context.isOwner ||
      billingOwner ||
      context.permissions.can_manage_team === true ||
      context.permissions.can_manage_kommo === true;
    if (!canManageTeam) {
      return res.status(403).json({
        error: "Sem permissão para gerenciar associação de usuários.",
      });
    }

    const credentials = await getKommoApiCredentials({
      subdomain,
      coachProUserId: context.workspaceUserId,
    });
    const users = await listKommoCrmUsers(credentials);
    return res.json({ users });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao listar usuários Kommo.";
    return res.status(500).json({ error: message });
  }
});

router.post("/team/members", async (req: Request, res: Response) => {
  try {
    const { userId, userEmail } = await resolveWidgetJwt(req);
    if (!userId) {
      return res.status(401).json({ error: "Faça login na Coach Pro." });
    }

    const context = await getAccountContext(userId, userEmail);
    const billingOwner = await isBillingWorkspaceOwner(userId);
    const canManageTeam =
      context.isOwner ||
      billingOwner ||
      context.permissions.can_manage_team === true;

    if (!canManageTeam) {
      return res.status(403).json({
        error: "Sem permissão para criar usuários associados.",
      });
    }

    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "").trim();
    if (!email.includes("@")) {
      return res.status(400).json({ error: "E-mail inválido." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "A senha deve ter pelo menos 6 caracteres." });
    }

    const permissions = {
      ...DEFAULT_MEMBER_PERMISSIONS,
      can_run_analysis: req.body?.can_run_analysis !== false,
      can_view_sessions: req.body?.can_view_sessions !== false,
      can_view_dashboard: req.body?.can_view_dashboard !== false,
    };

    const member = await createAccountMember({
      authUserId: userId,
      email,
      password,
      permissions,
    });

    const members = await listKommoWidgetMemberOptions(
      context.workspaceUserId,
      billingOwner || context.isOwner ? context.memberEmail || userEmail : undefined,
    );

    return res.status(201).json({ ok: true, member, members });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao criar membro.";
    return res.status(500).json({ error: message });
  }
});

router.put("/team/user-mappings", async (req: Request, res: Response) => {
  try {
    const { userId } = await resolveWidgetJwt(req);
    if (!userId) {
      return res.status(401).json({ error: "Faça login na Coach Pro." });
    }

    const subdomain = normalizeKommoSubdomain(
      String(req.body?.kommo_subdomain ?? req.body?.subdomain ?? ""),
    );
    if (!subdomain) {
      return res.status(400).json({ error: "Subdomínio Kommo ausente." });
    }

    const context = await getAccountContext(userId);
    const billingOwner = await isBillingWorkspaceOwner(userId);
    const canManageTeam =
      context.isOwner ||
      billingOwner ||
      context.permissions.can_manage_team === true ||
      context.permissions.can_manage_kommo === true;
    if (!canManageTeam) {
      return res.status(403).json({
        error: "Sem permissão para salvar associação de usuários.",
      });
    }

    const raw = Array.isArray(req.body?.mappings) ? req.body.mappings : [];
    const mappings: KommoWidgetUserMapping[] = raw
      .map((item: Record<string, unknown>) => ({
        kommo_user_id: Number(item.kommo_user_id),
        kommo_user_name: String(item.kommo_user_name ?? "").trim(),
        coachpro_user_id: String(item.coachpro_user_id ?? "").trim(),
        coachpro_email: String(item.coachpro_email ?? "").trim(),
      }))
      .filter(
        (m: KommoWidgetUserMapping) =>
          Number.isFinite(m.kommo_user_id) &&
          m.kommo_user_id > 0 &&
          m.coachpro_user_id.length > 0,
      );

    const saved = await saveKommoWidgetUserMappings({
      subdomain,
      workspaceUserId: context.workspaceUserId,
      mappings,
    });

    return res.json({ ok: true, mappings: saved });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Erro ao salvar associações.";
    return res.status(500).json({ error: message });
  }
});

export default router;
