export interface PaywallScreenProps {
  userName: string;
  onLogout: () => void;
  title?: string;
  message?: string;
  showCheckout?: boolean;
}
