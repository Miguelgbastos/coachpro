import { supabaseAdmin } from "../supabase-admin.js";
import type { AIStageSuggestion, AISuggestionPayload, PipelineStage } from "./types.js";
import { getPipelineStages, getLeadById } from "./kanban-stage-service.js";
import { generateAnalysisJson, getPrimaryLlmModelName } from "../llm-analysis-service.js";
import { aiStageSuggestionJsonSchema } from "../llm-response-schemas.js";

const db = (): any => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  return supabaseAdmin;
};

const STAGE_SUGGESTION_SYSTEM = `Você é um analista de vendas especializado em mover leads no pipeline comercial.
Analise conversas entre vendedor e cliente e sugira o próximo estágio do pipeline para o lead.

Regras:
- Analise intenção de compra, objeções, urgência, pedidos de proposta/preço, ausência de resposta, confirmação de compra
- "ganhou" só pode ser sugerido se houver confirmação explícita de compra/pagamento na conversa
- "perdeu" exige sinais claros: desqualificação, cancelamento, inatividade longa com sinal textual
- NÃO sugira regressões (ex: em_negociacao → qualificando) sem evidência forte
- Se o lead está no estágio correto, retorne o estágio atual
- A confiança (0.0 a 1.0) deve refletir a certeza baseada em evidência textual
- Responda EXCLUSIVAMENTE em JSON válido com a estrutura solicitada no prompt do usuário`;

const buildStageSuggestionPrompt = (params: {
  messages: Array<{ sender: string; text: string; timestamp?: string }>;
  currentStageName: string;
  stages: PipelineStage[];
  criteriaContext?: string;
}): string => {
  const conversation = params.messages
    .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
    .join("\n");

  const stageList = params.stages
    .map((s) => `- ${s.slug} (${s.name})${s.is_terminal ? ` [terminal: ${s.terminal_type}]` : ""}`)
    .join("\n");

  const criteria = params.criteriaContext
    ? `\n### Contexto de negócio / critérios configurados:\n${params.criteriaContext}\n`
    : "";

  return `Analise a conversa e sugira o próximo estágio do pipeline para este lead.

### Estágio atual do lead: ${params.currentStageName}

### Estágios disponíveis no pipeline:
${stageList}

${criteria}

### Conversa (WhatsApp):
${conversation}

### Responda EXCLUSIVAMENTE em JSON válido com esta estrutura:
{
  "suggested_stage": "slug do estágio sugerido",
  "confidence": 0.0 a 1.0,
  "reasons": ["motivo 1", "motivo 2"],
  "closing_score": 0 a 100,
  "objections": ["objeção 1"],
  "next_best_action": "próxima ação recomendada",
  "risk_flags": ["flag de risco se houver"]
}`;
};

const parseSuggestionPayload = (raw: string): AISuggestionPayload => {
  const cleaned = raw.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
  const parsed = JSON.parse(cleaned);

  return {
    suggested_stage: String(parsed.suggested_stage || ""),
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
    reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [],
    closing_score: parsed.closing_score != null ? Math.max(0, Math.min(100, Number(parsed.closing_score))) : 0,
    objections: Array.isArray(parsed.objections) ? parsed.objections.map(String) : [],
    next_best_action: String(parsed.next_best_action || ""),
    risk_flags: Array.isArray(parsed.risk_flags) ? parsed.risk_flags.map(String) : [],
  };
};

export const analyzeAndSuggestStage = async (params: {
  userId: string;
  leadId: string;
  conversationId: string;
  messages: Array<{ sender: string; text: string; timestamp?: string }>;
  criteriaContext?: string;
}): Promise<AIStageSuggestion> => {
  const lead = await getLeadById(params.leadId);
  if (!lead) throw new Error("Lead não encontrado");
  if (lead.user_id !== params.userId) throw new Error("Acesso negado");

  const stages = await getPipelineStages(lead.pipeline_id);
  const currentStage = stages.find((s) => s.id === lead.stage_id);
  if (!currentStage) throw new Error("Estágio atual não encontrado");

  await expirePendingSuggestions(params.leadId);

  const userText = buildStageSuggestionPrompt({
    messages: params.messages,
    currentStageName: currentStage.name,
    stages,
    criteriaContext: params.criteriaContext,
  });

  const rawText = await generateAnalysisJson(
    STAGE_SUGGESTION_SYSTEM,
    userText,
    aiStageSuggestionJsonSchema,
  );
  const payload = parseSuggestionPayload(rawText);

  const suggestedStage = stages.find((s) => s.slug === payload.suggested_stage);
  if (!suggestedStage) {
    throw new Error(`Estágio sugerido '${payload.suggested_stage}' não existe no pipeline`);
  }

  const { data, error } = await db()
    .from("ai_stage_suggestions")
    .insert({
      user_id: params.userId,
      lead_id: params.leadId,
      conversation_id: params.conversationId,
      current_stage_id: currentStage.id,
      suggested_stage_id: suggestedStage.id,
      confidence: payload.confidence,
      reasons: payload.reasons,
      objections: payload.objections,
      closing_score: payload.closing_score,
      next_best_action: payload.next_best_action,
      risk_flags: payload.risk_flags,
      model_name: getPrimaryLlmModelName(),
      raw_payload: payload,
      status: "pending",
    })
    .select()
    .single();

  if (error) throw error;
  return data as AIStageSuggestion;
};

export const getSuggestionsForLead = async (
  leadId: string,
  limit = 20,
): Promise<AIStageSuggestion[]> => {
  const { data, error } = await db()
    .from("ai_stage_suggestions")
    .select("*")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as AIStageSuggestion[];
};

export const getPendingSuggestion = async (
  leadId: string,
): Promise<AIStageSuggestion | null> => {
  const { data, error } = await db()
    .from("ai_stage_suggestions")
    .select("*")
    .eq("lead_id", leadId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as AIStageSuggestion) ?? null;
};

export const getPendingSuggestionsByLeadIds = async (
  userId: string,
  leadIds: string[],
): Promise<Record<string, AIStageSuggestion>> => {
  const uniqueLeadIds = Array.from(new Set(leadIds.filter(Boolean)));
  if (uniqueLeadIds.length === 0) return {};

  const { data, error } = await db()
    .from("ai_stage_suggestions")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "pending")
    .in("lead_id", uniqueLeadIds)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const result: Record<string, AIStageSuggestion> = {};
  for (const row of (data ?? []) as AIStageSuggestion[]) {
    if (!row?.lead_id) continue;
    if (!result[row.lead_id]) {
      result[row.lead_id] = row;
    }
  }
  return result;
};

export const getSuggestionById = async (
  id: string,
): Promise<AIStageSuggestion | null> => {
  const { data, error } = await db()
    .from("ai_stage_suggestions")
    .select("*")
    .eq("id", id)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return (data as AIStageSuggestion) ?? null;
};

export const updateSuggestionStatus = async (
  id: string,
  status: AIStageSuggestion["status"],
): Promise<void> => {
  const { error } = await db()
    .from("ai_stage_suggestions")
    .update({ status })
    .eq("id", id);
  if (error) throw error;
};

const expirePendingSuggestions = async (leadId: string): Promise<void> => {
  const { error } = await db()
    .from("ai_stage_suggestions")
    .update({ status: "expired" })
    .eq("lead_id", leadId)
    .eq("status", "pending");
  if (error) throw error;
};
