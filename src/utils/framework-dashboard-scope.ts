import type { FrameworkRow } from "@/src/services/framework-service";
import type { HeatmapAnalysis } from "@/types";

/** Chaves dos pilares no heatmap / SourceStats.averageHeatmap */
export type PillarKey = "estrutura" | "spiced" | "solucao" | "objeções" | "rapport";

/** Métricas adicionais de aderência (camadas 0–100 no heatmap) */
export type AdherenceMetricKey =
  | "diagnostico"
  | "qualificacao"
  | "autoridade"
  | "probabilidade_fechamento";

export type AdherenceCardDef = {
  metric: AdherenceMetricKey;
  title: string;
  subtitle: string;
};

const ALL_PILLAR_KEYS: PillarKey[] = [
  "estrutura",
  "spiced",
  "solucao",
  "objeções",
  "rapport",
];

/** Subconjuntos por código de framework (tabela `frameworks_infos.code`, normalizado). */
const SCOPE_BY_CODE: Record<
  string,
  { pillars: PillarKey[]; adherence: AdherenceCardDef[] }
> = {
  spin: {
    pillars: ["spiced"],
    adherence: [
      { metric: "diagnostico", title: "Diagnóstico", subtitle: "SPIN" },
    ],
  },
  spiced: {
    pillars: ["spiced"],
    adherence: [
      { metric: "diagnostico", title: "Diagnóstico", subtitle: "SPIN" },
    ],
  },
  medic: {
    pillars: ["estrutura", "spiced", "solucao"],
    adherence: [
      { metric: "qualificacao", title: "Qualificação", subtitle: "MEDDIC" },
    ],
  },
  meddic: {
    pillars: ["estrutura", "spiced", "solucao"],
    adherence: [
      { metric: "qualificacao", title: "Qualificação", subtitle: "MEDDIC" },
    ],
  },
  challenger: {
    pillars: ["solucao", "rapport"],
    adherence: [
      { metric: "autoridade", title: "Autoridade", subtitle: "CHALLENGER" },
    ],
  },
  bant: {
    pillars: ["spiced", "solucao"],
    adherence: [
      { metric: "qualificacao", title: "Qualificação", subtitle: "BANT" },
    ],
  },
  disc: {
    pillars: ["rapport", "objeções"],
    adherence: [
      {
        metric: "probabilidade_fechamento",
        title: "Prob. Fechamento",
        subtitle: "DISC",
      },
    ],
  },
};

const normalizeFrameworkCode = (code: string): string =>
  code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/**
 * Resolve o conjunto de pilares e cartões de aderência conforme os frameworks
 * escolhidos no onboarding. Sem frameworks conhecidos → vista completa (legado).
 */
