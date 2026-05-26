import { Request, Response, NextFunction } from "express";
import { createClient } from "@supabase/supabase-js";
import { resolveWorkspaceOwner } from "./account-context-service.js";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabaseAdmin: ReturnType<typeof createClient> | null = null;
if (supabaseUrl && supabaseServiceKey) {
  supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
}

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
  /** Dono da conta (plano/dados). Igual a userId quando não é membro. */
  workspaceUserId?: string;
}

/**
 * Middleware que verifica o JWT do Supabase no header Authorization
 * e anexa o userId na request
 */
export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (!supabaseAdmin) {
    res.status(503).json({
      error: "Autenticação não configurada. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Token de autenticação ausente" });
    return;
  }

  const token = authHeader.replace("Bearer ", "").trim();
  if (!token) {
    res.status(401).json({ error: "Token inválido" });
    return;
  }

  try {
    const {
      data: { user },
      error,
    } = await supabaseAdmin.auth.getUser(token);

    if (error || !user) {
      res.status(401).json({ error: "Token expirado ou inválido" });
      return;
    }

    req.userId = user.id;
    req.userEmail = user.email || undefined;
    req.workspaceUserId = await resolveWorkspaceOwner(user.id);
    next();
  } catch {
    res.status(401).json({ error: "Erro ao validar token" });
  }
};
