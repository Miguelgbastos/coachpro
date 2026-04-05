import { supabase } from "../lib/supabase";
import type { QuestionDefinition } from "../../components/criteria-onboarding/types";

export type FrameworkRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  display_order: number;
  /** Perguntas universais (modo rápido). */
  perguntas_base_rapida: QuestionDefinition[];
  perguntas_base_completo: QuestionDefinition[];
  /** Perguntas exclusivas do framework (modo rápido). */
  perguntas_exclusivas_rapido: QuestionDefinition[];
  perguntas_exclusivas_completo: QuestionDefinition[];
};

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
 * Une perguntas de vários frameworks (base costuma repetir entre linhas do catálogo — dedupe por `id`).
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

export const fetchFrameworksByIds = async (ids: string[]): Promise<FrameworkRow[]> => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0 || !supabase) return [];
  const rows = await Promise.all(unique.map((id) => fetchFrameworkById(id)));
  return rows.filter((r): r is FrameworkRow => r != null);
};

const mapRow = (r: Record<string, unknown>): FrameworkRow => ({
  id: String(r.id),
  code: String(r.code ?? ""),
  name: String(r.name ?? ""),
  description: r.description == null ? null : String(r.description),
  display_order: typeof r.display_order === "number" ? r.display_order : 0,
  perguntas_base_rapida: parseQuestionsJson(r.perguntas_base_rapida),
  perguntas_base_completo: parseQuestionsJson(r.perguntas_base_completo),
  perguntas_exclusivas_rapido: parseQuestionsJson(r.perguntas_exclusivas_rapido),
  perguntas_exclusivas_completo: parseQuestionsJson(r.perguntas_exclusivas_completo),
});

const FRAMEWORK_SELECT =
  "id, code, name, description, display_order, perguntas_base_rapida, perguntas_base_completo, perguntas_exclusivas_rapido, perguntas_exclusivas_completo";

export const fetchFrameworks = async (): Promise<FrameworkRow[]> => {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("frameworks_questions")
    .select(FRAMEWORK_SELECT)
    .order("display_order", { ascending: true });
  if (error || !data) {
    if (import.meta.env.DEV) console.error("fetchFrameworks:", error);
    return [];
  }
  return data.map((row) => mapRow(row as Record<string, unknown>));
};

export const fetchFrameworkById = async (id: string): Promise<FrameworkRow | null> => {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("frameworks_questions")
    .select(FRAMEWORK_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return mapRow(data as Record<string, unknown>);
};
