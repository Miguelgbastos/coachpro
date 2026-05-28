import { supabase } from "../lib/supabase";
import type { BlocoId, QuestionDefinition, QuestionType } from "../../components/criteria-onboarding/types";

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

/** Perguntas universais (macrotemas shared) — iguais em todos os frameworks. */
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

type QuestionGroupRow = {
  id: string;
  scope: string;
  mode: string;
  bloco: string;
  framework_id: string | null;
};

type ConfigurationQuestionRow = {
  id: string;
  question_group_id: string;
  framework_id: string | null;
  scope: string;
  mode: string;
  bloco: string;
  legacy_question_id: string | null;
  answer_key: string;
  label: string;
  type: string;
  options: unknown;
  required: boolean | null;
  placeholder: string | null;
  help_text: string | null;
  sort_order: number | null;
};

type FrameworkMetaRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  display_order: number | null;
};

const parseOptions = (raw: unknown): QuestionDefinition["options"] => {
  if (raw == null) return undefined;
  if (Array.isArray(raw)) {
    const opts = raw.filter(
      (x): x is { value: string; label: string } =>
        !!x &&
        typeof x === "object" &&
        typeof (x as { value?: string }).value === "string" &&
        typeof (x as { label?: string }).label === "string",
    );
    return opts.length > 0 ? opts : undefined;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parseOptions(parsed);
    } catch {
      return undefined;
    }
  }
  return undefined;
};

const QUESTION_TYPES = new Set<string>(["text", "textLong", "select", "yesNo", "slider", "checklist"]);

const safeQuestionType = (raw: string): QuestionType =>
  QUESTION_TYPES.has(raw) ? (raw as QuestionType) : "textLong";

const mapConfigurationToQuestionDefinition = (cq: ConfigurationQuestionRow): QuestionDefinition | null => {
  if (!isBloco(cq.bloco)) return null;
  const type = safeQuestionType(cq.type);
  return {
    id: cq.legacy_question_id?.trim() || cq.id,
    bloco: cq.bloco,
    answerKey: cq.answer_key,
    label: cq.label,
    type,
    options: parseOptions(cq.options),
    quick: cq.mode === "quick",
    required: cq.required === true,
    placeholder: cq.placeholder?.trim() || undefined,
    helpText: cq.help_text?.trim() || undefined,
  };
};

const sortBySortOrder = (a: QuestionDefinition, b: QuestionDefinition, rows: ConfigurationQuestionRow[]) => {
  const order = (id: string) => {
    const cq = rows.find((r) => (r.legacy_question_id?.trim() || r.id) === id);
    return cq?.sort_order ?? 0;
  };
  return order(a.id) - order(b.id);
};

const buildBucketsForFramework = (
  fw: FrameworkMetaRow,
  cqRows: ConfigurationQuestionRow[],
  qgById: Map<string, QuestionGroupRow>,
): FrameworkRow => {
  const empty: FrameworkRow = {
    id: fw.id,
    code: fw.code,
    name: fw.name,
    description: fw.description,
    display_order: fw.display_order ?? 0,
    perguntas_base_rapida: [],
    perguntas_base_completo: [],
    perguntas_exclusivas_rapido: [],
    perguntas_exclusivas_completo: [],
  };

  for (const cq of cqRows) {
    const qg = qgById.get(cq.question_group_id);
    if (!qg) continue;
    const q = mapConfigurationToQuestionDefinition(cq);
    if (!q) continue;

    const isShared = qg.scope === "shared";
    const isExclusive = qg.scope === "exclusive" && qg.framework_id === fw.id;
    if (!isShared && !isExclusive) continue;

    if (isShared) {
      if (qg.mode === "quick") empty.perguntas_base_rapida.push(q);
      else if (qg.mode === "full") empty.perguntas_base_completo.push(q);
    } else {
      if (qg.mode === "quick") empty.perguntas_exclusivas_rapido.push(q);
      else if (qg.mode === "full") empty.perguntas_exclusivas_completo.push(q);
    }
  }

  const sortBucket = (list: QuestionDefinition[]) =>
    [...list].sort((a, b) => sortBySortOrder(a, b, cqRows));

  empty.perguntas_base_rapida = sortBucket(empty.perguntas_base_rapida);
  empty.perguntas_base_completo = sortBucket(empty.perguntas_base_completo);
  empty.perguntas_exclusivas_rapido = sortBucket(empty.perguntas_exclusivas_rapido);
  empty.perguntas_exclusivas_completo = sortBucket(empty.perguntas_exclusivas_completo);

  return empty;
};

let catalogCache: {
  frameworks: FrameworkMetaRow[];
  cqRows: ConfigurationQuestionRow[];
  qgById: Map<string, QuestionGroupRow>;
} | null = null;

/** Modo usado no wizard de onboarding/ajustes (completo = 11 universais + exclusivas completas). */
export const ONBOARDING_QUESTION_MODE: "quick" | "full" = "full";

