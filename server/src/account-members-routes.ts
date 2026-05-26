import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  createAccountMember,
  deleteAccountMember,
  getAccountContext,
  listAccountMembers,
  updateAccountMember,
} from "./account-members-service.js";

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
      const message =
        err instanceof Error ? err.message : "Erro ao carregar conta.";
      res.status(500).json({ error: message });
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
      const message =
        err instanceof Error ? err.message : "Erro ao listar usuários.";
      const status = message.includes("permissão") ? 403 : 500;
      res.status(status).json({ error: message });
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
      const message =
        err instanceof Error ? err.message : "Erro ao criar usuário.";
      const status =
        message.includes("permissão") || message.includes("E-mail")
          ? 400
          : 500;
      res.status(status).json({ error: message });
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
      const message =
        err instanceof Error ? err.message : "Erro ao atualizar usuário.";
      const status =
        message.includes("permissão") ||
        message.includes("não encontrado") ||
        message.includes("administrador")
          ? 400
          : 500;
      res.status(status).json({ error: message });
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
      const message =
        err instanceof Error ? err.message : "Erro ao remover usuário.";
      const status =
        message.includes("permissão") ||
        message.includes("não encontrado") ||
        message.includes("administrador")
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  },
);

export default router;
