import type { QuestionDefinition } from "./types";

export const CRITERIA_QUESTIONS: QuestionDefinition[] = [
  // ----- Bloco 1: Contexto do Negócio -----
  {
    id: "q1",
    bloco: "contexto",
    answerKey: "ticketMedio",
    label: "Qual é o seu ticket médio?",
    type: "text",
    placeholder: "Ex.: R$ 5.000",
    quick: true,
    required: false,
  },
  {
    id: "q2",
    bloco: "contexto",
    answerKey: "ciclo",
    label: "Seu ciclo de venda é curto, médio ou longo?",
    type: "select",
    options: [
      { value: "curto", label: "Curto (dias)" },
      { value: "medio", label: "Médio (semanas)" },
      { value: "longo", label: "Longo (meses)" },
    ],
    required: false,
  },
  {
    id: "q3",
    bloco: "contexto",
    answerKey: "b2bOuB2c",
    label: "Você vende para B2B ou B2C?",
    type: "select",
    options: [
      { value: "b2b", label: "B2B" },
      { value: "b2c", label: "B2C" },
      { value: "ambos", label: "Ambos" },
    ],
    quick: true,
    required: false,
  },
  {
    id: "q4",
    bloco: "contexto",
    answerKey: "icp",
    label: "Quem é seu cliente ideal (ICP)?",
    type: "textLong",
    placeholder: "Descreva em uma frase ou mais",
    required: false,
    helpText: "ICP = Ideal Customer Profile: perfil do cliente que mais se beneficia do seu produto.",
  },
  {
    id: "q5",
    bloco: "contexto",
    answerKey: "consultivaOuTransacional",
    label: "A venda é consultiva ou transacional?",
    type: "select",
    options: [
      { value: "consultiva", label: "Consultiva" },
      { value: "transacional", label: "Transacional" },
      { value: "hibrida", label: "Híbrida" },
    ],
    required: false,
  },
  {
    id: "q6",
    bloco: "contexto",
    answerKey: "maisDeUmDecisor",
    label: "Normalmente há mais de um decisor?",
    type: "yesNo",
    required: false,
  },
  // ----- Bloco 2: Critérios de Qualificação (MEDDIC) -----
  {
    id: "q7",
    bloco: "qualificacao",
    answerKey: "oportunidadeQualificada",
    label: "O que define uma oportunidade qualificada para você?",
    type: "textLong",
    placeholder: "Ex.: Budget aprovado, decisor identificado, prazo definido",
    quick: true,
    required: false,
  },
  {
    id: "q8",
    bloco: "qualificacao",
    answerKey: "decisorEconomico",
    label: "Você exige identificação de decisor econômico?",
    type: "yesNo",
    required: false,
    helpText: "Decisor econômico = quem aprova o gasto ou a compra.",
  },
  {
    id: "q9",
    bloco: "qualificacao",
    answerKey: "levantarOrcamento",
    label: "O vendedor precisa levantar orçamento?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q10",
    bloco: "qualificacao",
    answerKey: "prazoDefinido",
    label: "Existe obrigatoriedade de prazo definido?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q11",
    bloco: "qualificacao",
    answerKey: "metricas",
    label: "Quais métricas o vendedor deve levantar?",
    type: "checklist",
    options: [
      { value: "receita", label: "Receita/valor do deal" },
      { value: "prazo", label: "Prazo de decisão" },
      { value: "autoridade", label: "Autoridade do decisor" },
      { value: "necessidade", label: "Necessidade urgente" },
      { value: "orcamento", label: "Orçamento disponível" },
      { value: "outro", label: "Outro" },
    ],
    required: false,
  },
  // ----- Bloco 3: Diagnóstico de Dor (SPICED/SPIN) -----
  {
    id: "q12",
    bloco: "diagnostico",
    answerKey: "problemaExplicito",
    label: "É obrigatório identificar problema explícito?",
    type: "yesNo",
    quick: true,
    required: false,
  },
  {
    id: "q13",
    bloco: "diagnostico",
    answerKey: "impactoFinanceiro",
    label: "É obrigatório explorar impacto financeiro?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q14",
    bloco: "diagnostico",
    answerKey: "quantificarPrejuizo",
    label: "O vendedor precisa quantificar prejuízo?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q15",
    bloco: "diagnostico",
    answerKey: "verbalizarNecessidade",
    label: "O cliente precisa verbalizar necessidade?",
    type: "yesNo",
    required: false,
  },
  // ----- Bloco 4: Postura Comercial (Challenger) -----
  {
    id: "q16",
    bloco: "postura",
    answerKey: "educarCliente",
    label: "Seu vendedor deve educar o cliente?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q17",
    bloco: "postura",
    answerKey: "confrontarCrencas",
    label: "Ele pode confrontar crenças do cliente?",
    type: "yesNo",
    required: false,
  },
  {
    id: "q18",
    bloco: "postura",
    answerKey: "consultivaOuAgressiva",
    label: "A abordagem é mais consultiva ou mais agressiva?",
    type: "select",
    options: [
      { value: "consultiva", label: "Consultiva" },
      { value: "equilibrada", label: "Equilibrada" },
      { value: "agressiva", label: "Agressiva" },
    ],
    quick: true,
    required: false,
  },
  {
    id: "q19",
    bloco: "postura",
    answerKey: "controleConversa",
    label: "Você valoriza controle da conversa?",
    type: "yesNo",
    required: false,
  },
  // ----- Bloco 5: Definição de Sucesso -----
  {
    id: "q20",
    bloco: "sucesso",
    answerKey: "conversaExcelente",
    label: "O que define uma conversa excelente?",
    type: "textLong",
    placeholder: "Ex.: Cliente engajado, próximos passos claros, objeções tratadas",
    quick: true,
    required: false,
  },
  {
    id: "q21",
    bloco: "sucesso",
    answerKey: "oQueReprova",
    label: "O que reprova uma conversa?",
    type: "textLong",
    placeholder: "Ex.: Falta de qualificação, sem identificação de dor",
    quick: true,
    required: false,
  },
  {
    id: "q22",
    bloco: "sucesso",
    answerKey: "errosComuns",
    label: "Quais são os erros mais comuns do seu time?",
    type: "checklist",
    options: [
      { value: "falta_qualificacao", label: "Falta de qualificação" },
      { value: "nao_ouvir", label: "Não ouvir o cliente" },
      { value: "falar_demais", label: "Falar demais" },
      { value: "nao_tratar_objecoes", label: "Não tratar objeções" },
      { value: "fechamento_fraco", label: "Fechamento fraco" },
      { value: "outro", label: "Outro" },
    ],
    required: false,
  },
  {
    id: "q23",
    bloco: "sucesso",
    answerKey: "notaOuFeedback",
    label: "Você quer que a IA dê nota ou só feedback qualitativo?",
    type: "yesNo",
    quick: true,
    required: false,
    helpText: "Sim = nota numérica (0-10). Não = apenas texto de feedback, sem nota.",
  },
  {
    id: "q24",
    bloco: "sucesso",
    answerKey: "probabilidadeFechamento",
    label: "Deseja scoring de probabilidade de fechamento?",
    type: "yesNo",
    quick: true,
    required: false,
  },
];

