import type { ReactNode } from "react";
import { AnalysisEntry, ChatSession, Message, CriteriaConfig, HeatmapAnalysis, SalesScript } from "@/types";
import { UserPlan } from "@/src/services/plan-api";
import type { ConnectionInstance } from "@/components/sidebar/types";

export interface ChatWindowProps {
    /** Conteúdo do painel direito quando em Dashboard ou Ajustes (substitui Análise do Coach) */
    rightPanel?: ReactNode;
    session: ChatSession | null;
    /** Conexões WhatsApp/Kommo do workspace — usado para isolar UI por instância. */
    connections?: ConnectionInstance[];
    userId?: string;
    userEmail?: string;
    onUpdateSessionPrompt: (sessionId: string, prompt: string) => void;
    onUpdateSessionCriteria: (sessionId: string, criteria: CriteriaConfig, generatedPrompt?: string) => void;
    onSaveAnalysis: (sessionId: string, analysis: AnalysisEntry, session?: ChatSession, options?: { skipKommoNote?: boolean }) => void;
    onSaveHeatmap?: (sessionId: string, heatmap: HeatmapAnalysis, session?: ChatSession, options?: { skipKommoNote?: boolean }) => void;
    onInjectMessage: (sessionId: string, message: Message) => void;
    onMarkAsSale?: (sessionId: string, markedAsSale: boolean) => void;
    onSaveSalesScript?: (sessionId: string, script: SalesScript) => void;
    instanceCriteria?: Map<string, CriteriaConfig>;
    plan?: UserPlan | null;
    canAnalyze?: boolean;
    onIncrementUsage?: (params?: {
      source?: "app_classic" | "app_heatmap" | "app_full_analysis" | "kommo_widget" | "kommo_note";
      idempotencyKey?: string;
      leadId?: string | number;
      conversationId?: string;
      instanceId?: string;
      metadata?: Record<string, unknown>;
    }) => Promise<void>;
    /** On-demand history sync: solicitar mais histórico ao dispositivo (Baileys fetchMessageHistory) */
    onFetchHistory?: (instanceId: string) => Promise<void>;
    /** Chamado quando a foto de perfil do contato falha ao carregar (refetch). */
    onProfilePictureError?: (sessionId: string) => void;
    /** Indica se as mensagens desta conversa estão carregando (primeira página ou "ver mais"). */
    messagesLoading?: boolean;
    /** Carrega mais 500 mensagens (mais antigas). beforeTimestamp = rawTimestamp da mensagem mais antiga visível. */
    onLoadMoreMessages?: (sessionId: string, beforeTimestamp: number) => Promise<void>;
    /** Carrega o histórico completo da sessão (todas as páginas) para análises que exigem contexto integral. */
    onGetCompleteSessionMessages?: (sessionId: string) => Promise<Message[]>;
  }