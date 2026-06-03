/**
 * Geração LLM no servidor (OpenAI primário + fallback Gemini).
 * Evita chamadas diretas do browser às APIs de IA (chaves só no servidor).
 */
import {
  GEMINI_MODELS,
  buildGeminiGenerationConfig,
} from "./gemini-config.js";

export type LlmJsonSchema = Record<string, unknown>;

const getGeminiKey = (): string => {
  const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!key?.trim()) {
    throw new Error("GEMINI_API_KEY não configurada no servidor.");
  }
  return key.trim();
};

const getOpenAIKey = (): string => {
  const key = process.env.OPENAI_API_KEY || process.env.VITE_OPENAI_API_KEY;
  if (!key?.trim()) {
    throw new Error("OPENAI_API_KEY não configurada no servidor.");
  }
  return key.trim();
};

export const getOpenAIModel = (): string =>
  process.env.OPENAI_MODEL?.trim() ||
  process.env.VITE_OPENAI_MODEL?.trim() ||
  "gpt-4o-mini";

export const getPrimaryLlmModelName = (): string => getOpenAIModel();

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

const callGeminiJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> => {
  const apiKey = getGeminiKey();
  const prompt = `${systemInstruction}\n\n---\n\n${userText}`;
  let lastError: Error | null = null;

  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userText }] }],
          generationConfig: buildGeminiGenerationConfig({
            json: true,
            responseJsonSchema,
          }),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        if (
          response.status === 403 ||
          response.status === 404 ||
          body.includes("NOT_FOUND") ||
          body.includes("PERMISSION_DENIED")
        ) {
          lastError = new Error(`Gemini ${model}: ${response.status}`);
          continue;
        }
        throw new Error(`Gemini ${model}: ${response.status} ${body.slice(0, 240)}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        lastError = new Error(`Gemini ${model}: resposta vazia`);
        continue;
      }
      return text;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      const msg = lastError.message;
      if (msg.includes("404") || msg.includes("403") || msg.includes("NOT_FOUND")) {
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error("Nenhum modelo Gemini disponível.");
};

const callGeminiText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> => {
  const apiKey = getGeminiKey();
  let lastError: Error | null = null;

  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userText }] }],
          generationConfig: buildGeminiGenerationConfig({ json: false }),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        if (
          response.status === 403 ||
          response.status === 404 ||
          body.includes("NOT_FOUND") ||
          body.includes("PERMISSION_DENIED")
        ) {
          lastError = new Error(`Gemini ${model}: ${response.status}`);
          continue;
        }
        throw new Error(`Gemini ${model}: ${response.status} ${body.slice(0, 240)}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        lastError = new Error(`Gemini ${model}: resposta vazia`);
        continue;
      }
      return text;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }
  }

  throw lastError ?? new Error("Nenhum modelo Gemini disponível.");
};

const callOpenAIJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> => {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: getOpenAIModel(),
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userText },
      ],
      response_format: buildOpenAiJsonResponseFormat(responseJsonSchema),
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OpenAI HTTP ${response.status}: ${errorBody.slice(0, 240)}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
};

const callOpenAIText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> => {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: getOpenAIModel(),
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userText },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OpenAI HTTP ${response.status}: ${errorBody.slice(0, 240)}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
};

const runWithGeminiFallback = async (
  primaryCall: () => Promise<string>,
  fallbackCall: () => Promise<string>,
  emptyMessage: string,
): Promise<string> => {
  try {
    const primaryRaw = await primaryCall();
    if (primaryRaw) return primaryRaw;
  } catch (error) {
    console.warn(
      "[llm-analysis-server] OpenAI indisponível; tentando Gemini.",
      error,
    );
  }

  try {
    const fallbackRaw = await fallbackCall();
    if (fallbackRaw) return fallbackRaw;
  } catch (error) {
    console.warn("[llm-analysis-server] Gemini fallback falhou.", error);
  }

  throw new Error(emptyMessage);
};

export const generateAnalysisJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> =>
  runWithGeminiFallback(
    () => callOpenAIJson(systemInstruction, userText, responseJsonSchema),
    () => callGeminiJson(systemInstruction, userText, responseJsonSchema),
    "OpenAI e Gemini falharam ao gerar JSON (resposta vazia).",
  );

export const generateAnalysisText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> =>
  runWithGeminiFallback(
    () => callOpenAIText(systemInstruction, userText),
    () => callGeminiText(systemInstruction, userText),
    "OpenAI e Gemini falharam ao gerar texto (resposta vazia).",
  );
