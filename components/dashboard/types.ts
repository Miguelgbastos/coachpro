import { ChatSession, HeatmapAnalysis } from "@/types";
import { ConnectionInstance } from "../sidebar/types";

export interface DashboardProps {
  userId?: string;
  userName?: string;
  sessions: ChatSession[];
  connections: ConnectionInstance[];
  onRenameConnection?: (instanceId: string, name: string) => Promise<void> | void;
}
  
  export interface SourceStats {
    sourceId: string;
    sourceName: string;
    totalSessions: number;
    totalAnalyses: number;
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