const BLOCOS_ORDER: Array<"contexto" | "qualificacao" | "diagnostico" | "postura" | "sucesso"> = [
  "contexto",
  "qualificacao",
  "diagnostico",
  "postura",
  "sucesso",
];

export function getQuestionsByBloco(bloco: (typeof BLOCOS_ORDER)[number]): QuestionDefinition[] {
  return CRITERIA_QUESTIONS.filter((q) => q.bloco === bloco);
}

export function getQuestionsForWizard(mode: "quick" | "full"): Map<(typeof BLOCOS_ORDER)[number], QuestionDefinition[]> {
  const map = new Map<(typeof BLOCOS_ORDER)[number], QuestionDefinition[]>();
  for (const bloco of BLOCOS_ORDER) {
    const all = getQuestionsByBloco(bloco);
    const filtered = mode === "quick" ? all.filter((q) => q.quick) : all;
    if (filtered.length > 0) map.set(bloco, filtered);
  }
  return map;
}

export function getQuestionById(id: string): QuestionDefinition | undefined {
  return CRITERIA_QUESTIONS.find((q) => q.id === id);
}

/** Lista plana de perguntas (legado) quando não há framework no Supabase. */
export function getFlatQuestionsForLegacyWizard(mode: "quick" | "full"): QuestionDefinition[] {
  const map = getQuestionsForWizard(mode);
  const out: QuestionDefinition[] = [];
  for (const bloco of BLOCOS_ORDER) {
    const qs = map.get(bloco);
    if (qs) out.push(...qs);
  }
  return out;
}
