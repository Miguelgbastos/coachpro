/**
 * Gera insights do dashboard via LLM no servidor (OpenAI primário + fallback Gemini).
 */

import { generateAnalysisJson } from "./llm-analysis-service.js";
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

const DASHBOARD_INSIGHTS_SYSTEM = `Você é um Head de Sales Enablement sênior.
Analise dashboards de performance de vendas e retorne EXATAMENTE um objeto JSON válido (sem markdown, sem \`\`\`json) com esta estrutura:
{
  "diagnostico": "1 parágrafo curto apontando o principal gargalo de forma profissional",
  "acoes": ["ação prática 1 para focar nesta semana", "ação prática 2", "ação prática 3"],
  "recomendacoes": {
    "livro": { "titulo": "Nome exato do livro em português ou inglês", "autor": "Nome do autor" },
    "podcast": { "programa": "Nome do podcast", "episodio": "Tema ou nome do episódio" },
    "video": { "titulo": "Título de um vídeo real no YouTube", "canal": "Nome do canal", "videoId": "ID exato de 11 caracteres do vídeo (ex: dQw4w9WgXcQ)" }
  }
}`;

export async function generateDashboardInsights(
  dashboardData: DashboardDataForInsights,
): Promise<DashboardInsightsResult> {
  const userText = `Analise o seguinte dashboard de performance de vendas de uma equipe/instância:
- Média Geral: ${dashboardData.mediaGeral}/10
- Pilares da Conversa (0 a 10): ${JSON.stringify(dashboardData.pilares)}
- Aderência a Metodologias (0 a 100%): ${JSON.stringify(dashboardData.metodologias)}

Identifique os pontos fortes e o principal gargalo.
Crie um plano de ação focado na melhoria contínua.`;

  const raw = await generateAnalysisJson(
    DASHBOARD_INSIGHTS_SYSTEM,
    userText,
    dashboardInsightsJsonSchema,
  );

  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  const parsed = JSON.parse(cleaned) as DashboardInsightsResult;
  return {
    diagnostico: parsed.diagnostico ?? "",
    acoes: Array.isArray(parsed.acoes) ? parsed.acoes : [],
    recomendacoes: parsed.recomendacoes ?? {},
  };
}
