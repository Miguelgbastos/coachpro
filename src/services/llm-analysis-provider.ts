/**
 * Provedor de LLM para análises — roteado pelo backend (chaves no servidor).
 * Gemini Structured Output + fallback OpenAI.
 */
import { supabase } from "../lib/supabase";
import type { LlmJsonSchema } from "./llm-response-schemas";

const BACKEND_PORT = 3000;
const REQUEST_TIMEOUT_MS = 120_000;

const getApiBaseUrl = (): string => {
  const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return `http://localhost:${BACKEND_PORT}`;
};

const getAuthToken = async (): Promise<string | null> => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
};

const callLlmBackend = async (
  endpoint: "generate-json" | "generate-text",
  body: Record<string, unknown>,
): Promise<string> => {
  const token = await getAuthToken();
  if (!token) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${getApiBaseUrl()}/api/llm/${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => ({}))) as {
      text?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || `Erro HTTP ${response.status} no servidor LLM.`);
    }

    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!text) {
      throw new Error("Servidor LLM retornou resposta vazia.");
    }
    return text;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo esgotado ao aguardar resposta da IA.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
};

/** Gera JSON para análises via backend (Gemini schema + OpenAI fallback). */
export const generateAnalysisJson = async (
  systemInstruction: string,
  userText: string,
  responseJsonSchema?: LlmJsonSchema,
): Promise<string> =>
  callLlmBackend("generate-json", {
    systemInstruction,
    userText,
    responseJsonSchema: responseJsonSchema ?? null,
  });

/** Gera texto livre via backend. */
export const generateAnalysisText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> =>
  callLlmBackend("generate-text", {
    systemInstruction,
    userText,
  });
