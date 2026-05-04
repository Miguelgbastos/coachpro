import { AuthError } from '../../src/services/auth-service';

export interface LoginProps {
  loading?: boolean;
  error?: AuthError | null;
  onSignIn: (email: string, password: string) => Promise<boolean>;
  onClearError: () => void;
  onNavigateToRegister: () => void;
  onNavigateToReset: () => void;
  /** Após login bem-sucedido, navegar para este caminho (ex.: /kommo-widget-bridge?origin=…). */
  redirectAfterLogin?: string;
}