const loadLegacyCatalogFromFrameworksQuestions = async (): Promise<{
  frameworks: FrameworkMetaRow[];
  cqRows: ConfigurationQuestionRow[];
  qgById: Map<string, QuestionGroupRow>;
} | null> => {
  if (!supabase) return null;

  const { data: fqRows, error: fqErr } = await supabase
    .from("frameworks_questions")
    .select("id, code, name, description, display_order, perguntas_base_rapida, perguntas_base_completo, perguntas_exclusivas_rapido, perguntas_exclusivas_completo")
    .order("display_order", { ascending: true });

  if (fqErr || !fqRows?.length) return null;

  const frameworks: FrameworkMetaRow[] = fqRows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: row.description == null ? null : String(row.description),
    display_order: Number(row.display_order ?? 0),
  }));

  const cqRows: ConfigurationQuestionRow[] = [];
  const qgById = new Map<string, QuestionGroupRow>();
  const sharedSeen = new Set<string>();

  const buckets: Array<{
    jsonKey: keyof (typeof fqRows)[0];
    mode: string;
    scope: string;
  }> = [
    { jsonKey: "perguntas_base_rapida", mode: "quick", scope: "shared" },
    { jsonKey: "perguntas_base_completo", mode: "full", scope: "shared" },
    { jsonKey: "perguntas_exclusivas_rapido", mode: "quick", scope: "exclusive" },
    { jsonKey: "perguntas_exclusivas_completo", mode: "full", scope: "exclusive" },
  ];

  for (const fq of fqRows) {
    const frameworkId = String(fq.id);
    for (const bucket of buckets) {
      const raw = fq[bucket.jsonKey];
      if (!Array.isArray(raw)) continue;

      for (let sortOrder = 0; sortOrder < raw.length; sortOrder += 1) {
        const q = raw[sortOrder];
        if (!q || typeof q !== "object") continue;
        const record = q as Record<string, unknown>;
        if (
          typeof record.id !== "string" ||
          typeof record.bloco !== "string" ||
          typeof record.answerKey !== "string" ||
          typeof record.label !== "string"
        ) {
          continue;
        }

        const dedupeKey = `${bucket.mode}:${record.id}`;
        if (bucket.scope === "shared") {
          if (sharedSeen.has(dedupeKey)) continue;
          sharedSeen.add(dedupeKey);
        }

        const groupId = `legacy-${bucket.scope}-${bucket.mode}-${bucket.scope === "shared" ? record.bloco : frameworkId}-${String(record.answerKey)}`;
        if (!qgById.has(groupId)) {
          qgById.set(groupId, {
            id: groupId,
            scope: bucket.scope,
            mode: bucket.mode,
            bloco: String(record.bloco),
            framework_id: bucket.scope === "exclusive" ? frameworkId : null,
          });
        }

        cqRows.push({
          id: groupId,
          question_group_id: groupId,
          framework_id: bucket.scope === "exclusive" ? frameworkId : null,
          scope: bucket.scope,
          mode: bucket.mode,
          bloco: String(record.bloco),
          legacy_question_id: String(record.id),
          answer_key: String(record.answerKey),
          label: String(record.label),
          type: typeof record.type === "string" ? record.type : "textLong",
          options: record.options ?? null,
          required: record.required === true,
          placeholder: typeof record.placeholder === "string" ? record.placeholder : null,
          help_text: typeof record.helpText === "string" ? record.helpText : null,
          sort_order: sortOrder,
        });
      }
    }
  }

  return { frameworks, cqRows, qgById };
};

const loadCatalog = async (): Promise<{
  frameworks: FrameworkMetaRow[];
  cqRows: ConfigurationQuestionRow[];
  qgById: Map<string, QuestionGroupRow>;
} | null> => {
  if (!supabase) return null;
  const [fwRes, cqRes, qgRes] = await Promise.all([
    supabase.from("frameworks").select("id, code, name, description, display_order").order("display_order", { ascending: true }),
    supabase.from("configuration_questions").select("*"),
    supabase.from("question_groups").select("id, scope, mode, bloco, framework_id"),
  ]);
  if (fwRes.error || cqRes.error || qgRes.error) {
    if (import.meta.env.DEV) {
      console.error("loadCatalog:", fwRes.error, cqRes.error, qgRes.error);
    }
    return loadLegacyCatalogFromFrameworksQuestions();
  }
  const frameworks = (fwRes.data ?? []) as FrameworkMetaRow[];
  const cqRows = (cqRes.data ?? []) as ConfigurationQuestionRow[];
  const qgById = new Map((qgRes.data as QuestionGroupRow[]).map((g) => [g.id, g]));

  if (cqRows.length === 0) {
    return loadLegacyCatalogFromFrameworksQuestions();
  }

  return { frameworks, cqRows, qgById };
};

export const fetchFrameworksByIds = async (ids: string[]): Promise<FrameworkRow[]> => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0 || !supabase) return [];
  let catalog = catalogCache;
  if (!catalog) {
    catalog = await loadCatalog();
    if (catalog) catalogCache = catalog;
  }
  if (!catalog) return [];
  const { frameworks, cqRows, qgById } = catalog;
  const idSet = new Set(unique);
  return frameworks
    .filter((f) => idSet.has(f.id))
    .map((fw) => buildBucketsForFramework(fw, cqRows, qgById));
};

export const fetchFrameworks = async (): Promise<FrameworkRow[]> => {
  if (!supabase) return [];
  const catalog = await loadCatalog();
  if (!catalog) return [];
  catalogCache = catalog;
  const { frameworks, cqRows, qgById } = catalog;
  return frameworks.map((fw) => buildBucketsForFramework(fw, cqRows, qgById));
};

export const fetchFrameworkById = async (id: string): Promise<FrameworkRow | null> => {
  if (!supabase) return null;
  let catalog = catalogCache;
  if (!catalog) {
    catalog = await loadCatalog();
    if (catalog) catalogCache = catalog;
  }
  if (!catalog) return null;
  const fw = catalog.frameworks.find((f) => f.id === id);
  if (!fw) return null;
  return buildBucketsForFramework(fw, catalog.cqRows, catalog.qgById);
};

/** Invalida cache em memória após alterações ao catálogo (uso futuro). */
export const invalidateFrameworkCatalogCache = (): void => {
  catalogCache = null;
};
