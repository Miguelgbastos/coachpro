/**
 * Tipos do onboarding de critérios (24 perguntas em 5 blocos).
 * Suporta modo rápido (~8 perguntas) ou completo (24).
 */

export type OnboardingMode = "quick" | "full";

export type BlocoId =
  | "contexto"
  | "qualificacao"
  | "diagnostico"
  | "postura"
  | "sucesso";

/** Respostas do bloco 1 - Contexto do Negócio */
export interface ContextoAnswers {
  ticketMedio?: string;
  ciclo?: string;
  b2bOuB2c?: string;
  icp?: string;
  consultivaOuTransacional?: string;
  maisDeUmDecisor?: boolean;
}

/** Respostas do bloco 2 - Critérios de Qualificação (MEDDIC) */
export interface QualificacaoAnswers {
  oportunidadeQualificada?: string;
  decisorEconomico?: boolean;
  levantarOrcamento?: boolean;
  prazoDefinido?: boolean;
  metricas?: string[];
}

/** Respostas do bloco 3 - Diagnóstico de Dor (SPICED/SPIN) */
export interface DiagnosticoAnswers {
  problemaExplicito?: boolean;
  impactoFinanceiro?: boolean;
  quantificarPrejuizo?: boolean;
  verbalizarNecessidade?: boolean;
}

/** Respostas do bloco 4 - Postura Comercial (Challenger) */
export interface PosturaAnswers {
  educarCliente?: boolean;
  confrontarCrencas?: boolean;
  consultivaOuAgressiva?: string;
  controleConversa?: boolean;
}

/** Respostas do bloco 5 - Definição de Sucesso */
export interface SucessoAnswers {
  conversaExcelente?: string;
  oQueReprova?: string;
  errosComuns?: string[];
  notaOuFeedback?: boolean;
  probabilidadeFechamento?: boolean;
}

/** Valores possíveis por campo de resposta (inclui chaves dinâmicas das perguntas exclusivas). */
export type AnswerFieldValue = string | boolean | string[] | undefined;

/** Todas as respostas do questionário por bloco (campos fixos + answerKeys do Supabase). */
export interface CriteriaOnboardingAnswers {
  contexto?: ContextoAnswers & Record<string, AnswerFieldValue>;
  qualificacao?: QualificacaoAnswers & Record<string, AnswerFieldValue>;
  diagnostico?: DiagnosticoAnswers & Record<string, AnswerFieldValue>;
  postura?: PosturaAnswers & Record<string, AnswerFieldValue>;
  sucesso?: SucessoAnswers & Record<string, AnswerFieldValue>;
  /** Frameworks escolhidos no picker (multi-seleção). Persistido em `customer_framework_selections`. */
  selectedFrameworkIds?: string[];
}

export type QuestionType =
  | "text"
  | "textLong"
  | "select"
  | "yesNo"
  | "slider"
  | "checklist";

export interface QuestionOption {
  value: string;
  label: string;
}

export interface QuestionDefinition {
  id: string;
  bloco: BlocoId;
  /** Chave no objeto de respostas do bloco (ex.: contexto.ticketMedio) */
  answerKey: string;
  label: string;
  type: QuestionType;
  options?: QuestionOption[];
  quick?: boolean;
  required?: boolean;
  placeholder?: string;
  /** Texto de ajuda (ex.: "Decisor econômico = quem aprova o gasto") */
  helpText?: string;
}
