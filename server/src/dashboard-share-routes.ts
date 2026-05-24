import { Router, Request, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "./auth-middleware.js";
import {
  generateEmbedLink,
  getEmbedLink,
  revokeEmbedLink,
  getDashboardDataForUser,
  getConversationStatsForUser,
  searchConversationsForUser,
  getEmbedDashboardDataByTokenWithUserMatch,
} from "./dashboard-share-service.js";
import {
  persistHeatmapForUser,
  persistAnalysisForUser,
} from "./conversation-metrics-service.js";

const router = Router();

/**
 * POST /api/generate-embed-link
 * Generates a new embed link for the dashboard
 */
router.post(
  "/generate-embed-link",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      // Check if user already has an active embed link
      const existingLink = await getEmbedLink(userId);
      if (existingLink) {
        return res.status(200).json(existingLink);
      }

      // Generate new embed link
      const link = await generateEmbedLink(userId);
      res.status(201).json(link);
    } catch (err: any) {
      console.error("[dashboard-routes] Erro ao gerar embed link:", err);
      res.status(500).json({ error: "Erro ao gerar link de incorporação" });
    }
  }
);

/**
 * GET /api/embed-link
 * Get current embed link for authenticated user
 */
router.get(
  "/embed-link",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      const link = await getEmbedLink(userId);
      res.status(200).json(link || {});
    } catch (err: any) {
      console.error("[dashboard-routes] Erro ao buscar embed link:", err);
      res.status(500).json({ error: "Erro ao buscar link de incorporação" });
    }
  }
);

/**
 * DELETE /api/embed-link
 * Revoke the current embed link
 */
router.delete(
  "/embed-link",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado" });
      }

      await revokeEmbedLink(userId);
      res.status(200).json({ message: "Link de incorporação revogado" });
    } catch (err: any) {
      console.error("[dashboard-routes] Erro ao revogar embed link:", err);
      res.status(500).json({ error: "Erro ao revogar link de incorporação" });
    }
  }
);

/**
 * GET /api/conversations/stats
 */
router.get(
  "/conversations/stats",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Não autenticado" });
      const stats = await getConversationStatsForUser(userId);
      return res.status(200).json(stats);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: message });
    }
  },
);

/**
 * GET /api/conversations/search?q=31911187
 */
router.get(
  "/conversations/search",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Não autenticado" });
      const q = String(req.query.q || "").trim();
      if (!q) return res.status(200).json({ results: [] });
      const results = await searchConversationsForUser(userId, q, 50);
      return res.status(200).json({ results });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: message });
    }
  },
);

/**
 * POST /api/conversations/metrics/heatmap
 */
router.post(
  "/conversations/metrics/heatmap",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Não autenticado" });
      const sessionId = String(req.body?.sessionId || "").trim();
      const heatmap = req.body?.heatmap;
      if (!sessionId || !heatmap || typeof heatmap !== "object") {
        return res.status(400).json({ error: "sessionId e heatmap são obrigatórios" });
      }
      const result = await persistHeatmapForUser({
        userId,
        sessionId,
        heatmap: heatmap as Record<string, unknown>,
        session: req.body?.session,
      });
      if (!result.ok) {
        return res.status(500).json({ error: result.error || "Falha ao gravar heatmap" });
      }
      return res.status(200).json({ ok: true, conversationId: result.conversationId });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: message });
    }
  },
);

/**
 * POST /api/conversations/metrics/analysis
 */
router.post(
  "/conversations/metrics/analysis",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Não autenticado" });
      const sessionId = String(req.body?.sessionId || "").trim();
      const analysis = req.body?.analysis;
      if (!sessionId || !analysis || typeof analysis !== "object") {
        return res.status(400).json({ error: "sessionId e analysis são obrigatórios" });
      }
      const result = await persistAnalysisForUser({
        userId,
        sessionId,
        analysis: analysis as Record<string, unknown>,
        session: req.body?.session,
      });
      if (!result.ok) {
        return res.status(500).json({ error: result.error || "Falha ao gravar análise" });
      }
      return res.status(200).json({ ok: true, conversationId: result.conversationId });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: message });
    }
  },
);

/**
 * GET /api/dashboard/data
 * Sessões + agregados para o dashboard autenticado (mesma fonte do embed).
 */
router.get(
  "/dashboard/data",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Não autenticado" });
      }
      const payload = await getDashboardDataForUser(userId);
      return res.status(200).json(payload);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[dashboard-routes] Erro ao carregar dados:", err);
      return res.status(500).json({ error: message || "Erro ao carregar dashboard" });
    }
  },
);

/**
 * GET /api/embed/dashboard/:token
 * Public endpoint to validate embed token
 */
router.get(
  "/embed/dashboard/:token",
  async (req: Request, res: Response) => {
    try {
      const { token } = req.params;
      
      if (!token || typeof token !== "string") {
        return res.status(400).json({ error: "Token inválido" });
      }

      const preferredEmail = String(req.query.coachpro_email || "").trim() || null;
      const preferredUserId = String(req.query.coachpro_user_id || req.query.user_id || "").trim() || null;
      const referer = String(req.headers.referer || req.headers.origin || "").trim().toLowerCase();
      const kommoMatch = referer.match(/https?:\/\/([a-z0-9-]+)\.kommo\.com/);
      const preferredKommoSubdomain = kommoMatch?.[1] || null;

      const payload = await getEmbedDashboardDataByTokenWithUserMatch(token, {
        preferredEmail,
        preferredUserId,
        preferredKommoSubdomain,
      });
      res.status(200).json({ valid: true, ...payload });
    } catch (err: any) {
      if (String(err?.message || "").includes("Link expirado ou inválido")) {
        return res.status(404).json({ error: "Link expirado ou inválido" });
      }
      console.error("[dashboard-routes] Erro ao validar token:", err);
      res.status(500).json({ error: "Erro ao validar token" });
    }
  }
);

export default router;
