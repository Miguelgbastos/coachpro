/**
 * Integração com Google Gemini (@google/genai) para análise de conversas,
 * heatmap, coach chat e geração de scripts.
 *
 * Análises (clássica/heatmap/objeções): Gemini primário + OpenAI fallback.
 * Requer `VITE_GEMINI_API_KEY` e `VITE_OPENAI_API_KEY` no `.env`.
 */
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  generateAnalysisJson,
  generateAnalysisText,
} from "./src/services/llm-analysis-provider";
import type {
  AnalysisResult,
  ChatSession,
  CriteriaConfig,
  HeatmapAnalysis,
  Message,
  ObjectionExtractionResult,
  SalesScript,
} from "./types";
import {
  getHeatmapAnalysisScope,
  stripHeatmapLayersOutsideScope,
  type HeatmapAnalysisScope,
} from "./src/utils/framework-dashboard-scope";

const GEMINI_MODEL =
  (import.meta.env.VITE_GEMINI_MODEL as string | undefined)?.trim() || "gemini-3.5-flash";

const GEMINI_THINKING_CONFIG = {
  thinkingConfig: {
    thinkingLevel: ThinkingLevel.MEDIUM,
  },
} as const;

const getApiKey = (): string => {
  const key =
    (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ||
    (import.meta.env.GEMINI_API_KEY as string | undefined)?.trim();
  if (!key) {
    throw new Error(
      "Chave da API Gemini em falta. Defina VITE_GEMINI_API_KEY no ficheiro .env na raiz do projeto.",
    );
  }
  return key;
};

const getGenAI = (): GoogleGenAI => new GoogleGenAI({ apiKey: getApiKey() });

export const formatConversationTranscript = (messages: Message[]): string => {
  return messages
    .map((m) => {
      const quem = m.sender === "client" ? "Cliente" : "Atendente";
      return `[${m.timestamp}] ${quem}: ${m.text}`;
    })
    .join("\n");
};

const stripJsonFence = (raw: string): string => {
  let s = raw.trim();
  if (s.startsWith("```")) {
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return s;
};

const safeParseJson = <T>(raw: string, fallback: T): T => {
  try {
    const s = stripJsonFence(raw);
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

const generateText = async (systemInstruction: string, userText: string): Promise<string> => {
  const ai = getGenAI();
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userText,
    config: { systemInstruction, ...GEMINI_THINKING_CONFIG },
  });
  const t = res.text;
  return typeof t === "string" ? t : "";
};

const generateJsonText = async (
  systemInstruction: string,
  userText: string,
): Promise<string> => {
  const ai = getGenAI();
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userText,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      ...GEMINI_THINKING_CONFIG,
    },
  });
  const t = res.text;
  return typeof t === "string" ? t : "";
};

const defaultPilar = { nota: 5, justificativa: "—" };

const emptyHeatmap = (): HeatmapAnalysis => ({
  analise: {
    estrutura: { ...defaultPilar },
    spiced: { ...defaultPilar },
    solucao: { ...defaultPilar },
    objeções: { ...defaultPilar },
    rapport: { ...defaultPilar },
  },
  nota_final: 5,
  performance_status: "Em desenvolvimento",
});

