import { GoogleGenAI, Type } from "@google/genai";
import {
  Message,
  AnalysisResult,
  HeatmapAnalysis,
  CriteriaConfig,
  SalesScript,
  ChatSession,
  ObjectionExtractionResult,
  DashboardDataForInsights,
  DashboardInsightsResult,
} from "./types";

/** Modelos em ordem de preferência; se um retornar 404 / não disponível, tenta o próximo */
const GEMINI_MODEL_CANDIDATES = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-preview-09-2025",
  "gemini-2.0-flash-exp",
];

const envModel = import.meta.env.VITE_GEMINI_MODEL?.trim();

function isModelUnavailableError(err: unknown): boolean {
  const msg = typeof err === "object" && err && "message" in err ? String((err as { message?: unknown }).message) : String(err);
  const code =
    (typeof err === "object" && err && "code" in err ? (err as { code?: number }).code : null) ??
    (typeof err === "object" && err && "error" in err && typeof (err as { error?: { code?: number } }).error === "object"
      ? (err as { error: { code?: number } }).error?.code
      : null);
  const status =
    (typeof err === "object" && err && "status" in err ? (err as { status?: string }).status : null) ??
    (typeof err === "object" && err && "error" in err && typeof (err as { error?: { status?: string } }).error === "object"
      ? (err as { error: { status?: string } }).error?.status
      : null);
  return (
    code === 404 ||
    status === "NOT_FOUND" ||
    msg.includes("404") ||
    msg.includes("no longer available") ||
    msg.includes("NOT_FOUND")
  );
}

async function generateContentWithFallback(
  ai: InstanceType<typeof GoogleGenAI>,
  options: { contents: string; config: Record<string, unknown>; responseSchema?: unknown },
): Promise<{ text: string }> {
  const models = [
    ...(envModel ? [envModel] : []),
    ...GEMINI_MODEL_CANDIDATES,
  ].filter((m, i, arr) => arr.indexOf(m) === i);

  let lastError: unknown;
  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: options.contents,
        config: options.config,
      });
      return response;
    } catch (err) {
      lastError = err;
      if (isModelUnavailableError(err)) continue;
      throw err;
    }
  }
  throw lastError ?? new Error("Nenhum modelo Gemini disponível.");
}

