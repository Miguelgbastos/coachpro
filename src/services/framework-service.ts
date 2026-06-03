import { supabase } from "../lib/supabase";
import type { BlocoId, QuestionDefinition } from "../../components/criteria-onboarding/types";
import { readClientCache, removeClientCache, writeClientCache } from "../utils/client-cache";

const FRAMEWORK_CATALOG_CACHE_KEY = "frameworks_catalog_v3";
const FRAMEWORK_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

export type FrameworkRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  display_order: number;
  /** Alias interno: perguntas universais (modo completo). */
  perguntas_base_rapida: QuestionDefinition[];
  perguntas_base_completo: QuestionDefinition[];
  /** Alias interno: perguntas exclusivas deste framework (modo completo). */
  perguntas_exclusivas_rapido: QuestionDefinition[];
  perguntas_exclusivas_completo: QuestionDefinition[];
};

const BLOCOS: BlocoId[] = ["contexto", "qualificacao", "diagnostico", "postura", "sucesso"];

const isBloco = (s: string): s is BlocoId => BLOCOS.includes(s as BlocoId);

const isQuestionDefinition = (x: unknown): x is QuestionDefinition => {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.bloco === "string" &&
    typeof o.answerKey === "string" &&
    typeof o.label === "string" &&
    typeof o.type === "string"
  );
};

export const parseQuestionsJson = (raw: unknown): QuestionDefinition[] => {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isQuestionDefinition);
};

/** Concatena base + exclusivas (base primeiro), para o wizard e análise. */
export const mergeBaseAndExclusive = (
  base: QuestionDefinition[],
  exclusive: QuestionDefinition[],
): QuestionDefinition[] => [...base, ...exclusive];

export const getQuestionsForFrameworkMode = (
  row: FrameworkRow,
  mode: "quick" | "full",
): QuestionDefinition[] => {
  if (mode === "quick") {
    return mergeBaseAndExclusive(row.perguntas_base_rapida, row.perguntas_exclusivas_rapido);
  }
  return mergeBaseAndExclusive(row.perguntas_base_completo, row.perguntas_exclusivas_completo);
};

/**
 * Une perguntas de vários frameworks (base costuma repetir entre linhas — dedupe por `id`).
 */
export const mergeQuestionsFromFrameworks = (
  frameworks: FrameworkRow[],
  mode: "quick" | "full",
): QuestionDefinition[] => {
  const seen = new Set<string>();
  const out: QuestionDefinition[] = [];
  for (const fw of frameworks) {
    for (const q of getQuestionsForFrameworkMode(fw, mode)) {
      if (seen.has(q.id)) continue;
      seen.add(q.id);
      out.push(q);
    }
  }
  return out;
};

/** Perguntas universais — iguais em todos os frameworks (lidas da 1.ª linha ordenada). */
export const getSharedQuestionsFromFrameworks = (
  frameworks: FrameworkRow[],
  mode: "quick" | "full",
): QuestionDefinition[] => {
  if (frameworks.length === 0) return [];
  const first = frameworks[0];
  return mode === "quick"
    ? first.perguntas_base_rapida
    : first.perguntas_base_completo;
};

/** Perguntas universais a partir do catálogo (não exige framework selecionado). */
export const getSharedQuestionsFromCatalog = (
  allFrameworks: FrameworkRow[],
  mode: "quick" | "full",
): QuestionDefinition[] => {
  if (allFrameworks.length === 0) return [];
  return getSharedQuestionsFromFrameworks([allFrameworks[0]], mode);
};

/** Perguntas exclusivas dos frameworks selecionados (dedupe por id). */
export const getExclusiveQuestionsFromFrameworks = (
  frameworks: FrameworkRow[],
  mode: "quick" | "full",
): QuestionDefinition[] => {
  const seen = new Set<string>();
  const out: QuestionDefinition[] = [];
  for (const fw of frameworks) {
    const list =
      mode === "quick"
        ? fw.perguntas_exclusivas_rapido
        : fw.perguntas_exclusivas_completo;
    for (const q of list) {
      if (seen.has(q.id)) continue;
      seen.add(q.id);
      out.push(q);
    }
  }
  return out;
};