const buildMethodologyBlockForHeatmap = (scope: HeatmapAnalysisScope): string => {
  if (!scope.filterActive) {
    return `Opcionalmente podes preencher nota_diagnostico, nota_qualificacao, nota_autoridade e probabilidade_fechamento (0-100) quando fizerem sentido.`;
  }

  const layerLines: string[] = [];
  if (scope.includeLayerMetrics.diagnostico) {
    const sub =
      scope.adherence.find((a) => a.metric === "diagnostico")?.subtitle ?? "Diagnóstico";
    layerLines.push(
      `- nota_diagnostico (0-100): aderência ao **${sub}** na conversa (foco principal desta metodologia). Não atribuas como se fosse outra metodologia genérica.`,
    );
  } else {
    layerLines.push("- Não incluas o campo nota_diagnostico (omitir ou null).");
  }
  if (scope.includeLayerMetrics.qualificacao) {
    const sub =
      scope.adherence.find((a) => a.metric === "qualificacao")?.subtitle ?? "Qualificação";
    layerLines.push(
      `- nota_qualificacao (0-100): aderência a **${sub}**.`,
    );
  } else {
    layerLines.push("- Não incluas nota_qualificacao (omitir ou null).");
  }
  if (scope.includeLayerMetrics.autoridade) {
    const sub = scope.adherence.find((a) => a.metric === "autoridade")?.subtitle ?? "Autoridade";
    layerLines.push(
      `- nota_autoridade (0-100): aderência a **${sub}**.`,
    );
  } else {
    layerLines.push("- Não incluas nota_autoridade (omitir ou null).");
  }
  if (scope.includeLayerMetrics.probabilidade_fechamento) {
    const sub =
      scope.adherence.find(
        (a) => a.metric === "probabilidade_fechamento",
      )?.subtitle ?? "Fechamento";
    layerLines.push(
      `- probabilidade_fechamento (0-100): alinhada ao contexto **${sub}** quando aplicável.`,
    );
  } else {
    layerLines.push("- Não incluas probabilidade_fechamento (omitir ou null).");
  }

  const pillars = scope.pillarKeys.join(", ");
  return `METODOLOGIA DO UTILIZADOR (obrigatório respeitar)
O utilizador configurou: ${scope.frameworkNames || "metodologia selecionada"}. Não deves pôr notas "como se" estivesse a avaliar MEDDIC, Challenger, etc., se o utilizador não as escolheu.
nota_final (0-10) deve ser a MÉDIA ARITMÉTICA apenas destes pilares: ${pillars}. Para qualquer pilar fora desta lista, podes pôr nota 0 e justificativa curta: "Fora do âmbito da metodologia selecionada."
Camadas 0-100 (só as indicadas, as outras omite do JSON):
${layerLines.join("\n")}`;
};

/** Análise clássica (score + feedback textual). */
export const analyzeConversation = async (
  messages: Message[],
  prompt: string,
): Promise<AnalysisResult> => {
  const transcript = formatConversationTranscript(messages);
  const sys = `És um coach de vendas. Analisa a conversa de WhatsApp com base nas instruções do utilizador.
Responde APENAS com um único objeto JSON válido (sem markdown), com esta forma exata:
{"score": número de 0 a 100, "strengths": [strings], "improvements": [strings], "coachingTips": string}`;
  const user = `Instruções / critérios:\n${prompt}\n\n--- TRANSCRIÇÃO ---\n${transcript}`;
  const raw = await generateAnalysisJson(sys, user);
  const fallback: AnalysisResult = {
    score: 0,
    strengths: [],
    improvements: [],
    coachingTips:
      "Não foi possível analisar automaticamente. Verifica as chaves VITE_GEMINI_API_KEY e VITE_OPENAI_API_KEY.",
  };
  const parsed = safeParseJson<Partial<AnalysisResult>>(raw, fallback);
  return {
    score: typeof parsed.score === "number" ? parsed.score : fallback.score,
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
    improvements: Array.isArray(parsed.improvements) ? parsed.improvements : [],
    coachingTips: typeof parsed.coachingTips === "string" ? parsed.coachingTips : fallback.coachingTips,
  };
};

