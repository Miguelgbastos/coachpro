import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  AccountMembersServiceError,
  createAccountMember,
  deleteAccountMember,
  getAccountContext,
  listAccountMembers,
  updateAccountMember,
} from "./account-members-service.js";

const respondWithError = (
  res: Response,
  err: unknown,
  fallback: string,
  forbiddenHint?: string,
): Response => {
  if (err instanceof AccountMembersServiceError) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  const message = err instanceof Error ? err.message : fallback;
  const status =
    forbiddenHint && message.includes(forbiddenHint) ? 403 : 500;
  return res.status(status).json({ error: message });
};

const router = Router();

router.get(
  "/me/account",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUserId = req.userId;
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const context = await getAccountContext(authUserId, req.userEmail);
      if (context.status === "disabled") {
        return res.status(403).json({ error: "Conta desativada." });
      }

      res.json(context);
    } catch (err: unknown) {
      return respondWithError(res, err, "Erro ao carregar conta.");
    }
  },
);

router.get(
  "/account-members",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUserId = req.userId;
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const members = await listAccountMembers(authUserId);
      res.json({ members });
    } catch (err: unknown) {
      return respondWithError(res, err, "Erro ao listar usuários.", "permissão");
    }
  },
);

router.post(
  "/account-members",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUserId = req.userId;
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const member = await createAccountMember({
        authUserId,
        email: String(req.body?.email || ""),
        password: String(req.body?.password || ""),
        permissions:
          req.body?.permissions && typeof req.body.permissions === "object"
            ? req.body.permissions
            : undefined,
      });

      res.status(201).json({ member });
    } catch (err: unknown) {
      return respondWithError(res, err, "Erro ao criar usuário.");
    }
  },
);

router.patch(
  "/account-members/:memberId",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUserId = req.userId;
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const member = await updateAccountMember({
        authUserId,
        memberId: String(req.params.memberId),
        permissions:
          req.body?.permissions && typeof req.body.permissions === "object"
            ? req.body.permissions
            : undefined,
        status:
          req.body?.status === "disabled" || req.body?.status === "active"
            ? req.body.status
            : undefined,
        password:
          typeof req.body?.password === "string" ? req.body.password : undefined,
      });

      res.json({ member });
    } catch (err: unknown) {
      return respondWithError(res, err, "Erro ao atualizar usuário.");
    }
  },
);

router.delete(
  "/account-members/:memberId",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUserId = req.userId;
      if (!authUserId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      await deleteAccountMember({
        authUserId,
        memberId: String(req.params.memberId),
      });

      res.json({ ok: true });
    } catch (err: unknown) {
      return respondWithError(res, err, "Erro ao remover usuário.");
    }
  },
);

export default router;
