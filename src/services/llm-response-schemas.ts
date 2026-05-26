/**
 * JSON Schemas para Structured Output (Gemini responseJsonSchema / OpenAI json_schema).
 * @see https://ai.google.dev/gemini-api/docs/structured-output
 */

const pilarScoreSchema = {
  type: "object",
  properties: {
    nota: { type: "number", description: "Nota de 0 a 10" },
    justificativa: { type: "string", description: "Justificativa curta" },
  },
  required: ["nota", "justificativa"],
  additionalProperties: false,
} as const;

export const analysisResultJsonSchema = {
  type: "object",
  properties: {
    score: { type: "number", description: "Score de qualidade de 0 a 100" },
    strengths: {
      type: "array",
      items: { type: "string" },
      description: "Pontos fortes identificados",
    },
    improvements: {
      type: "array",
      items: { type: "string" },
      description: "Oportunidades de melhoria",
    },
    coachingTips: { type: "string", description: "Dicas de coaching acionáveis" },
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
    nota_final: { type: "number", description: "Média aritmética dos pilares (0-10)" },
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

export type LlmJsonSchema = Record<string, unknown>;