export const analyzeConversation = async (
  messages: Message[],
  prompt: string,
): Promise<AnalysisResult> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationContext = messages
    .map((m) => `${m.sender === "agent" ? "Atendente" : "Cliente"}: ${m.text}`)
    .join("\n");

  const response = await generateContentWithFallback(ai, {
    contents: `Analise a seguinte conversa de atendimento via WhatsApp e atue como um Coach Técnico de Atendimento. 
    Prompt do Usuário: ${prompt}
    
    Conversa:
    ${conversationContext}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          score: {
            type: Type.NUMBER,
            description: "Nota de 0 a 100 para o atendimento",
          },
          strengths: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Pontos positivos",
          },
          improvements: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Pontos a melhorar",
          },
          coachingTips: {
            type: Type.STRING,
            description: "Dicas práticas do coach",
          },
        },
        required: ["score", "strengths", "improvements", "coachingTips"],
      },
    },
  });

  return JSON.parse(response.text);
};

export const analyzeConversationWithHeatmap = async (
  messages: Message[],
  criteriaConfig: CriteriaConfig,
  criteriaTextOverride?: string | null,
): Promise<HeatmapAnalysis> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationContext = messages
    .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
    .join("\n");

  const criteriaBlock =
    criteriaTextOverride && criteriaTextOverride.trim()
      ? criteriaTextOverride.trim()
      : `* **ESTRUTURA:** ${criteriaConfig.estrutura}
* **SPIN (diagnóstico):** ${criteriaConfig.spiced}
* **SOLUÇÃO:** ${criteriaConfig.solucao}
* **OBJEÇÕES:** ${criteriaConfig.objeções}
* **RAPPORT:** ${criteriaConfig.rapport}`;

  // Montar o Prompt Mestre substituindo as variáveis
  const masterPrompt = `Aja como um Auditor de Qualidade de Vendas especialista em conversas de WhatsApp.
**OBJETIVO:** Analisar a transcrição de chat anexa e atribuir notas de 0 a 10 para 5 pilares específicos, baseando-se estritamente nos critérios da empresa descritos abaixo.

### 1. CRITÉRIOS DE AVALIAÇÃO (GABARITO):

${criteriaBlock}

### 2. INSTRUÇÕES DE ANÁLISE:

1. Leia toda a conversa identificando quem é o **Vendedor** e quem é o **Cliente**.
2. Para cada pilar, verifique se o vendedor cumpriu os requisitos do gabarito.
3. Seja rigoroso: se o critério pede para "identificar o prazo de compra" e o vendedor não perguntou, a nota em SPIN (pilar spiced no JSON) deve ser baixa.
4. No WhatsApp, valorize a clareza e a capacidade de manter o cliente engajado (evitar que o cliente pare de responder).
5. As notas devem ser de 0.0 a 10.0, com uma casa decimal.
6. A nota_final é a média aritmética das 5 notas dos pilares.
7. O performance_status deve ser:
   - "Destaque" se nota_final >= 8.0
   - "Alerta" se nota_final < 6.0
   - "Em desenvolvimento" caso contrário
8. **Métricas adicionais (quando os critérios do cliente pedirem):** Avalie também e inclua no JSON, se aplicável:
   - **nota_diagnostico** (0-100): qualidade do diagnóstico de dor (SPICED/SPIN).
   - **nota_qualificacao** (0-100): qualificação da oportunidade (MEDDIC).
   - **nota_autoridade** (0-100): postura de autoridade/Challenger.
   - **probabilidade_fechamento** (0-100): probabilidade de fechamento da venda com base na conversa.
   Se os critérios não pedirem nota numérica ou probabilidade, omita ou use null.

### 3. FORMATO DE SAÍDA (OBRIGATÓRIO):

Responda **apenas** com um objeto JSON no formato abaixo para integração no sistema:

**CONVERSA PARA ANALISAR:**
${conversationContext}`;

  const response = await generateContentWithFallback(ai, {
    contents: masterPrompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          analise: {
            type: Type.OBJECT,
            properties: {
              estrutura: {
                type: Type.OBJECT,
                properties: {
                  nota: {
                    type: Type.NUMBER,
                    description: "Nota de 0.0 a 10.0",
                  },
                  justificativa: {
                    type: Type.STRING,
                    description: "Justificativa da nota",
                  },
                },
                required: ["nota", "justificativa"],
              },
              spiced: {
                type: Type.OBJECT,
                properties: {
                  nota: {
                    type: Type.NUMBER,
                    description: "Nota de 0.0 a 10.0",
                  },
                  justificativa: {
                    type: Type.STRING,
                    description: "Justificativa da nota",
                  },
                },
                required: ["nota", "justificativa"],
              },
              solucao: {
                type: Type.OBJECT,
                properties: {
                  nota: {
                    type: Type.NUMBER,
                    description: "Nota de 0.0 a 10.0",
                  },
                  justificativa: {
                    type: Type.STRING,
                    description: "Justificativa da nota",
                  },
                },
                required: ["nota", "justificativa"],
              },
              objeções: {
                type: Type.OBJECT,
                properties: {
                  nota: {
                    type: Type.NUMBER,
                    description: "Nota de 0.0 a 10.0",
                  },
                  justificativa: {
                    type: Type.STRING,
                    description: "Justificativa da nota",
                  },
                },
                required: ["nota", "justificativa"],
              },
              rapport: {
                type: Type.OBJECT,
                properties: {
                  nota: {
                    type: Type.NUMBER,
                    description: "Nota de 0.0 a 10.0",
                  },
                  justificativa: {
                    type: Type.STRING,
                    description: "Justificativa da nota",
                  },
                },
                required: ["nota", "justificativa"],
              },
            },
            required: ["estrutura", "spiced", "solucao", "objeções", "rapport"],
          },
          nota_final: {
            type: Type.NUMBER,
            description: "Média aritmética das 5 notas",
          },
          performance_status: {
            type: Type.STRING,
            enum: ["Em desenvolvimento", "Destaque", "Alerta"],
            description: "Status de performance baseado na nota final",
          },
          nota_diagnostico: {
            type: Type.NUMBER,
            description: "Nota 0-100 diagnóstico de dor (SPICED/SPIN), opcional",
          },
          nota_qualificacao: {
            type: Type.NUMBER,
            description: "Nota 0-100 qualificação MEDDIC, opcional",
          },
          nota_autoridade: {
            type: Type.NUMBER,
            description: "Nota 0-100 postura Challenger, opcional",
          },
          probabilidade_fechamento: {
            type: Type.NUMBER,
            description: "Probabilidade de fechamento 0-100, opcional",
          },
        },
        required: ["analise", "nota_final", "performance_status"],
      },
    },
  });

  const result = JSON.parse(response.text);
  return result;
};

/** Categorias sugeridas para agregação no Radar de Objeções */
const TIPOS_OBJECAO_SUGERIDOS = [
  "Falta de Orçamento / Preço",
  "Já usamos o Concorrente",
  "Timing / Adiou projeto",
  "Falta de autoridade / Precisa falar com chefe",
  "Não precisa agora",
  "Desconfiança / Não conhece a empresa",
  "Outra",
];

/**
 * Extrai objeções identificadas na conversa para o Radar de Objeções.
 * Usado junto com o heatmap; o resultado pode ser anexado a HeatmapAnalysis.objeções_identificadas.
 */
export const extractObjectionsFromConversation = async (
  messages: Message[],
): Promise<ObjectionExtractionResult> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationContext = messages
    .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
    .join("\n");

  const masterPrompt = `Você é um especialista em vendas e análise de objeções em conversas comerciais.
**OBJETIVO:** Analisar a conversa abaixo e listar todas as **objeções** que o CLIENTE manifestou (dúvidas, resistências, reclamações de preço, timing, concorrência, etc.). Para cada objeção, classifique em UMA das categorias exatas listadas e indique se o vendedor tratou a objeção na conversa.

### CATEGORIAS OBRIGATÓRIAS (use exatamente uma delas no campo "tipo"):
${TIPOS_OBJECAO_SUGERIDOS.map((t) => `- "${t}"`).join("\n")}

### CONVERSA:
${conversationContext}

### INSTRUÇÕES:
1. Liste apenas objeções explícitas ou claramente implícitas do CLIENTE (saidBy deve ser "cliente").
2. Para cada objeção: texto (resumo curto), tipo (uma das categorias acima), foiTratada (true se o vendedor respondeu/abordou na conversa), respostaOuContexto (breve descrição de como foi tratada, se foi).
3. Se não houver nenhuma objeção na conversa, retorne objeções: [].
4. Seja conservador: só inclua objeções realmente presentes na conversa.`;

  const response = await generateContentWithFallback(ai, {
    contents: masterPrompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          objeções: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                texto: { type: Type.STRING, description: "Resumo da objeção" },
                tipo: {
                  type: Type.STRING,
                  description: "Uma das categorias exatas listadas",
                },
                saidBy: {
                  type: Type.STRING,
                  enum: ["cliente", "atendente"],
                  description: "Quem manifestou a objeção",
                },
                foiTratada: {
                  type: Type.BOOLEAN,
                  description: "Se o vendedor tratou a objeção na conversa",
                },
                respostaOuContexto: {
                  type: Type.STRING,
                  description: "Como foi tratada ou contexto",
                },
              },
              required: ["texto", "tipo", "saidBy", "foiTratada"],
            },
            description: "Lista de objeções identificadas",
          },
        },
        required: ["objeções"],
      },
    },
  });

  const result = JSON.parse(response.text);
  return { objeções: result.objeções || [] };
};

/**
 * Gera insights de Head de Sales Enablement a partir dos dados consolidados do dashboard.
 * Usa VITE_GEMINI_API_KEY; em produção não exponha a chave no front (preferir backend).
 */
export const generateDashboardInsights = async (
  dashboardData: DashboardDataForInsights,
): Promise<DashboardInsightsResult> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const prompt = `Você é um Head de Sales Enablement sênior. Analise o seguinte dashboard de performance de vendas de uma equipe/instância:
- Média Geral: ${dashboardData.mediaGeral}/10
- Pilares da Conversa (0 a 10): ${JSON.stringify(dashboardData.pilares)}
- Aderência a Metodologias (0 a 100%): ${JSON.stringify(dashboardData.metodologias)}

Identifique os pontos fortes e o principal gargalo.
Crie um plano de ação focado na melhoria contínua.
Retorne EXATAMENTE um objeto JSON válido com esta estrutura:
{
  "diagnostico": "1 parágrafo curto apontando o principal gargalo de forma profissional",
  "acoes": ["ação prática 1 para focar nesta semana", "ação prática 2", "ação prática 3"],
  "recomendacoes": {
    "livro": { "titulo": "Nome exato do livro em português ou inglês", "autor": "Nome do autor" },
    "podcast": { "programa": "Nome do podcast", "episodio": "Tema ou nome do episódio" },
    "video": { "titulo": "Título de um vídeo real no YouTube", "canal": "Nome do canal", "videoId": "ID exato de 11 caracteres do vídeo (ex: dQw4w9WgXcQ)" }
  }
}`;

  const response = await generateContentWithFallback(ai, {
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          diagnostico: { type: Type.STRING, description: "Parágrafo com principal gargalo" },
          acoes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "3 ações práticas",
          },
          recomendacoes: {
            type: Type.OBJECT,
            properties: {
              livro: {
                type: Type.OBJECT,
                properties: {
                  titulo: { type: Type.STRING },
                  autor: { type: Type.STRING },
                },
                required: ["titulo", "autor"],
              },
              podcast: {
                type: Type.OBJECT,
                properties: {
                  programa: { type: Type.STRING },
                  episodio: { type: Type.STRING },
                },
                required: ["programa", "episodio"],
              },
              video: {
                type: Type.OBJECT,
                properties: {
                  titulo: { type: Type.STRING },
                  canal: { type: Type.STRING },
                  videoId: { type: Type.STRING },
                },
                required: ["titulo", "canal", "videoId"],
              },
            },
          },
        },
        required: ["diagnostico", "acoes", "recomendacoes"],
      },
    },
  });

  const parsed = JSON.parse(response.text) as DashboardInsightsResult;
  return {
    diagnostico: parsed.diagnostico ?? "",
    acoes: Array.isArray(parsed.acoes) ? parsed.acoes : [],
    recomendacoes: parsed.recomendacoes ?? {},
  };
};

/**
 * Gera um script de venda ideal a partir de N conversas marcadas como vendas fechadas.
 * Identifica padrões comuns e retorna um SalesScript consolidado.
 */
export const generateIdealScriptFromClosedSales = async (
  conversations: ChatSession[],
): Promise<SalesScript> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationsText = conversations
    .map((conv, i) => {
      const msgs = conv.messages
        .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
        .join("\n");
      return `--- Conversa ${i + 1} (${conv.contactName || "Contato"}) ---\n${msgs}`;
    })
    .join("\n\n");

  const masterPrompt = `Você é um especialista em vendas e análise de conversas comerciais.
**OBJETIVO:** Analisar as conversas de venda FECHADAS abaixo (múltiplas conversas que resultaram em venda) e criar UM script de vendas ideal consolidado, identificando os padrões que se repetem e as melhores práticas.

### CONVERSAS QUE FECHARAM VENDA:
${conversationsText}

### INSTRUÇÕES:

1. Identifique os **padrões comuns** que levaram ao fechamento em todas as conversas.
2. Crie um **script único e consolidado** (não um por conversa) que represente o melhor do que funcionou.
3. Liste **gatilhos** que aparecem em várias conversas.
4. Inclua **objeções previstas** e respostas que funcionaram.
5. O script deve ser replicável para novas conversas.

### FORMATO DE SAÍDA:
Responda **apenas** com um objeto JSON no mesmo formato do script de vendas (titulo, resumo_conversa, gatilhos_identificados, script_recomendado, dicas_aplicacao, objecoes_previstas).`;

  const response = await generateContentWithFallback(ai, {
    contents: masterPrompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titulo: { type: Type.STRING, description: "Título do script ideal consolidado" },
          resumo_conversa: { type: Type.STRING, description: "Resumo dos padrões das conversas analisadas" },
          gatilhos_identificados: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Gatilhos que se repetem nas vendas fechadas",
          },
          script_recomendado: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                etapa: { type: Type.NUMBER },
                titulo: { type: Type.STRING },
                fala_sugerida: { type: Type.STRING },
                objetivo: { type: Type.STRING },
              },
              required: ["etapa", "titulo", "fala_sugerida", "objetivo"],
            },
            description: "Passos do script ideal",
          },
          dicas_aplicacao: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Dicas de aplicação",
          },
          objecoes_previstas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                objecao: { type: Type.STRING },
                resposta_sugerida: { type: Type.STRING },
              },
              required: ["objecao", "resposta_sugerida"],
            },
            description: "Objeções e respostas que funcionaram",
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
      },
    },
  });

  return JSON.parse(response.text);
};

export interface GeneratedPromptResult {
  prompt: string;
  explicacao: string;
}

export const generateCustomPrompt = async (
  criteria: CriteriaConfig,
  criteriaFromAnswers?: string,
): Promise<GeneratedPromptResult> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const criteriaBlock =
    criteriaFromAnswers && criteriaFromAnswers.trim()
      ? criteriaFromAnswers.trim()
      : `* **ESTRUTURA:** ${criteria.estrutura}
* **SPIN (diagnóstico):** ${criteria.spiced}
* **SOLUÇÃO:** ${criteria.solucao}
* **OBJEÇÕES:** ${criteria.objeções}
* **RAPPORT:** ${criteria.rapport}`;

  const masterPrompt = `Você é um especialista em criar prompts de avaliação de atendimento ao cliente.

**OBJETIVO:** Com base nos critérios de avaliação fornecidos abaixo, crie um prompt otimizado e personalizado que será usado para analisar conversas de WhatsApp entre vendedores e clientes.

### CRITÉRIOS DO CLIENTE:

${criteriaBlock}

### INSTRUÇÕES:

1. Analise cada critério fornecido e entenda o que o cliente valoriza em cada pilar.
2. Crie um prompt completo e detalhado que será usado para avaliar conversas.
3. O prompt deve ser específico para conversas de WhatsApp (mensagens curtas, informais).
4. Inclua instruções claras sobre como pontuar cada aspecto.
5. O prompt deve ser direto e objetivo, pronto para uso imediato.

### FORMATO DE SAÍDA:
Responda **apenas** com um objeto JSON no formato especificado.`;

  const response = await generateContentWithFallback(ai, {
    contents: masterPrompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          prompt: {
            type: Type.STRING,
            description:
              "O prompt completo e otimizado para avaliar conversas, pronto para uso",
          },
          explicacao: {
            type: Type.STRING,
            description:
              "Breve explicação de como o prompt foi estruturado baseado nos critérios",
          },
        },
        required: ["prompt", "explicacao"],
      },
    },
  });

  const result = JSON.parse(response.text);
  return result;
};

export const generateSalesScript = async (
  messages: Message[],
): Promise<SalesScript> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationContext = messages
    .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
    .join("\n");

  const masterPrompt = `Você é um especialista em vendas e criação de scripts comerciais.
**OBJETIVO:** Analisar a conversa de venda bem-sucedida abaixo e criar um script de vendas replicável baseado nas técnicas e abordagens que funcionaram.

### INSTRUÇÕES:

1. **Analise a conversa** identificando os momentos-chave que levaram à venda.
2. **Identifique os gatilhos** mentais e emocionais utilizados pelo vendedor.
3. **Crie um script passo-a-passo** que possa ser replicado em outras conversas similares.
4. **Liste objeções** que podem surgir e como respondê-las.
5. **Forneça dicas práticas** de aplicação do script.

### CONVERSA QUE RESULTOU EM VENDA:
${conversationContext}

### FORMATO DE SAÍDA:
Responda **apenas** com um objeto JSON estruturado para integração no sistema.`;

  const response = await generateContentWithFallback(ai, {
    contents: masterPrompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titulo: {
            type: Type.STRING,
            description: "Título do script de vendas",
          },
          resumo_conversa: {
            type: Type.STRING,
            description: "Resumo da conversa que gerou a venda",
          },
          gatilhos_identificados: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              "Gatilhos mentais/emocionais identificados na conversa",
          },
          script_recomendado: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                etapa: { type: Type.NUMBER, description: "Número da etapa" },
                titulo: { type: Type.STRING, description: "Título da etapa" },
                fala_sugerida: {
                  type: Type.STRING,
                  description: "Texto sugerido para usar",
                },
                objetivo: {
                  type: Type.STRING,
                  description: "Objetivo desta etapa",
                },
              },
              required: ["etapa", "titulo", "fala_sugerida", "objetivo"],
            },
            description: "Passos do script de vendas",
          },
          dicas_aplicacao: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Dicas práticas de aplicação",
          },
          objecoes_previstas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                objecao: { type: Type.STRING, description: "Objeção comum" },
                resposta_sugerida: {
                  type: Type.STRING,
                  description: "Resposta recomendada",
                },
              },
              required: ["objecao", "resposta_sugerida"],
            },
            description: "Objeções previstas e respostas sugeridas",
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
      },
    },
  });

  const result = JSON.parse(response.text);
  return result;
};

/**
 * Chat assistido: responde uma pergunta sobre a conversa (ex.: follow-up, abordagem).
 * Texto livre em português; opcionalmente usa critérios salvos como contexto extra.
 */
export const coachChatAboutConversation = async (
  messages: Message[],
  userQuestion: string,
  options?: {
    criteriaContext?: string | null;
    /** Mensagens anteriores neste painel (usuário + coach) para follow-ups */
    coachThread?: { role: "user" | "assistant"; text: string }[];
  },
): Promise<string> => {
  const apiKey =
    import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error(
      "Chave da API Gemini não configurada. Adicione VITE_GEMINI_API_KEY no arquivo .env",
    );
  }
  if (!userQuestion.trim()) {
    throw new Error("Digite uma pergunta.");
  }
  const ai = new GoogleGenAI({ apiKey });

  const conversationContext = messages
    .map((m) => `${m.sender === "agent" ? "Vendedor" : "Cliente"}: ${m.text}`)
    .join("\n");

  const criteriaBlock =
    options?.criteriaContext && options.criteriaContext.trim()
      ? `\n### Critérios / contexto do negócio (use para alinhar o conselho):\n${options.criteriaContext.trim()}\n`
      : "";

  const threadBlock =
    options?.coachThread && options.coachThread.length > 0
      ? `\n### Perguntas e respostas anteriores neste painel (continue o raciocínio se fizer sentido):\n${options.coachThread
          .map(
            (t) =>
              `${t.role === "user" ? "Usuário" : "Coach"}: ${t.text}`,
          )
          .join("\n")}\n`
      : "";

  const contents = `Você é um coach de vendas e atendimento no WhatsApp. O usuário está analisando uma conversa real entre vendedor e cliente/lead.

Sua tarefa: responder à pergunta do usuário de forma **prática, direta e acionável** em português do Brasil. Se fizer sentido, sugira mensagens de exemplo para follow-up ou próximo passo. Não invente fatos que não apareçam na conversa; quando faltar informação, diga o que o vendedor poderia perguntar para destravar.

${criteriaBlock}
### Transcrição da conversa (WhatsApp):
${conversationContext}
${threadBlock}
### Nova pergunta do usuário:
${userQuestion.trim()}

### Resposta (texto corrido; pode usar markdown leve: ## títulos, listas, negrito):`;

  const response = await generateContentWithFallback(ai, {
    contents,
    config: {
      responseMimeType: "text/plain",
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Resposta vazia do modelo. Tente novamente.");
  }
  return text;
};
