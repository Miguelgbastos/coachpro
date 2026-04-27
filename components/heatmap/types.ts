import type { HeatmapAnalysis } from "@/types";
import type { HeatmapAnalysisScope } from "@/src/utils/framework-dashboard-scope";

export interface HeatmapScoreProps {
  analysis: HeatmapAnalysis;
  /** Metodologias do onboarding: rótulos (SPIN vs SPICED) e quais camadas mostrar. */
  analysisScope?: HeatmapAnalysisScope | null;
}