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
