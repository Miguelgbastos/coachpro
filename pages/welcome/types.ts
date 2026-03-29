export interface WelcomeScreenProps {
    userName: string;
    onLogout: () => void;
    onConnect: () => void;
    onConnectAPI?: () => void;
    onSkip: () => void;
  }