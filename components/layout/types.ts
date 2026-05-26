import { ChatSession, CriteriaConfig } from "@/types";
import { ConnectionInstance } from "../sidebar/types";
import React from "react";

export interface MainLayoutProps {
    children: React.ReactNode;
    userId: string | undefined;
    sessions: ChatSession[];
    activeSessionId: string | null;
    onSelectSession: (id: string | null) => void;
    userName: string;
    onLogout: () => void;
    onUpdateSessionPrompt: (sessionId: string, prompt: string) => void;
    onAddConnection: () => void;
    connections: ConnectionInstance[];
    onDisconnectInstance: (id: string) => void;
    currentView: 'chats' | 'dashboard' | 'settings' | 'kanban';
    onViewChange: (view: 'chats' | 'dashboard' | 'settings' | 'kanban') => void;
    instanceCriteria: Map<string, CriteriaConfig>;
    onUpdateInstanceCriteria: (instanceId: string, criteria: CriteriaConfig) => void;
    settingsSubView?: 'main' | 'credits';
    historyLoading?: boolean;
    onOpenCredits?: () => void;
    onBackFromCredits?: () => void;
    /** Chamado quando a foto de perfil do contato falha ao carregar (ex.: URL expirada); refaz a busca. */
    onProfilePictureError?: (sessionId: string) => void;
    /** Contagem total de sessões (opcional). */
    totalSessionCount?: number;
    showChats?: boolean;
    showDashboard?: boolean;
    showKanban?: boolean;
    showSettings?: boolean;
  }