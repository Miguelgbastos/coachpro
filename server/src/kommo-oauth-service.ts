import crypto from "crypto";
import { supabaseAdmin } from "./supabase-admin.js";

type KommoOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  stateSecret: string;
};

type KommoInstallationRow = {
  id: string;
  coachpro_user_id: string | null;
  kommo_account_id: number | null;
  kommo_subdomain: string;
  client_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  scope: string | null;
  status: string;
  token_type: string | null;
};

type OAuthTokenResponse = {
  token_type?: string;
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  account_id?: number;
  base_domain?: string;
};

const db = (): any => {
  if (!supabaseAdmin) {
    throw new Error(
      "Supabase admin não configurado. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return supabaseAdmin;
};

const getConfig = (): KommoOAuthConfig => {
  const clientId = String(process.env.KOMMO_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.KOMMO_OAUTH_CLIENT_SECRET || "").trim();
  const redirectUri = String(process.env.KOMMO_OAUTH_REDIRECT_URI || "").trim();
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      "OAuth Kommo não configurado. Defina KOMMO_OAUTH_CLIENT_ID, KOMMO_OAUTH_CLIENT_SECRET e KOMMO_OAUTH_REDIRECT_URI.",
    );
  }
  const stateSecret = String(process.env.KOMMO_OAUTH_STATE_SECRET || "").trim() || clientSecret;
  return { clientId, clientSecret, redirectUri, stateSecret };
};

const base64UrlEncode = (input: string): string =>
  Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

const base64UrlDecode = (input: string): string => {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(b64, "base64").toString("utf8");
};

const normalizeSubdomain = (value: string): string => {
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

const buildState = (payload: Record<string, unknown>): string => {
  const { stateSecret } = getConfig();
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", stateSecret)
    .update(body)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `${body}.${sig}`;
};

const parseState = (state: string): Record<string, unknown> => {
  const { stateSecret } = getConfig();
  const [body, sig] = String(state || "").split(".");
  if (!body || !sig) {
    throw new Error("state inválido.");
  }
  const expected = crypto
    .createHmac("sha256", stateSecret)
    .update(body)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error("Assinatura do state inválida.");
  }
  const parsed = JSON.parse(base64UrlDecode(body)) as Record<string, unknown>;
  const ts = Number(parsed.ts || 0);
  const maxAgeMs = 15 * 60 * 1000;
  if (!ts || Date.now() - ts > maxAgeMs) {
    throw new Error("state expirado.");
  }
  return parsed;
};

const parseTokenResponse = async (response: Response): Promise<OAuthTokenResponse> => {
  const text = await response.text();
  try {
    return text ? (JSON.parse(text) as OAuthTokenResponse) : {};
  } catch {
    throw new Error(
      `Falha ao interpretar resposta OAuth da Kommo (status ${response.status}).`,
    );
  }
};