/** Heatmap nos 5 pilares + nota final + status (JSON). */
export const analyzeConversationWithHeatmap = async (
  messages: Message[],
  criteria: CriteriaConfig,
  criteriaTextOverride?: string,
  /** Metodologias selecionadas (onboarding) — restringe camadas 0-100 e foco do prompt. */
  analysisScope?: HeatmapAnalysisScope | null,
): Promise<HeatmapAnalysis> => {
  const scope = analysisScope ?? getHeatmapAnalysisScope(null);
  const methodologyBlock = buildMethodologyBlockForHeatmap(scope);

  const transcript = formatConversationTranscript(messages);
  const critBlock = [
    `ESTRUTURA: ${criteria.estrutura}`,
    `FRAMEWORK / SPIN (pilar spiced): ${criteria.spiced}`,
    `SOLUÇÃO: ${criteria.solucao}`,
    `OBJEÇÕES: ${criteria.objeções}`,
    `RAPPORT: ${criteria.rapport}`,
  ].join("\n");
  const extra =
    criteriaTextOverride && criteriaTextOverride.trim().length > 0
      ? `\n\nContexto adicional das respostas do questionário:\n${criteriaTextOverride}`
      : "";

  const sys = `És um auditor de vendas. Avalia a conversa com base nos pilares e critérios indicados.
Cada pilar em "analise" tem nota 0-10 e justificativa curta. Mantém as chaves estrutura, spiced, solução, objeções, rapport em "analise".
performance_status: "Destaque" se nota_final >= 7, "Alerta" se nota_final < 4, senão "Em desenvolvimento".

${methodologyBlock}

Responde APENAS com JSON (camadas 0-100 só se aplicável conforme regras acima):
{
  "analise": {
    "estrutura": { "nota": number, "justificativa": string },
    "spiced": { "nota": number, "justificativa": string },
    "solucao": { "nota": number, "justificativa": string },
    "objeções": { "nota": number, "justificativa": string },
    "rapport": { "nota": number, "justificativa": string }
  },
  "nota_final": number,
  "performance_status": "Em desenvolvimento" | "Destaque" | "Alerta",
  "nota_diagnostico"?: number | null,
  "nota_qualificacao"?: number | null,
  "nota_autoridade"?: number | null,
  "probabilidade_fechamento"?: number | null
}`;

  const user = `CRITÉRIOS:\n${critBlock}${extra}\n\n--- TRANSCRIÇÃO ---\n${transcript}`;
  const raw = await generateAnalysisJson(sys, user);
  const parsed = safeParseJson<HeatmapAnalysis | null>(raw, null);
  if (!parsed || typeof parsed !== "object" || !parsed.analise) {
    return emptyHeatmap();
  }
  const base = emptyHeatmap();
  const merged: HeatmapAnalysis = {
    ...base,
    ...parsed,
          analise: {
      estrutura: parsed.analise.estrutura ?? base.analise.estrutura,
      spiced: parsed.analise.spiced ?? base.analise.spiced,
      solucao: parsed.analise.solucao ?? base.analise.solucao,
      objeções: parsed.analise.objeções ?? base.analise.objeções,
      rapport: parsed.analise.rapport ?? base.analise.rapport,
    },
  };
  return stripHeatmapLayersOutsideScope(merged, scope);
};

export const extractObjectionsFromConversation = async (
  messages: Message[],
): Promise<ObjectionExtractionResult> => {
  const transcript = formatConversationTranscript(messages);
  const sys = `Identifica objeções ou hesitações apresentadas pelo cliente na conversa.
Considere toda a transcrição fornecida.
Retorne somente itens com saidBy = "cliente" e não inclua mensagens do atendente como objeção.
Responde APENAS JSON: {"objeções": [ { "texto": string, "tipo": string, "saidBy": "cliente"|"atendente", "foiTratada": boolean, "respostaOuContexto"?: string } ]}`;
  const raw = await generateAnalysisJson(sys, `Conversa:\n${transcript}`);
  const parsed = safeParseJson<ObjectionExtractionResult>(raw, { objeções: [] });
  return {
    objeções: Array.isArray(parsed.objeções) ? parsed.objeções : [],
  };
};

export type CoachChatProvider = "kommo" | "whatsapp" | "other";

export const coachChatAboutConversation = async (
  question: string,
  options: {
    contextPayload: string;
    provider?: CoachChatProvider;
    criteriaContext?: string | null;
    coachThread?: Array<{ role: string; text: string }>;
  },
): Promise<string> => {
  let ctx = `CONTEXTO DO LEAD E ANÁLISES:\n${options.contextPayload}`;
  if (options.criteriaContext?.trim()) {
    ctx += `\n\nCONTEXTO DOS CRITÉRIOS DO UTILIZADOR:\n${options.criteriaContext}`;
  }
  if (options.coachThread?.length) {
    ctx += `\n\nHISTÓRICO DO CHAT COM O COACH:\n${options.coachThread.map((m) => `${m.role}: ${m.text}`).join("\n")}`;
  }

  const providerHint =
    options.provider === "kommo"
      ? "Esta conversa vem do Kommo CRM: prioriza notas do CRM e análises já executadas pelo Coach Pro. Não inventes mensagens que não estejam no contexto."
      : options.provider === "whatsapp"
        ? "Esta conversa vem do WhatsApp: usa a transcrição visível e as análises do Coach Pro. Não inventes mensagens que não estejam no contexto."
        : "Usa apenas os dados fornecidos no contexto; não inventes informações ausentes.";

  const sys =
    "És um coach de vendas experiente. Respondes em português do Brasil, de forma clara, amigável e acionável. " +
    providerHint +
    " " +
    "Evita markdown pesado: não uses #, ##, **, >, --- ou blocos de código. " +
    "Estrutura em tópicos curtos com emojis discretos (ex.: 🎯 ✅ ⚠️ 📌), com linguagem prática e direta. " +
    "Se houver plano de ação, traz no máximo 5 passos objetivos.";
  const user = `${ctx}\n\nPERGUNTA DO UTILIZADOR:\n${question}`;
  const reply = await generateText(sys, user);
  return reply.trim() || "Não foi possível gerar uma resposta. Tenta novamente.";
};

