import { supabaseAdmin } from "./supabase-admin.js";

/** Formato típico de JWT Supabase (eyJ… com 3 segmentos). */
export const looksLikeJwt = (token: string): boolean =>
  typeof token === "string" &&
  token.startsWith("ey") &&
  token.split(".").length === 3;

/**
 * Resolve o user id a partir de um Bearer JWT (Supabase Auth).
 */
export const resolveJwtUserId = async (
  jwt: string,
): Promise<{ userId: string | null; error?: string }> => {
  if (!looksLikeJwt(jwt)) {
    return { userId: null };
  }
  if (!supabaseAdmin) {
    return { userId: null, error: "Supabase não configurado no servidor." };
  }
  const {
    data: { user },
    error,
  } = await supabaseAdmin.auth.getUser(jwt);

  if (error || !user?.id) {
    return {
      userId: null,
      error: "JWT inválido ou expirado. Faça login novamente no widget.",
    };
  }
  return { userId: user.id };
};

export const refreshWidgetSession = async (
  refreshToken: string,
): Promise<{
  ok: boolean;
  error?: string;
  session?: {
    access_token: string;
    refresh_token: string;
    expires_at: number;
    user_id: string;
    user_email: string;
  };
}> => {
  const token = String(refreshToken || "").trim();
  if (!token) {
    return { ok: false, error: "Refresh token ausente." };
  }

  const supabaseUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "",
  ).trim();
  const supabaseServiceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  ).trim();
  if (!supabaseUrl || !supabaseServiceKey) {
    return { ok: false, error: "Supabase não configurado no servidor." };
  }

  try {
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          refresh_token: token,
        }),
      },
    );
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      return {
        ok: false,
        error:
          String(data.error_description || data.error || "").trim() ||
          "Falha ao renovar sessão do widget.",
      };
    }

    const accessToken = String(data.access_token || "").trim();
    const nextRefreshToken = String(data.refresh_token || token).trim();
    const expiresIn = Number(data.expires_in || 0);
    const user = (data.user || {}) as Record<string, unknown>;
    const userId = String(user.id || "").trim();
    const userEmail = String(user.email || "").trim();
    if (!accessToken || !userId) {
      return { ok: false, error: "Sessão renovada inválida." };
    }

    return {
      ok: true,
      session: {
        access_token: accessToken,
        refresh_token: nextRefreshToken,
        expires_at:
          Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) ? expiresIn : 3600),
        user_id: userId,
        user_email: userEmail,
      },
    };
  } catch (error: unknown) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Erro inesperado ao renovar sessão do widget.",
    };
  }
};