const exchangeToken = async ({
  grantType,
  subdomain,
  code,
  refreshToken,
}: {
  grantType: "authorization_code" | "refresh_token";
  subdomain: string;
  code?: string;
  refreshToken?: string;
}): Promise<OAuthTokenResponse> => {
  const { clientId, clientSecret, redirectUri } = getConfig();
  const form = {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: grantType,
    redirect_uri: redirectUri,
    code: code || undefined,
    refresh_token: refreshToken || undefined,
  };
  const response = await fetch(`https://${subdomain}.kommo.com/oauth2/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(form),
  });
  const payload = await parseTokenResponse(response);
  if (!response.ok) {
    throw new Error(
      `Falha OAuth Kommo (${response.status}): ${JSON.stringify(payload).slice(0, 300)}`,
    );
  }
  return payload;
};

export const buildKommoOAuthStartUrl = (params: {
  coachProUserId?: string | null;
  subdomain?: string | null;
  returnUrl?: string | null;
}): string => {
  const { clientId } = getConfig();
  const state = buildState({
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    coachpro_user_id: String(params.coachProUserId || "").trim() || null,
    subdomain: normalizeSubdomain(String(params.subdomain || "")) || null,
    return_url: String(params.returnUrl || "").trim() || null,
  });
  return `https://www.kommo.com/oauth?client_id=${encodeURIComponent(clientId)}&state=${encodeURIComponent(state)}&mode=post_message`;
};

export const completeKommoOAuthCode = async (input: {
  code: string;
  state: string;
  referer?: string | null;
  clientIdFromCallback?: string | null;
}): Promise<{
  installationId: string;
  accountId: number | null;
  subdomain: string;
  coachProUserId: string | null;
}> => {
  const parsedState = parseState(input.state);
  const subdomainFromState = normalizeSubdomain(String(parsedState.subdomain || ""));
  const subdomainFromReferer = normalizeSubdomain(String(input.referer || ""));
  const subdomain = subdomainFromReferer || subdomainFromState;
  if (!subdomain) {
    throw new Error("Não foi possível identificar o subdomínio Kommo no callback.");
  }

  const tokens = await exchangeToken({
    grantType: "authorization_code",
    subdomain,
    code: input.code,
  });
  const accessToken = String(tokens.access_token || "").trim();
  const refreshToken = String(tokens.refresh_token || "").trim();
  const expiresIn = Number(tokens.expires_in || 0);
  if (!accessToken || !refreshToken || !expiresIn) {
    throw new Error("Resposta OAuth da Kommo incompleta (token/refresh/expires).");
  }

  const now = Date.now();
  const expiresAt = new Date(now + expiresIn * 1000).toISOString();
  const coachProUserId = String(parsedState.coachpro_user_id || "").trim() || null;
  const accountId = Number(tokens.account_id || 0) || null;

  const row = {
    coachpro_user_id: coachProUserId,
    kommo_account_id: accountId,
    kommo_subdomain: subdomain,
    client_id: String(input.clientIdFromCallback || getConfig().clientId),
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: String(tokens.token_type || "Bearer"),
    scope: String(tokens.scope || "").trim() || null,
    expires_at: expiresAt,
    status: "active",
    revoked_at: null,
    last_refresh_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await db()
    .from("kommo_oauth_installations")
    .upsert(row, { onConflict: "kommo_subdomain,client_id" })
    .select("id, kommo_account_id, kommo_subdomain, coachpro_user_id")
    .single();
  if (error || !data) {
    throw new Error(
      `Falha ao salvar instalação OAuth Kommo: ${error?.message || "registro ausente"}`,
    );
  }

  return {
    installationId: String(data.id),
    accountId: Number(data.kommo_account_id || 0) || null,
    subdomain: String(data.kommo_subdomain || subdomain),
    coachProUserId: String(data.coachpro_user_id || "").trim() || null,
  };
};

export const getKommoOAuthStatus = async (params: {
  subdomain?: string | null;
  accountId?: number | null;
  coachProUserId?: string | null;
}): Promise<{
  connected: boolean;
  status: string;
  subdomain: string | null;
  accountId: number | null;
  expiresAt: string | null;
}> => {
  const subdomain = normalizeSubdomain(String(params.subdomain || ""));
  const accountId = Number(params.accountId || 0) || null;
  const coachProUserId = String(params.coachProUserId || "").trim();

  let query = db()
    .from("kommo_oauth_installations")
    .select("status, expires_at, kommo_subdomain, kommo_account_id, coachpro_user_id")
    .order("updated_at", { ascending: false })
    .limit(1);

  if (subdomain) query = query.eq("kommo_subdomain", subdomain);
  if (accountId) query = query.eq("kommo_account_id", accountId);
  if (coachProUserId) query = query.eq("coachpro_user_id", coachProUserId);

  const { data, error } = await query.maybeSingle();
  if (error) {
    throw new Error(`Falha ao consultar status OAuth Kommo: ${error.message}`);
  }
  if (!data) {
    if (subdomain && coachProUserId) {
      const { data: bySubdomain, error: bySubErr } = await db()
        .from("kommo_oauth_installations")
        .select("status, expires_at, kommo_subdomain, kommo_account_id, coachpro_user_id")
        .eq("kommo_subdomain", subdomain)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (bySubErr) {
        throw new Error(
          `Falha ao consultar status OAuth Kommo (subdomínio): ${bySubErr.message}`,
        );
      }
      if (bySubdomain) {
        const subExp = String(bySubdomain.expires_at || "").trim() || null;
        const subExpired =
          !!subExp && new Date(subExp).getTime() <= Date.now() + 60_000;
        const subStatus = String(bySubdomain.status || "inactive");
        const hasOwner = !!String(bySubdomain.coachpro_user_id || "").trim();
        const activeShared = subStatus === "active" && !subExpired && hasOwner;
        return {
          connected: activeShared,
          status: activeShared
            ? "active_shared"
            : !hasOwner
              ? "missing_owner"
              : subExpired
                ? "expired"
                : subStatus,
          subdomain: String(bySubdomain.kommo_subdomain || "") || subdomain || null,
          accountId: Number(bySubdomain.kommo_account_id || 0) || null,
          expiresAt: subExp,
        };
      }
    }
    return {
      connected: false,
      status: "missing",
      subdomain: subdomain || null,
      accountId,
      expiresAt: null,
    };
  }
  const expiresAt = String(data.expires_at || "").trim() || null;
  const isExpired = !!expiresAt && new Date(expiresAt).getTime() <= Date.now() + 60_000;
  const status = String(data.status || "inactive");
  const active = status === "active" && !isExpired;

  return {
    connected: active,
    status: active ? "active" : isExpired ? "expired" : status || "inactive",
    subdomain: String(data.kommo_subdomain || "") || null,
    accountId: Number(data.kommo_account_id || 0) || null,
    expiresAt,
  };
};

export const getKommoApiCredentials = async (params: {
  subdomain: string;
  coachProUserId: string;
}): Promise<{ baseUrl: string; bearerToken: string; accountId: number | null }> => {
  const subdomain = normalizeSubdomain(params.subdomain);
  if (!subdomain) {
    throw new Error("Subdomínio Kommo ausente para resolver credenciais OAuth.");
  }
  const coachProUserId = String(params.coachProUserId || "").trim();
  if (!coachProUserId) {
    throw new Error("Usuário Coach Pro ausente para resolver credenciais OAuth.");
  }

  const { data, error } = await db()
    .from("kommo_oauth_installations")
    .select(
      "id, coachpro_user_id, kommo_account_id, kommo_subdomain, client_id, access_token, refresh_token, expires_at, scope, status, token_type",
    )
    .eq("kommo_subdomain", subdomain)
    .eq("coachpro_user_id", coachProUserId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let row = data as KommoInstallationRow | null;
  if (error) {
    throw new Error(
      "Falha ao consultar instalação OAuth Kommo para este usuário.",
    );
  }
  if (!row) {
    const { data: bySubdomain, error: bySubErr } = await db()
      .from("kommo_oauth_installations")
      .select(
        "id, coachpro_user_id, kommo_account_id, kommo_subdomain, client_id, access_token, refresh_token, expires_at, scope, status, token_type",
      )
      .eq("kommo_subdomain", subdomain)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (bySubErr || !bySubdomain) {
      throw new Error(
        "Conta Kommo não conectada via OAuth para este subdomínio. Refaça a autorização.",
      );
    }
    const ownerUserId = String(bySubdomain.coachpro_user_id || "").trim();
    if (!ownerUserId) {
      throw new Error(
        "Instalação OAuth sem vínculo a usuário Coach Pro. Faça login na Coach Pro e reconecte o OAuth Kommo.",
      );
    }
    row = bySubdomain as KommoInstallationRow;
  }
  if (String(row.status || "") !== "active") {
    throw new Error("A instalação OAuth Kommo está inativa/revogada.");
  }

  const expiresAtMs = new Date(String(row.expires_at || "")).getTime();
  if (!Number.isFinite(expiresAtMs)) {
    throw new Error("expires_at inválido na instalação OAuth Kommo.");
  }

  let accessToken = String(row.access_token || "").trim();
  let refreshToken = String(row.refresh_token || "").trim();
  let nextExpiresAt = String(row.expires_at || "");

  if (expiresAtMs <= Date.now() + 60_000) {
    const refreshed = await exchangeToken({
      grantType: "refresh_token",
      subdomain,
      refreshToken,
    });
    accessToken = String(refreshed.access_token || "").trim();
    refreshToken = String(refreshed.refresh_token || "").trim() || refreshToken;
    const expiresIn = Number(refreshed.expires_in || 0);
    if (!accessToken || !refreshToken || !expiresIn) {
      throw new Error("Resposta de refresh OAuth Kommo incompleta.");
    }
    nextExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    const { error: updateErr } = await db()
      .from("kommo_oauth_installations")
      .update({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: nextExpiresAt,
        token_type: String(refreshed.token_type || row.token_type || "Bearer"),
        scope: String(refreshed.scope || row.scope || "").trim() || null,
        status: "active",
        last_refresh_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    if (updateErr) {
      throw new Error(`Falha ao salvar refresh OAuth Kommo: ${updateErr.message}`);
    }
  }

  return {
    baseUrl: `https://${subdomain}.kommo.com`,
    bearerToken: accessToken,
    accountId: Number(row.kommo_account_id || 0) || null,
  };
};

export const revokeKommoOAuthInstallation = async (params: {
  accountId?: number | null;
  subdomain?: string | null;
}): Promise<void> => {
  const accountId = Number(params.accountId || 0) || null;
  const subdomain = normalizeSubdomain(String(params.subdomain || ""));

  let query = db()
    .from("kommo_oauth_installations")
    .update({
      status: "revoked",
      revoked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .neq("status", "revoked");

  if (accountId) {
    query = query.eq("kommo_account_id", accountId);
  } else if (subdomain) {
    query = query.eq("kommo_subdomain", subdomain);
  } else {
    throw new Error("account_id ou subdomain é obrigatório para revoke.");
  }

  const { error } = await query;
  if (error) {
    throw new Error(`Falha ao revogar instalação OAuth Kommo: ${error.message}`);
  }
};

