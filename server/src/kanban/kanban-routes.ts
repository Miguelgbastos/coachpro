import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "../auth-middleware.js";
import {
  ensureDefaultPipeline,
  getPipelineStages,
  getLeadsByPipeline,
  getLeadById,
  getLeadByConversation,
  createLead,
  moveLeadToStage,
  getChangeLogsForLead,
  getUserPipeline,
  syncConversationsToLeads,
} from "./kanban-stage-service.js";
import {
  analyzeAndSuggestStage,
  getSuggestionsForLead,
  getPendingSuggestion,
  getPendingSuggestionsByLeadIds,
} from "./ai-stage-suggestion-service.js";
import { processNewSuggestion } from "./stage-automation-service.js";
import {
  approveSuggestion,
  rejectSuggestion,
  correctSuggestion,
} from "./stage-feedback-service.js";
import { getAllMetrics } from "./transition-metrics-service.js";
import {
  getAllPolicies,
  upsertPolicy,
} from "./stage-transition-policy-service.js";

const router = Router();
const pickParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value[0] : (value ?? "");

// ────────────────────── Pipeline & Stages ──────────────────────

router.post(
  "/pipeline/ensure",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const pipelineId = await ensureDefaultPipeline(userId);
      const stages = await getPipelineStages(pipelineId);
      res.json({ pipelineId, stages });
    } catch (err: any) {
      console.error("[kanban] ensure pipeline:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/pipeline",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const pipeline = await getUserPipeline(userId);
      if (!pipeline) {
        return res.json({ pipeline: null, stages: [] });
      }
      const stages = await getPipelineStages(pipeline.id);
      res.json({ pipeline, stages });
    } catch (err: any) {
      console.error("[kanban] get pipeline:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.post(
  "/leads/sync-conversations",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const pipelineId = await ensureDefaultPipeline(userId);
      const result = await syncConversationsToLeads(userId, pipelineId);
      res.json(result);
    } catch (err: any) {
      console.error("[kanban] sync conversations:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

// ────────────────────── Leads ──────────────────────

router.get(
  "/leads",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const pipelineId = req.query.pipelineId as string;
      if (!pipelineId) {
        return res.status(400).json({ error: "pipelineId é obrigatório" });
      }
      const leads = await getLeadsByPipeline(userId, pipelineId);
      res.json(leads);
    } catch (err: any) {
      console.error("[kanban] get leads:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/leads/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const lead = await getLeadById(pickParam(req.params.id));
      if (!lead || lead.user_id !== req.userId) {
        return res.status(404).json({ error: "Lead não encontrado" });
      }
      res.json(lead);
    } catch (err: any) {
      console.error("[kanban] get lead:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.post(
  "/leads",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const { pipelineId, stageId, conversationId, contactName, contactJid, instanceId } = req.body;
      if (!pipelineId || !stageId || !contactName) {
        return res.status(400).json({ error: "pipelineId, stageId e contactName são obrigatórios" });
      }

      if (conversationId) {
        const existing = await getLeadByConversation(userId, conversationId);
        if (existing) {
          return res.json(existing);
        }
      }

      const lead = await createLead({
        userId,
        pipelineId,
        stageId,
        conversationId,
        contactName,
        contactJid,
        instanceId,
      });
      res.status(201).json(lead);
    } catch (err: any) {
      console.error("[kanban] create lead:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.post(
  "/leads/:id/move",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const lead = await getLeadById(pickParam(req.params.id));
      if (!lead || lead.user_id !== userId) {
        return res.status(404).json({ error: "Lead não encontrado" });
      }
      const { toStageId, reason } = req.body;
      if (!toStageId) {
        return res.status(400).json({ error: "toStageId é obrigatório" });
      }

      const result = await moveLeadToStage({
        leadId: lead.id,
        fromStageId: lead.stage_id,
        toStageId,
        changeSource: "human_manual",
        userId,
        conversationId: lead.conversation_id,
        reason: reason || "Movido manualmente",
      });
      res.json(result);
    } catch (err: any) {
      console.error("[kanban] move lead:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/leads/:id/history",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const lead = await getLeadById(pickParam(req.params.id));
      if (!lead || lead.user_id !== req.userId) {
        return res.status(404).json({ error: "Lead não encontrado" });
      }
      const logs = await getChangeLogsForLead(lead.id);
      res.json(logs);
    } catch (err: any) {
      console.error("[kanban] lead history:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

// ────────────────────── AI Suggestions ──────────────────────

router.post(
  "/ai/stage-suggestions/analyze",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const { leadId, conversationId, messages, criteriaContext } = req.body;

      if (!leadId || !conversationId || !messages || !Array.isArray(messages)) {
        return res.status(400).json({
          error: "leadId, conversationId e messages são obrigatórios",
        });
      }

      const suggestion = await analyzeAndSuggestStage({
        userId,
        leadId,
        conversationId,
        messages,
        criteriaContext,
      });

      const automation = await processNewSuggestion(suggestion);

      res.json({
        suggestion: automation.suggestion,
        autoApplied: automation.autoApplied,
        automationReason: automation.reason,
      });
    } catch (err: any) {
      console.error("[kanban] analyze suggestion:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/ai/stage-suggestions",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const leadId = req.query.leadId as string;
      if (!leadId) {
        return res.status(400).json({ error: "leadId é obrigatório" });
      }
      const lead = await getLeadById(leadId);
      if (!lead || lead.user_id !== req.userId) {
        return res.status(404).json({ error: "Lead não encontrado" });
      }
      const suggestions = await getSuggestionsForLead(leadId);
      res.json(suggestions);
    } catch (err: any) {
      console.error("[kanban] get suggestions:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/ai/stage-suggestions/:leadId/pending",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const lead = await getLeadById(pickParam(req.params.leadId));
      if (!lead || lead.user_id !== req.userId) {
        return res.status(404).json({ error: "Lead não encontrado" });
      }
      const suggestion = await getPendingSuggestion(lead.id);
      res.json(suggestion);
    } catch (err: any) {
      console.error("[kanban] get pending:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.post(
  "/ai/stage-suggestions/pending-batch",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const leadIdsRaw = Array.isArray(req.body?.leadIds) ? req.body.leadIds : [];
      const leadIds = leadIdsRaw
        .map((id: unknown) => String(id || "").trim())
        .filter(Boolean)
        .slice(0, 500);
      if (leadIds.length === 0) {
        return res.json({});
      }
      const byLead = await getPendingSuggestionsByLeadIds(req.userId!, leadIds);
      res.json(byLead);
    } catch (err: any) {
      console.error("[kanban] pending batch:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.post(
  "/ai/stage-suggestions/:id/approve",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await approveSuggestion({
        suggestionId: pickParam(req.params.id),
        userId: req.userId!,
        note: req.body.note,
      });
      res.json(result);
    } catch (err: any) {
      console.error("[kanban] approve:", err);
      res.status(400).json({ error: err.message });
    }
  },
);

router.post(
  "/ai/stage-suggestions/:id/reject",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { reason } = req.body;
      if (!reason) {
        return res.status(400).json({ error: "reason é obrigatório" });
      }
      const result = await rejectSuggestion({
        suggestionId: pickParam(req.params.id),
        userId: req.userId!,
        reason,
      });
      res.json(result);
    } catch (err: any) {
      console.error("[kanban] reject:", err);
      res.status(400).json({ error: err.message });
    }
  },
);

router.post(
  "/ai/stage-suggestions/:id/correct",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { finalStageId, reason } = req.body;
      if (!finalStageId || !reason) {
        return res.status(400).json({ error: "finalStageId e reason são obrigatórios" });
      }
      const result = await correctSuggestion({
        suggestionId: pickParam(req.params.id),
        userId: req.userId!,
        finalStageId,
        reason,
      });
      res.json(result);
    } catch (err: any) {
      console.error("[kanban] correct:", err);
      res.status(400).json({ error: err.message });
    }
  },
);

// ────────────────────── Metrics ──────────────────────

router.get(
  "/ai/transition-metrics",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const metrics = await getAllMetrics(req.userId!);
      res.json(metrics);
    } catch (err: any) {
      console.error("[kanban] metrics:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

// ────────────────────── Policies ──────────────────────

router.get(
  "/ai/automation-policies",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const policies = await getAllPolicies(req.userId!);
      res.json(policies);
    } catch (err: any) {
      console.error("[kanban] get policies:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

router.patch(
  "/ai/automation-policies",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = (req.workspaceUserId || req.userId)!;
      const { fromStageId, toStageId, ...updates } = req.body;
      if (!fromStageId || !toStageId) {
        return res.status(400).json({ error: "fromStageId e toStageId são obrigatórios" });
      }
      const policy = await upsertPolicy({
        userId,
        fromStageId,
        toStageId,
        updates,
      });
      res.json(policy);
    } catch (err: any) {
      console.error("[kanban] update policy:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

export default router;
