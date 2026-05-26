/**
 * JSON Schemas para Structured Output no backend (Gemini REST API).
 * Mantido alinhado a src/services/llm-response-schemas.ts
 */

const pilarScoreSchema = {
  type: "object",
  properties: {
    nota: { type: "number" },
    justificativa: { type: "string" },
  },
  required: ["nota", "justificativa"],
  additionalProperties: false,
} as const;

export const analysisResultJsonSchema = {
  type: "object",
  properties: {
    score: { type: "number" },
    strengths: { type: "array", items: { type: "string" } },
    improvements: { type: "array", items: { type: "string" } },
    coachingTips: { type: "string" },
  },
  required: ["score", "strengths", "improvements", "coachingTips"],
  additionalProperties: false,
} as const;

export const heatmapAnalysisJsonSchema = {
  type: "object",
  properties: {
    analise: {
      type: "object",
      properties: {
        estrutura: pilarScoreSchema,
        spiced: pilarScoreSchema,
        solucao: pilarScoreSchema,
        objeções: pilarScoreSchema,
        rapport: pilarScoreSchema,
      },
      required: ["estrutura", "spiced", "solucao", "objeções", "rapport"],
      additionalProperties: false,
    },
    nota_final: { type: "number" },
    performance_status: {
      type: "string",
      enum: ["Em desenvolvimento", "Destaque", "Alerta"],
    },
    nota_diagnostico: { type: "number", nullable: true },
    nota_qualificacao: { type: "number", nullable: true },
    nota_autoridade: { type: "number", nullable: true },
    probabilidade_fechamento: { type: "number", nullable: true },
  },
  required: [
    "analise",
    "nota_final",
    "performance_status",
    "nota_diagnostico",
    "nota_qualificacao",
    "nota_autoridade",
    "probabilidade_fechamento",
  ],
  additionalProperties: false,
} as const;

export const objectionExtractionJsonSchema = {
  type: "object",
  properties: {
    objeções: {
      type: "array",
      items: {
        type: "object",
        properties: {
          texto: { type: "string" },
          tipo: { type: "string" },
          saidBy: { type: "string", enum: ["cliente", "atendente"] },
          foiTratada: { type: "boolean" },
          respostaOuContexto: { type: "string", nullable: true },
        },
        required: ["texto", "tipo", "saidBy", "foiTratada", "respostaOuContexto"],
        additionalProperties: false,
      },
    },
  },
  required: ["objeções"],
  additionalProperties: false,
} as const;

export const salesScriptJsonSchema = {
  type: "object",
  properties: {
    titulo: { type: "string" },
    resumo_conversa: { type: "string" },
    gatilhos_identificados: { type: "array", items: { type: "string" } },
    script_recomendado: {
      type: "array",
      items: {
        type: "object",
        properties: {
          etapa: { type: "number" },
          titulo: { type: "string" },
          fala_sugerida: { type: "string" },
          objetivo: { type: "string" },
        },
        required: ["etapa", "titulo", "fala_sugerida", "objetivo"],
        additionalProperties: false,
      },
    },
    dicas_aplicacao: { type: "array", items: { type: "string" } },
    objecoes_previstas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          objecao: { type: "string" },
          resposta_sugerida: { type: "string" },
        },
        required: ["objecao", "resposta_sugerida"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "titulo",
    "resumo_conversa",
    "gatilhos_identificados",
    "script_recomendado",
    "dicas_aplicacao",
    "objecoes_previstas",
  ],
  additionalProperties: false,
} as const;

export const kommoWidgetOutputJsonSchema = {
  type: "object",
  properties: {
    perfil_disc: { type: "string" },
    bant: {
      type: "object",
      properties: {
        budget: { type: "string" },
        authority: { type: "string" },
        need: { type: "string" },
        timeline: { type: "string" },
      },
      required: ["budget", "authority", "need", "timeline"],
      additionalProperties: false,
    },
    dor_real: { type: "string" },
    erros_conversao: { type: "string" },
    proxima_acao: { type: "string" },
  },
  required: ["perfil_disc", "bant", "dor_real", "erros_conversao", "proxima_acao"],
  additionalProperties: false,
} as const;

export const dashboardInsightsJsonSchema = {
  type: "object",
  properties: {
    diagnostico: { type: "string" },
    acoes: { type: "array", items: { type: "string" } },
    recomendacoes: {
      type: "object",
      properties: {
        livro: {
          type: "object",
          properties: {
            titulo: { type: "string" },
            autor: { type: "string" },
          },
          required: ["titulo", "autor"],
          additionalProperties: false,
        },
        podcast: {
          type: "object",
          properties: {
            programa: { type: "string" },
            episodio: { type: "string" },
          },
          required: ["programa", "episodio"],
          additionalProperties: false,
        },
        video: {
          type: "object",
          properties: {
            titulo: { type: "string" },
            canal: { type: "string" },
            videoId: { type: "string" },
          },
          required: ["titulo", "canal", "videoId"],
          additionalProperties: false,
        },
      },
      required: ["livro", "podcast", "video"],
      additionalProperties: false,
    },
  },
  required: ["diagnostico", "acoes", "recomendacoes"],
  additionalProperties: false,
} as const;

export const aiStageSuggestionJsonSchema = {
  type: "object",
  properties: {
    suggested_stage: { type: "string" },
    confidence: { type: "number" },
    reasons: { type: "array", items: { type: "string" } },
    closing_score: { type: "number" },
    objections: { type: "array", items: { type: "string" } },
    next_best_action: { type: "string" },
    risk_flags: { type: "array", items: { type: "string" } },
  },
  required: [
    "suggested_stage",
    "confidence",
    "reasons",
    "closing_score",
    "objections",
    "next_best_action",
    "risk_flags",
  ],
  additionalProperties: false,
} as const;

export type LlmJsonSchema = Record<string, unknown>;
