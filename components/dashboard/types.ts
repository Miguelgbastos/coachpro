import { ChatSession, HeatmapAnalysis } from "@/types";
import { ConnectionInstance } from "../sidebar/types";

export interface DashboardProps {
  userId?: string;
  userName?: string;
  sessions: ChatSession[];
  connections: ConnectionInstance[];
  hasKommoWebhook?: boolean;
  onRenameConnection?: (instanceId: string, name: string) => Promise<void> | void;
  /** Remover instância (backend + Supabase + cache), como em Ajustes. Em embed pode omitir. */
  onDisconnectInstance?: (instanceId: string) => void | Promise<void>;
  /** Reconectar instância desligada (opcional, como em Ajustes) */
  onReconnect?: (instanceId: string) => void | Promise<void>;
  /** Após gravar respostas do onboarding no dashboard — sincronizar critérios na app (ex. Map em App.tsx). */
  onCriteriaAnswersSaved?: () => void | Promise<void>;
  /** Sair da conta (volta ao login). */
  onLogout?: () => void | Promise<void>;
}
  
  export interface SourceStats {
    sourceId: string;
    sourceName: string;
    totalSessions: number;
    totalAnalyses: number;
    /** Contagens exibidas (inclui usage_events quando BD de métricas está vazio) */
    displayHeatmapCount: number;
    displayAnalysisCount: number;
    averageScore: number;
    heatmaps: HeatmapAnalysis[];
    averageHeatmap: {
      estrutura: number;
      spiced: number;
      solucao: number;
      objeções: number;
      rapport: number;
      nota_final: number;
    };
    /** Médias das métricas em 3 camadas (quando disponíveis nos heatmaps) */
    avgDiagnostico?: number;
    avgQualificacao?: number;
    avgAutoridade?: number;
    avgProbabilidadeFechamento?: number;
  }
