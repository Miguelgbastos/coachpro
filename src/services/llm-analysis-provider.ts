/**
 * Provedor de LLM para análises (clássica, heatmap, objeções).
 * Gemini é o primário com Structured Output (responseJsonSchema); OpenAI é fallback.
 */
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { LlmJsonSchema } from "./llm-response-schemas";

const GEMINI_MODEL =
  (import.meta.env.VITE_GEMINI_MODEL as string | undefined)?.trim() ||
  "gemini-3.5-flash";

const OPENAI_MODEL =
  (import.meta.env.VITE_OPENAI_MODEL as string | undefined)?.trim() ||
  (import.meta.env.OPENAI_MODEL as string | undefined)?.trim() ||
  "gpt-4o-mini";

const GEMINI_THINKING_CONFIG = {
  thinkingConfig: {
    thinkingLevel: ThinkingLevel.MEDIUM,
  },
} as const;

const getGeminiApiKey = (): string => {
  const key =
    (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ||
    (import.meta.env.GEMINI_API_KEY as string | undefined)?.trim();
  if (!key) {
    throw new Error(
      "Chave da API Gemini em falta. Defina VITE_GEMINI_API_KEY no .env.",
    );
  }
  return key;
};

const getOpenAIApiKey = (): string => {
  const key =
    (import.meta.env.VITE_OPENAI_API_KEY as string | undefined)?.trim() ||
    (import.meta.env.OPENAI_API_KEY as string | undefined)?.trim();
  if (!key) {
    throw new Error(
      "Chave da API OpenAI em falta. Defina VITE_OPENAI_API_KEY no .env.",
    );
  }
  return key;
};

const callGeminiJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey: getGeminiApiKey() });
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userText,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      ...(responseJsonSchema ? { responseJsonSchema } : {}),
      ...GEMINI_THINKING_CONFIG,
    },
  });
  const text = res.text;
  return typeof text === "string" ? text.trim() : "";
};

const callGeminiText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey: getGeminiApiKey() });
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userText,
    config: {
      systemInstruction,
      ...GEMINI_THINKING_CONFIG,
    },
  });
  const text = res.text;
  return typeof text === "string" ? text.trim() : "";
};

const callOpenAIText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> => {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userText },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `OpenAI HTTP ${response.status}: ${errorBody.slice(0, 240)}`,
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
};

const buildOpenAiJsonResponseFormat = (
  responseJsonSchema?: LlmJsonSchema,
): Record<string, unknown> => {
  if (!responseJsonSchema) {
    return { type: "json_object" };
  }
  return {
    type: "json_schema",
    json_schema: {
      name: "structured_output",
      strict: true,
      schema: responseJsonSchema,
    },
  };
};

const callOpenAIJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> => {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userText },
      ],
      response_format: buildOpenAiJsonResponseFormat(responseJsonSchema),
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `OpenAI HTTP ${response.status}: ${errorBody.slice(0, 240)}`,
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
};

/** Gera JSON para análises: tenta Gemini (schema) e cai para OpenAI se necessário. */
export const generateAnalysisJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> =>
  runWithOpenAiFallback(
    () => callGeminiJson(systemInstruction, userText, responseJsonSchema),
    () => callOpenAIJson(systemInstruction, userText, responseJsonSchema),
    "Gemini e OpenAI falharam ao gerar a análise (resposta vazia).",
  );

const runWithOpenAiFallback = async (
  geminiCall: () => Promise<string>,
  openAiCall: () => Promise<string>,
  emptyMessage: string,
): Promise<string> => {
  let geminiFailure: unknown;

  try {
    const geminiRaw = await geminiCall();
    if (geminiRaw) return geminiRaw;
    geminiFailure = new Error("Gemini retornou resposta vazia.");
  } catch (error) {
    geminiFailure = error;
  }

  if (import.meta.env.DEV) {
    console.warn(
      "[llm-analysis] Gemini indisponível; usando OpenAI como fallback.",
      geminiFailure,
    );
  }

  const openAiRaw = await openAiCall();
  if (!openAiRaw) {
    throw new Error(emptyMessage);
  }
  return openAiRaw;
};

/** Gera texto livre (ex.: prompt de critérios): Gemini primário, OpenAI fallback. */
export const generateAnalysisText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> =>
  runWithOpenAiFallback(
    () => callGeminiText(systemInstruction, userText),
    () => callOpenAIText(systemInstruction, userText),
    "Gemini e OpenAI falharam ao gerar o texto (resposta vazia).",
  );
