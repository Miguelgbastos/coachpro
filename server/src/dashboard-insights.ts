/**
 * Gera insights do dashboard via API Gemini (chave apenas no servidor).
 * Variável de ambiente: GEMINI_API_KEY ou VITE_GEMINI_API_KEY
 */

import {
  GEMINI_MODELS,
  buildGeminiGenerationConfig,
} from "./gemini-config.js";
import { dashboardInsightsJsonSchema } from "./llm-response-schemas.js";

export interface DashboardDataForInsights {
  mediaGeral: number;
  pilares: Record<string, number>;
  metodologias: Record<string, number>;
}

export interface DashboardInsightsResult {
  diagnostico: string;
  acoes: string[];
  recomendacoes: {
    livro?: { titulo: string; autor: string };
    podcast?: { programa: string; episodio: string };
    video?: { titulo: string; canal: string; videoId: string };
  };
}

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!key?.trim()) {
    throw new Error(
      "GEMINI_API_KEY não configurada. Adicione no .env do servidor.",
    );
  }
  return key.trim();
}

export async function generateDashboardInsights(
  dashboardData: DashboardDataForInsights,
): Promise<DashboardInsightsResult> {
  const apiKey = getApiKey();

  const prompt = `Você é um Head de Sales Enablement sênior. Analise o seguinte dashboard de performance de vendas de uma equipe/instância:
- Média Geral: ${dashboardData.mediaGeral}/10
- Pilares da Conversa (0 a 10): ${JSON.stringify(dashboardData.pilares)}
- Aderência a Metodologias (0 a 100%): ${JSON.stringify(dashboardData.metodologias)}

Identifique os pontos fortes e o principal gargalo.
Crie um plano de ação focado na melhoria contínua.
Retorne EXATAMENTE um objeto JSON válido (sem markdown, sem \`\`\`json) com esta estrutura:
{
  "diagnostico": "1 parágrafo curto apontando o principal gargalo de forma profissional",
  "acoes": ["ação prática 1 para focar nesta semana", "ação prática 2", "ação prática 3"],
  "recomendacoes": {
    "livro": { "titulo": "Nome exato do livro em português ou inglês", "autor": "Nome do autor" },
    "podcast": { "programa": "Nome do podcast", "episodio": "Tema ou nome do episódio" },
    "video": { "titulo": "Título de um vídeo real no YouTube", "canal": "Nome do canal", "videoId": "ID exato de 11 caracteres do vídeo (ex: dQw4w9WgXcQ)" }
  }
}`;

  let lastError: Error | null = null;
  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: buildGeminiGenerationConfig({
            json: true,
            responseJsonSchema: dashboardInsightsJsonSchema,
          }),
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        if (res.status === 404 || errBody.includes("NOT_FOUND")) {
          lastError = new Error(`Modelo ${model} não disponível`);
          continue;
        }
        throw new Error(`Gemini API: ${res.status} ${errBody}`);
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        throw new Error("Resposta da API sem texto");
      }

      const raw = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
      const parsed = JSON.parse(raw) as DashboardInsightsResult;
      return {
        diagnostico: parsed.diagnostico ?? "",
        acoes: Array.isArray(parsed.acoes) ? parsed.acoes : [],
        recomendacoes: parsed.recomendacoes ?? {},
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      continue;
    }
  }

  throw lastError ?? new Error("Nenhum modelo Gemini disponível.");
}
