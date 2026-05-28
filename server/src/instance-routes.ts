import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  assertPermission,
  getAccountContext,
} from "./account-context-service.js";
import { supabaseAdmin } from "./supabase-admin.js";

const router = Router();

const resolveWorkspaceAccess = async (
  req: AuthenticatedRequest,
  forWrite: boolean,
): Promise<string> => {
  const authUserId = req.userId;
  if (!authUserId) {
    throw new Error("Não autenticado");
  }

  const context = await getAccountContext(authUserId, req.userEmail);
  if (context.status !== "active") {
    throw new Error("Conta desativada.");
  }

  if (forWrite) {
    assertPermission(
      context.permissions,
      "can_manage_connections",
      "Sem permissão para gerir conexões.",
    );
  } else {
    assertPermission(
      context.permissions,
      "can_view_sessions",
      "Sem permissão para ver conexões.",
    );
  }

  return context.workspaceUserId;
};

router.get(
  "/records",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const workspaceUserId = await resolveWorkspaceAccess(req, false);

      if (!supabaseAdmin) {
        res.status(503).json({ error: "Supabase admin não configurado." });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from("instances")
        .select("*")
        .eq("user_id", workspaceUserId)
        .order("updated_at", { ascending: false });

      if (error) {
        console.warn("[instances/records]", error.message);
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ instances: data ?? [] });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro ao listar instâncias.";
      const status =
        message.includes("Não autenticado") ||
        message.includes("Sem permissão")
          ? 403
          : 500;
      res.status(status).json({ error: message });
    }
  },
);

router.post(
  "/:instanceId/register",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const workspaceUserId = await resolveWorkspaceAccess(req, true);
      const instanceId = String(req.params.instanceId || "").trim();
      const name = String(req.body?.name || instanceId || "WhatsApp").trim();
      const phoneNumber =
        typeof req.body?.phoneNumber === "string"
          ? req.body.phoneNumber.trim()
          : null;
      const status =
        req.body?.status === "disconnected" ? "disconnected" : "connected";

      if (!instanceId) {
        res.status(400).json({ error: "instanceId é obrigatório." });
        return;
      }

      if (!supabaseAdmin) {
        res.status(503).json({ error: "Supabase admin não configurado." });
        return;
      }

      const now = new Date().toISOString();
      const { error } = await (supabaseAdmin.from("instances") as any).upsert(
        {
          user_id: workspaceUserId,
          instance_id: instanceId,
          name,
          status,
          phone_number: phoneNumber || null,
          connected_at: status === "connected" ? now : null,
          updated_at: now,
        },
        { onConflict: "user_id,instance_id" },
      );

      if (error) {
        console.warn("[instances/register]", error.message);
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ ok: true, instanceId, workspaceUserId, status });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro ao registar instância.";
      const status =
        message.includes("Não autenticado") ||
        message.includes("Sem permissão")
          ? 403
          : 500;
      res.status(status).json({ error: message });
    }
  },
);

router.patch(
  "/:instanceId/status",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const workspaceUserId = await resolveWorkspaceAccess(req, true);
      const instanceId = String(req.params.instanceId || "").trim();
      const status =
        req.body?.status === "connected" ? "connected" : "disconnected";

      if (!instanceId) {
        res.status(400).json({ error: "instanceId é obrigatório." });
        return;
      }

      if (!supabaseAdmin) {
        res.status(503).json({ error: "Supabase admin não configurado." });
        return;
      }

      const now = new Date().toISOString();
      const { error } = await (supabaseAdmin.from("instances") as any)
        .update({
          status,
          connected_at: status === "connected" ? now : null,
          updated_at: now,
        })
        .eq("user_id", workspaceUserId)
        .eq("instance_id", instanceId);

      if (error) {
        console.warn("[instances/status]", error.message);
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ ok: true, instanceId, status });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro ao actualizar instância.";
      const status =
        message.includes("Não autenticado") ||
        message.includes("Sem permissão")
          ? 403
          : 500;
      res.status(status).json({ error: message });
    }
  },
);

router.delete(
  "/:instanceId/record",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const workspaceUserId = await resolveWorkspaceAccess(req, true);
      const instanceId = String(req.params.instanceId || "").trim();

      if (!instanceId) {
        res.status(400).json({ error: "instanceId é obrigatório." });
        return;
      }

      if (!supabaseAdmin) {
        res.status(503).json({ error: "Supabase admin não configurado." });
        return;
      }

      const { error } = await supabaseAdmin
        .from("instances")
        .delete()
        .eq("user_id", workspaceUserId)
        .eq("instance_id", instanceId);

      if (error) {
        console.warn("[instances/record/delete]", error.message);
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ ok: true, instanceId });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro ao remover instância.";
      const status =
        message.includes("Não autenticado") ||
        message.includes("Sem permissão")
          ? 403
          : 500;
      res.status(status).json({ error: message });
    }
  },
);

export default router;
