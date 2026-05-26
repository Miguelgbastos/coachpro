import {
  GEMINI_MODELS,
  buildGeminiGenerationConfig,
} from "./gemini-config.js";
import { kommoWidgetOutputJsonSchema } from "./llm-response-schemas.js";

type BantBlock = {
  budget: string;
  authority: string;
  need: string;
  timeline: string;
};

export type KommoWidgetOutput = {
  perfil_disc: string;
  bant: BantBlock;
  dor_real: string;
  erros_conversao: string;
  proxima_acao: string;
};

const HISTORICO_MAX_CHARS = 35_000;

const getGeminiKey = (): string => {
  const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!key?.trim()) {
    throw new Error("GEMINI_API_KEY não configurada no backend.");
  }
  return key.trim();
};

const sanitizeHistorico = (raw: string): string => {
  const cleaned = raw.replace(/\u0000/g, "").trim();
  if (cleaned.length <= HISTORICO_MAX_CHARS) return cleaned;
  return cleaned.slice(cleaned.length - HISTORICO_MAX_CHARS);
};

const fallbackOutput = (): KommoWidgetOutput => ({
  perfil_disc: "Indisponível",
  bant: {
    budget: "Não identificado",
    authority: "Não identificado",
    need: "Não identificado",
    timeline: "Não identificado",
  },
  dor_real:
    "Análise indisponível no momento por alta demanda. Recomendado revisar manualmente os pontos de dor do cliente.",
  erros_conversao:
    "Não foi possível processar automaticamente agora. Tente novamente em alguns minutos.",
  proxima_acao:
    "Retomar com mensagem consultiva, validar contexto de compra e confirmar próximos passos em call curta.",
});

const parseWidgetOutput = (raw: unknown): KommoWidgetOutput => {
  const base = fallbackOutput();
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const bantObj =
    obj.bant && typeof obj.bant === "object"
      ? (obj.bant as Record<string, unknown>)
      : {};

  return {
    perfil_disc:
      typeof obj.perfil_disc === "string" && obj.perfil_disc.trim()
        ? obj.perfil_disc.trim()
        : base.perfil_disc,
    bant: {
      budget:
        typeof bantObj.budget === "string" && bantObj.budget.trim()
          ? bantObj.budget.trim()
          : base.bant.budget,
      authority:
        typeof bantObj.authority === "string" && bantObj.authority.trim()
          ? bantObj.authority.trim()
          : base.bant.authority,
      need:
        typeof bantObj.need === "string" && bantObj.need.trim()
          ? bantObj.need.trim()
          : base.bant.need,
      timeline:
        typeof bantObj.timeline === "string" && bantObj.timeline.trim()
          ? bantObj.timeline.trim()
          : base.bant.timeline,
    },
    dor_real:
      typeof obj.dor_real === "string" && obj.dor_real.trim()
        ? obj.dor_real.trim()
        : base.dor_real,
    erros_conversao:
      typeof obj.erros_conversao === "string" && obj.erros_conversao.trim()
        ? obj.erros_conversao.trim()
        : base.erros_conversao,
    proxima_acao:
      typeof obj.proxima_acao === "string" && obj.proxima_acao.trim()
        ? obj.proxima_acao.trim()
        : base.proxima_acao,
  };
};

const callGeminiWidgetAnalysis = async (
  leadId: number,
  historicoBruto: string,
): Promise<KommoWidgetOutput> => {
  const apiKey = getGeminiKey();
  const historico = sanitizeHistorico(historicoBruto);

  const prompt = `Você é um consultor sênior de vendas em turismo.
Analise o histórico bruto de conversa de um lead no Kommo CRM e retorne JSON ESTRITAMENTE no formato abaixo:
{
  "perfil_disc": "D/I/S/C predominante",
  "bant": {
    "budget": "texto curto",
    "authority": "texto curto",
    "need": "texto curto",
    "timeline": "texto curto"
  },
  "dor_real": "resumo curto da dor real",
  "erros_conversao": "principais erros de condução comercial",
  "proxima_acao": "próxima ação prática para aumentar chance de avanço"
}

Regras:
- Seja específico e objetivo.
- Não use markdown.
- Não inclua campos extras.
- Se faltar informação, indique "Não identificado" nos campos relevantes.

Lead ID: ${leadId}

Histórico bruto:
${historico}`;

  let lastError: Error | null = null;
  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: buildGeminiGenerationConfig({
            json: true,
            responseJsonSchema: kommoWidgetOutputJsonSchema,
          }),
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        if (response.status === 404 || body.includes("NOT_FOUND")) continue;
        throw new Error(`Gemini ${model}: ${response.status} ${body}`);
      }
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) throw new Error("Resposta vazia do Gemini para widget.");
      const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
      const parsed = JSON.parse(cleaned);
      return parseWidgetOutput(parsed);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }
  }
  throw lastError ?? new Error("Nenhum modelo Gemini disponível.");
};

