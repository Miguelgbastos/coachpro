export interface WelcomeScreenProps {
    userName: string;
    onLogout: () => void;
    onConnect: () => void;
    onConnectAPI?: () => void;
    /** Conectar integração Kommo CRM (gera webhook por utilizador) */
    onConnectKommo?: () => void | Promise<void>;
    onSkip: () => void;
  }