export const generateSalesScript = async (messages: Message[]): Promise<SalesScript> => {
  const transcript = formatConversationTranscript(messages);
  const sys = `Gera um script de vendas em português (Brasil) com base na conversa real.
Responde APENAS JSON com a estrutura:
{
  "titulo": string,
  "resumo_conversa": string,
  "gatilhos_identificados": string[],
  "script_recomendado": [ { "etapa": number, "titulo": string, "fala_sugerida": string, "objetivo": string } ],
  "dicas_aplicacao": string[],
  "objecoes_previstas": [ { "objecao": string, "resposta_sugerida": string } ]
}`;
  const raw = await generateJsonText(sys, `Conversa:\n${transcript}`);
  const fallback: SalesScript = {
    titulo: "Script",
    resumo_conversa: "",
    gatilhos_identificados: [],
    script_recomendado: [],
    dicas_aplicacao: [],
    objecoes_previstas: [],
  };
  return safeParseJson<SalesScript>(raw, fallback);
};

export const generateIdealScriptFromClosedSales = async (
  sessions: ChatSession[],
): Promise<SalesScript> => {
  const parts = sessions.map((s, i) => {
    const header = `\n### Conversa ${i + 1}: ${s.contactName}\n`;
    const body = formatConversationTranscript(s.messages || []);
    return header + body;
  });
  const blob = parts.join("\n---\n");
  const sys = `Com base em várias conversas de vendas bem-sucedidas (marcadas como venda), sintetiza um SCRIPT IDEAL reutilizável para o time.
Responde APENAS JSON com a mesma estrutura que generateSalesScript:
{
  "titulo": string,
  "resumo_conversa": string,
  "gatilhos_identificados": string[],
  "script_recomendado": [ { "etapa": number, "titulo": string, "fala_sugerida": string, "objetivo": string } ],
  "dicas_aplicacao": string[],
  "objecoes_previstas": [ { "objecao": string, "resposta_sugerida": string } ]
}`;
  const raw = await generateJsonText(sys, `CONVERSAS FECHADAS:\n${blob}`);
  const fallback: SalesScript = {
    titulo: "Script ideal",
    resumo_conversa: "Sem dados suficientes.",
    gatilhos_identificados: [],
    script_recomendado: [],
    dicas_aplicacao: [],
    objecoes_previstas: [],
  };
  return safeParseJson<SalesScript>(raw, fallback);
};

/** Gera o texto longo de avaliação (prompt compilado) a partir dos critérios editáveis. */
export const generateCustomPrompt = async (
  criteria: CriteriaConfig,
  criteriaFromAnswers?: string,
): Promise<{ prompt: string }> => {
  const extra =
    criteriaFromAnswers && criteriaFromAnswers.trim().length > 0
      ? `\n\nAlinhamentos do questionário do utilizador:\n${criteriaFromAnswers}`
      : "";
  const sys = `És um especialista em criar prompts para avaliação de conversas de vendas no WhatsApp.
Gera UM ÚNICO prompt detalhado em português (Brasil) que um modelo possa seguir para avaliar conversas segundo os pilares indicados.
Inclui instruções para feedback TA/PA/NA ou equivalente quando fizer sentido.
Responde APENAS com o texto do prompt, sem JSON, sem markdown de código.`;
  const user = `PILARES:
ESTRUTURA: ${criteria.estrutura}
FRAMEWORK: ${criteria.spiced}
SOLUÇÃO: ${criteria.solucao}
OBJEÇÕES: ${criteria.objeções}
RAPPORT: ${criteria.rapport}${extra}`;
  const text = await generateAnalysisText(sys, user);
  return { prompt: text.trim() || user };
};