export type ExclusiveFrameworkQuestionGroup = {
  frameworkId: string;
  frameworkName: string;
  questions: QuestionDefinition[];
};

/** Perguntas exclusivas agrupadas por framework (sem dedupe entre frameworks). */
export const getExclusiveQuestionsGroupedByFramework = (
  allFrameworks: FrameworkRow[],
  selectedIds: string[],
  mode: "quick" | "full",
): ExclusiveFrameworkQuestionGroup[] => {
  const byId = new Map(allFrameworks.map((fw) => [fw.id, fw]));
  return selectedIds
    .map((id) => byId.get(id))
    .filter((fw): fw is FrameworkRow => !!fw)
    .map((fw) => ({
      frameworkId: fw.id,
      frameworkName: fw.name,
      questions:
        mode === "quick"
          ? fw.perguntas_exclusivas_rapido
          : fw.perguntas_exclusivas_completo,
    }))
    .filter((group) => group.questions.length > 0);
};

type FrameworkInfoDbRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  display_order: number | null;
  perguntas_universais: unknown;
  perguntas_exclusivas: unknown;
};

const mapFrameworkInfoToRow = (row: FrameworkInfoDbRow): FrameworkRow => {
  const universais = parseQuestionsJson(row.perguntas_universais);
  const exclusivas = parseQuestionsJson(row.perguntas_exclusivas);

  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: row.description == null ? null : String(row.description),
    display_order: Number(row.display_order ?? 0),
    perguntas_base_rapida: [],
    perguntas_base_completo: universais,
    perguntas_exclusivas_rapido: [],
    perguntas_exclusivas_completo: exclusivas,
  };
};

let frameworkRowsCache: FrameworkRow[] | null = null;

/** Modo usado no wizard de onboarding/ajustes. */
export const ONBOARDING_QUESTION_MODE: "quick" | "full" = "full";

const loadFrameworksFromInfos = async (): Promise<FrameworkRow[] | null> => {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("frameworks_infos")
    .select(
      "id, code, name, description, display_order, perguntas_universais, perguntas_exclusivas",
    )
    .order("display_order", { ascending: true });

  if (error) {
    if (import.meta.env.DEV) {
      console.error("[framework-service] frameworks_infos:", error.message);
    }
    return null;
  }

  if (!data?.length) return null;
  return (data as FrameworkInfoDbRow[]).map(mapFrameworkInfoToRow);
};

export const fetchFrameworksByIds = async (ids: string[]): Promise<FrameworkRow[]> => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return [];
  const all = await fetchFrameworks();
  const idSet = new Set(unique);
  return all.filter((f) => idSet.has(f.id));
};

export const fetchFrameworks = async (): Promise<FrameworkRow[]> => {
  if (frameworkRowsCache) return frameworkRowsCache;

  const cached = readClientCache<FrameworkRow[]>(
    FRAMEWORK_CATALOG_CACHE_KEY,
    FRAMEWORK_CATALOG_TTL_MS,
  );
  if (cached?.length) {
    frameworkRowsCache = cached;
    return cached;
  }

  const rows = await loadFrameworksFromInfos();
  if (!rows) return [];
  frameworkRowsCache = rows;
  writeClientCache(FRAMEWORK_CATALOG_CACHE_KEY, rows);
  return rows;
};

export const fetchFrameworkById = async (id: string): Promise<FrameworkRow | null> => {
  const all = await fetchFrameworks();
  return all.find((f) => f.id === id) ?? null;
};

/** Invalida cache em memória e localStorage após alterações ao catálogo. */
export const invalidateFrameworkCatalogCache = (): void => {
  frameworkRowsCache = null;
  removeClientCache(FRAMEWORK_CATALOG_CACHE_KEY);
};
