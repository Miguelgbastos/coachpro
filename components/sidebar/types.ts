import { ChatSession, CriteriaConfig } from "@/types";

export interface SidebarProps {
    userId: string | undefined;
    sessions: ChatSession[];
    activeSessionId: string | null;
    onSelectSession: (id: string) => void;
    onLogout: () => void;
    onUpdateSessionPrompt: (id: string, prompt: string) => void;
    onAddConnection: () => void;
    userName: string;
    isOpen: boolean;
    setIsOpen: (open: boolean) => void;
    connections: ConnectionInstance[];
    onDisconnectInstance: (id: string) => void;
    currentView: 'chats' | 'dashboard' | 'settings' | 'kanban';
    onViewChange: (view: 'chats' | 'dashboard' | 'settings' | 'kanban') => void;
    instanceCriteria: Map<string, CriteriaConfig>;
    onUpdateInstanceCriteria: (instanceId: string, criteria: CriteriaConfig, generatedPrompt?: string) => void;
    settingsSubView?: 'main' | 'credits';
    onOpenCredits?: () => void;
    onBackFromCredits?: () => void;
    /** Chamado quando a foto de perfil falha ao carregar (refetch). */
    onProfilePictureError?: (sessionId: string) => void;
    historyLoading?: boolean;
  }
  
  export interface ConnectionInstance {
    id: string;
    name: string;
    status: 'active' | 'inactive' | 'connecting';
    connectedAt?: string;
    phoneNumber?: string;
  }