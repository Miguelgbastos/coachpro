import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import { supabaseAdmin } from "./supabase-admin.js";

const router = Router();

router.post(
  "/:instanceId/register",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const instanceId = String(req.params.instanceId || "").trim();
      const workspaceUserId = String(req.workspaceUserId || req.userId || "").trim();
      const name = String(req.body?.name || instanceId || "WhatsApp").trim();
      const phoneNumber =
        typeof req.body?.phoneNumber === "string" ? req.body.phoneNumber.trim() : null;
      const status =
        req.body?.status === "disconnected" ? "disconnected" : "connected";

      if (!instanceId || !workspaceUserId) {
        res.status(400).json({ error: "instanceId e utilizador são obrigatórios." });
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
      console.error("[instances/register]", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Erro ao registar instância.",
      });
    }
  },
);

export default router;