export const getDashboardScopeForFrameworks = (
  frameworks: FrameworkRow[] | null | undefined,
): {
  /** Se false, mostrar todos os pilares / métricas (comportamento anterior). */
  filterActive: boolean;
  pillarKeys: PillarKey[];
  adherence: AdherenceCardDef[];
} => {
  if (!frameworks?.length) {
    return {
      filterActive: false,
      pillarKeys: [...ALL_PILLAR_KEYS],
      adherence: [
        {
          metric: "diagnostico",
          title: "Diagnóstico",
          subtitle: "SPICED",
        },
        {
          metric: "qualificacao",
          title: "Qualificação",
          subtitle: "MEDDIC",
        },
        {
          metric: "autoridade",
          title: "Autoridade",
          subtitle: "CHALLENGER",
        },
        {
          metric: "probabilidade_fechamento",
          title: "Prob. Fechamento",
          subtitle: "Geral",
        },
      ],
    };
  }

  const pillarSet = new Set<PillarKey>();
  const adherenceByMetric = new Map<AdherenceMetricKey, AdherenceCardDef>();
  let unknownFramework = false;

  for (const fw of frameworks) {
    const key = normalizeFrameworkCode(fw.code || fw.name || "");
    const scope = SCOPE_BY_CODE[key];
    if (!scope) {
      unknownFramework = true;
      break;
    }
    scope.pillars.forEach((p) => pillarSet.add(p));
    for (const ad of scope.adherence) {
      if (!adherenceByMetric.has(ad.metric)) {
        adherenceByMetric.set(ad.metric, ad);
      }
    }
  }

  if (unknownFramework) {
    return {
      filterActive: false,
      pillarKeys: [...ALL_PILLAR_KEYS],
      adherence: [
        {
          metric: "diagnostico",
          title: "Diagnóstico",
          subtitle: "SPICED",
        },
        {
          metric: "qualificacao",
          title: "Qualificação",
          subtitle: "MEDDIC",
        },
        {
          metric: "autoridade",
          title: "Autoridade",
          subtitle: "CHALLENGER",
        },
        {
          metric: "probabilidade_fechamento",
          title: "Prob. Fechamento",
          subtitle: "Geral",
        },
      ],
    };
  }

  const adherence = [...adherenceByMetric.values()].sort((a, b) =>
    a.metric.localeCompare(b.metric),
  );

  const orderedPillars = ALL_PILLAR_KEYS.filter((k) => pillarSet.has(k));

  return {
    filterActive: true,
    pillarKeys: orderedPillars.length > 0 ? orderedPillars : [...ALL_PILLAR_KEYS],
    adherence:
      adherence.length > 0
        ? adherence
        : [
            {
              metric: "diagnostico",
              title: "Diagnóstico",
              subtitle: "SPICED",
            },
          ],
  };
};

/** Camadas 0–100 opcionais no JSON do heatmap (alinha com `HeatmapAnalysis`). */
export type HeatmapLayerMetricMap = {
  diagnostico: boolean;
  qualificacao: boolean;
  autoridade: boolean;
  probabilidade_fechamento: boolean;
};

export type HeatmapAnalysisScope = {
  filterActive: boolean;
  pillarKeys: PillarKey[];
  adherence: AdherenceCardDef[];
  includeLayerMetrics: HeatmapLayerMetricMap;
  /** Nomes para o prompt (ex.: "SPIN", "MEDDIC") */
  frameworkNames: string;
};

/**
 * Escopo para prompt Gemini + filtro de camadas no resultado (aderência por metodologia).
 * Reutiliza a mesma lógica do dashboard.
 */
export const getHeatmapAnalysisScope = (
  frameworks: FrameworkRow[] | null | undefined,
): HeatmapAnalysisScope => {
  const d = getDashboardScopeForFrameworks(frameworks);
  const frameworkNames =
    frameworks?.map((f) => f.name).filter(Boolean).join(", ") ?? "";
  const full = !d.filterActive;
  const includeLayerMetrics: HeatmapLayerMetricMap = {
    diagnostico:
      full || d.adherence.some((a) => a.metric === "diagnostico"),
    qualificacao:
      full || d.adherence.some((a) => a.metric === "qualificacao"),
    autoridade:
      full || d.adherence.some((a) => a.metric === "autoridade"),
    probabilidade_fechamento:
      full ||
      d.adherence.some((a) => a.metric === "probabilidade_fechamento"),
  };
  return {
    filterActive: d.filterActive,
    pillarKeys: d.pillarKeys,
    adherence: d.adherence,
    includeLayerMetrics,
    frameworkNames,
  };
};

/** Remove do resultado camadas que não pertencem ao escopo (evita MEDDIC quando só há SPIN). */
export const stripHeatmapLayersOutsideScope = (
  h: HeatmapAnalysis,
  scope: HeatmapAnalysisScope,
): HeatmapAnalysis => {
  if (!scope.filterActive) return h;
  const out = { ...h };
  const m = scope.includeLayerMetrics;
  if (!m.diagnostico) delete out.nota_diagnostico;
  if (!m.qualificacao) delete out.nota_qualificacao;
  if (!m.autoridade) delete out.nota_autoridade;
  if (!m.probabilidade_fechamento) delete out.probabilidade_fechamento;
  return out;
};
