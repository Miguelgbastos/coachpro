import type { ReactNode } from "react";
import { AnalysisEntry, ChatSession, Message, CriteriaConfig, HeatmapAnalysis, SalesScript } from "@/types";
import { UserPlan } from "@/src/services/plan-api";

export interface ChatWindowProps {
    /** Conteúdo do painel direito quando em Dashboard ou Ajustes (substitui Análise do Coach) */
    rightPanel?: ReactNode;
    session: ChatSession | null;
    userId?: string;
    onUpdateSessionPrompt: (sessionId: string, prompt: string) => void;
    onUpdateSessionCriteria: (sessionId: string, criteria: CriteriaConfig, generatedPrompt?: string) => void;
    onSaveAnalysis: (sessionId: string, analysis: AnalysisEntry, session?: ChatSession) => void;
    onSaveHeatmap?: (sessionId: string, heatmap: HeatmapAnalysis, session?: ChatSession) => void;
    onInjectMessage: (sessionId: string, message: Message) => void;
    onMarkAsSale?: (sessionId: string, markedAsSale: boolean) => void;
    onSaveSalesScript?: (sessionId: string, script: SalesScript) => void;
    instanceCriteria?: Map<string, CriteriaConfig>;
    plan?: UserPlan | null;
    canAnalyze?: boolean;
    onIncrementUsage?: () => Promise<void>;
    /** On-demand history sync: solicitar mais histórico ao dispositivo (Baileys fetchMessageHistory) */
    onFetchHistory?: (instanceId: string) => Promise<void>;
    /** Chamado quando a foto de perfil do contato falha ao carregar (refetch). */
    onProfilePictureError?: (sessionId: string) => void;
    /** Indica se as mensagens desta conversa estão carregando (primeira página ou "ver mais"). */
    messagesLoading?: boolean;
    /** Carrega mais 500 mensagens (mais antigas). beforeTimestamp = rawTimestamp da mensagem mais antiga visível. */
    onLoadMoreMessages?: (sessionId: string, beforeTimestamp: number) => Promise<void>;
  }