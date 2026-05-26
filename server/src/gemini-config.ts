/**
 * Configuração centralizada Gemini (generateContent API).
 * @see https://ai.google.dev/gemini-api/docs/structured-output
 */

import type { LlmJsonSchema } from "./llm-response-schemas.js";

const envPrimary = process.env.GEMINI_MODEL?.trim();

/** Modelo principal GA (Gemini 3.5 Flash). */
export const GEMINI_MODEL_PRIMARY = envPrimary || "gemini-3.5-flash";

/** Fallbacks se o modelo principal não estiver disponível na conta/região. */
export const GEMINI_MODEL_FALLBACKS = [
  "gemini-2.5-flash",
  "gemini-2.0-flash",
] as const;

export const GEMINI_MODELS = [
  GEMINI_MODEL_PRIMARY,
  ...GEMINI_MODEL_FALLBACKS.filter((m) => m !== GEMINI_MODEL_PRIMARY),
];

export type GeminiGenerationConfigOptions = {
  json?: boolean;
  /** JSON Schema para Structured Output (responseJsonSchema). */
  responseJsonSchema?: LlmJsonSchema;
  /** MEDIUM recomendado para análises estruturadas; HIGH para tarefas mais complexas. */
  thinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
};

/** generationConfig alinhado à migração Gemini 3.x (sem temperature/top_p/top_k). */
export const buildGeminiGenerationConfig = (
  options: GeminiGenerationConfigOptions = {},
): Record<string, unknown> => {
  const { json = false, responseJsonSchema, thinkingLevel = "MEDIUM" } = options;
  return {
    ...(json ? { responseMimeType: "application/json" } : {}),
    ...(responseJsonSchema ? { responseJsonSchema } : {}),
    thinkingConfig: {
      thinkingLevel,
    },
  };
};
