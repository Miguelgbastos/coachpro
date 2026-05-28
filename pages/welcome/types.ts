export interface WelcomeScreenProps {
    userName: string;
    onLogout: () => void;
    onConnect: () => void;
    /** Conectar integração Kommo CRM (gera webhook por utilizador) */
    onConnectKommo?: () => void | Promise<void>;
    onSkip: () => void;
    /** Rótulo do botão de avançar sem conectar (ex.: onboarding). */
    advanceLabel?: string;
    /** Indicador de progresso do onboarding (ex.: Etapa 2 de 3). */
    stepLabel?: string;
  }