export const analyzeKommoWidgetPayload = async (
  leadId: number,
  historicoBruto: string,
): Promise<{ output: KommoWidgetOutput; usedFallback: boolean; fallbackReason?: string }> => {
  try {
    const output = await callGeminiWidgetAnalysis(leadId, historicoBruto);
    return { output, usedFallback: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      output: {
        ...fallbackOutput(),
        erros_conversao: `${fallbackOutput().erros_conversao} Motivo: ${message}`,
      },
      usedFallback: true,
      fallbackReason: message,
    };
  }
};

export const buildKommoWidgetNoteText = (
  leadId: number,
  output: KommoWidgetOutput,
  usedFallback: boolean,
): string => {
  const fallbackHeader = usedFallback
    ? "Análise gerada com fallback por indisponibilidade temporária da IA."
    : "Análise gerada pelo Coach Pro AI.";

  return [
    "Coach Pro - Analise via Widget Kommo",
    `Lead ID: ${leadId}`,
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
    fallbackHeader,
    "",
    "Perfil DISC:",
    output.perfil_disc,
    "",
    "BANT:",
    `- Budget: ${output.bant.budget}`,
    `- Authority: ${output.bant.authority}`,
    `- Need: ${output.bant.need}`,
    `- Timeline: ${output.bant.timeline}`,
    "",
    "Dor real:",
    output.dor_real,
    "",
    "Erros de conversao:",
    output.erros_conversao,
    "",
    "Proxima acao:",
    output.proxima_acao,
  ].join("\n");
};

export const parseKommoWidgetNoteText = (
  noteText: string,
): { output: KommoWidgetOutput; generatedAt: string | null } | null => {
  const text = String(noteText || "").replace(/\r\n/g, "\n");
  if (!text) return null;
  if (text.indexOf("Coach Pro - Analise via Widget Kommo") < 0) return null;

  const section = (startLabel: string, endLabel?: string): string => {
    const start = text.indexOf(startLabel);
    if (start < 0) return "";
    const from = start + startLabel.length;
    const to = endLabel ? text.indexOf(endLabel, from) : -1;
    const chunk = to >= 0 ? text.slice(from, to) : text.slice(from);
    return chunk.trim();
  };

  const generatedRaw = section("Gerado em:", "\n");
  const perfilDisc = section("Perfil DISC:\n", "\n\nBANT:");
  const bantBlock = section("BANT:\n", "\n\nDor real:");
  const dorReal = section("Dor real:\n", "\n\nErros de conversao:");
  const errosConversao = section("Erros de conversao:\n", "\n\nProxima acao:");
  const proximaAcao = section("Proxima acao:\n");

  const getBant = (label: string): string => {
    const regex = new RegExp(`-\\s*${label}:\\s*(.+)`, "i");
    const match = bantBlock.match(regex);
    return match?.[1]?.trim() || "Não identificado";
  };

  const parsed = parseWidgetOutput({
    perfil_disc: perfilDisc || "Não identificado",
    bant: {
      budget: getBant("Budget"),
      authority: getBant("Authority"),
      need: getBant("Need"),
      timeline: getBant("Timeline"),
    },
    dor_real: dorReal || "Não identificado",
    erros_conversao: errosConversao || "Não identificado",
    proxima_acao: proximaAcao || "Não identificado",
  });

  let generatedAtIso: string | null = null;
  if (generatedRaw) {
    const parts = generatedRaw.trim();
    const parsedMs = Date.parse(parts);
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      generatedAtIso = new Date(parsedMs).toISOString();
    }
  }

  return { output: parsed, generatedAt: generatedAtIso };
};
