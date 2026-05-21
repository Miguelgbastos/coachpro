
export interface Message {
  id: string;
  sender: 'client' | 'agent';
  text: string;
  timestamp: string;
  contactName: string;
  rawTimestamp?: number; // Timestamp original em milissegundos para ordenação
  /** Tipo de mídia quando a mensagem é áudio, imagem, etc. (permite exibir player de áudio) */
  mediaType?: 'audio' | 'image' | 'video' | 'document' | 'sticker';
}

export interface AnalysisEntry {
  id: string;
  timestamp: string;
  promptUsed: string;
  result: AnalysisResult;
}

export interface HeatmapHistoryEntry {
  id: string;
  timestamp: string;
  analysis: HeatmapAnalysis;
}

export interface ChatSession {
  id: string;
  contactName: string;
  lastMessage: string;
  timestamp: string;
  lastMessageTimestamp?: number; // Timestamp em ms para ordenação
  messages: Message[];
  /** Indica se há mais mensagens no servidor (paginação sob demanda) */
  messagesHasMore?: boolean;
  customPrompt?: string;
  analysisHistory: AnalysisEntry[];
  criteriaConfig?: CriteriaConfig;
  heatmapHistory?: HeatmapHistoryEntry[];
  markedAsSale?: boolean;
  /** Data/hora em que a venda foi marcada (texto pt-BR, espelha sale_completed_at no Supabase) */
  saleCompletedAt?: string | null;
  salesScriptHistory?: SalesScriptHistoryEntry[];
  profilePicture?: string | null; // URL da foto de perfil do contato
  contactJid?: string; // JID do contato para buscar foto
}

export interface AnalysisResult {
  score: number;
  strengths: string[];
  improvements: string[];
  coachingTips: string;
}

// Nova estrutura de análise com Heatmap Score
export interface PilarScore {
  nota: number;
  justificativa: string;
}

export interface HeatmapAnalysis {
  analise: {
    estrutura: PilarScore;
    spiced: PilarScore;
    solucao: PilarScore;
    objeções: PilarScore;
    rapport: PilarScore;
  };
  nota_final: number;
  performance_status: 'Em desenvolvimento' | 'Destaque' | 'Alerta';
  /** Nota de diagnóstico (SPICED) 0-100 */
  nota_diagnostico?: number;
  /** Nota de qualificação (MEDDIC) 0-100 */
  nota_qualificacao?: number;
  /** Nota de autoridade/postura (Challenger) 0-100 */
  nota_autoridade?: number;
  /** Probabilidade de fechamento 0-100 */
  probabilidade_fechamento?: number;
  /** Objeções extraídas da conversa (para Radar de Objeções) */
  objeções_identificadas?: ObjecaoIdentificada[];
}

/** Uma objeção identificada na conversa pelo analisador de IA */
export interface ObjecaoIdentificada {
  texto: string;
  tipo: string;
  saidBy: 'cliente' | 'atendente';
  foiTratada: boolean;
  respostaOuContexto?: string;
}

/** Resultado da extração de objeções de uma conversa */
export interface ObjectionExtractionResult {
  objeções: ObjecaoIdentificada[];
}

/** Dados do dashboard enviados para a IA gerar insights */
export interface DashboardDataForInsights {
  mediaGeral: number;
  pilares: Record<string, number>;
  metodologias: Record<string, number>;
}

/** Resposta da IA para Insights do Coach no dashboard */
export interface DashboardInsightsResult {
  diagnostico: string;
  acoes: string[];
  recomendacoes: {
    livro?: { titulo: string; autor: string };
    podcast?: { programa: string; episodio: string };
    video?: { titulo: string; canal: string; videoId: string };
  };
}

export interface CriteriaConfig {
  estrutura: string;
  spiced: string;
  solucao: string;
  objeções: string;
  rapport: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
}

// Script de Vendas gerado por IA
export interface SalesScript {
  titulo: string;
  resumo_conversa: string;
  gatilhos_identificados: string[];
  script_recomendado: ScriptStep[];
  dicas_aplicacao: string[];
  objecoes_previstas: ObjecaoResposta[];
}

export interface ScriptStep {
  etapa: number;
  titulo: string;
  fala_sugerida: string;
  objetivo: string;
}

export interface ObjecaoResposta {
  objecao: string;
  resposta_sugerida: string;
}

export interface SalesScriptHistoryEntry {
  id: string;
  timestamp: string;
  script: SalesScript;
}
