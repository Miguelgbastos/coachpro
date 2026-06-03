import type { QuestionOption } from "./types";

/** Respostas yesNo antigas → valores select atuais (mesma ordem: Sim = 1ª opção). */
export const LEGACY_BOOLEAN_TO_SELECT: Record<string, { true: string; false: string }> = {
  spinSitConfirmarOuAssumir: { true: "confirmar", false: "assumir" },
  spinNecProporOuConcluir: { true: "propor", false: "cliente_conclui" },
  discCtxDiretoExplicativo: { true: "direto", false: "explicativo" },
  discCtxVolumePerguntas: { true: "muitas", false: "poucas" },
  discCtxUrgenciaCautela: { true: "urgencia", false: "cautela" },
};

/** Rótulos legíveis no prompt de critérios (chave answerKey → rótulo). */
export const FRAMEWORK_ANSWER_LABELS: Record<string, string> = {
  spinSitConfirmarOuAssumir: "Na resposta ao cliente, o vendedor deve",
  spinNecProporOuConcluir: "Na condução da venda, o vendedor deve",
  discCtxDiretoExplicativo: "Comunicação típica do lead",
  discCtxVolumePerguntas: "Volume de perguntas do lead",
  discCtxUrgenciaCautela: "Postura do lead",
  discPostTimingLeitura: "Penalizar perda de timing por má leitura DISC",
};

const STATIC_SELECT_LABELS: Record<string, Record<string, string>> = {
  spinSitConfirmarOuAssumir: {
    confirmar: "Confirmar informações",
    assumir: "Assumir contexto",
  },
  spinNecProporOuConcluir: {
    propor: "Propor solução",
    cliente_conclui: "Deixar o cliente concluir",
  },
  discCtxDiretoExplicativo: {
    direto: "Direto",
    explicativo: "Explicativo",
  },
  discCtxVolumePerguntas: {
    muitas: "Muitas",
    poucas: "Poucas",
  },
  discCtxUrgenciaCautela: {
    urgencia: "Urgência",
    cautela: "Cautela",
  },
};

export const normalizeSelectValue = (
  answerKey: string,
  value: unknown,
  options: QuestionOption[],
): string => {
  if (typeof value === "string") {
    return options.some((o) => o.value === value) ? value : "";
  }
  if (typeof value === "boolean") {
    const legacy = LEGACY_BOOLEAN_TO_SELECT[answerKey];
    if (legacy) {
      return value ? legacy.true : legacy.false;
    }
  }
  return "";
};

export const formatSelectValueForCriteria = (
  answerKey: string,
  value: unknown,
  options?: QuestionOption[],
): string => {
  const normalized =
    typeof value === "string" || typeof value === "boolean"
      ? normalizeSelectValue(answerKey, value, options ?? [])
      : "";

  if (normalized) {
    const staticHit = STATIC_SELECT_LABELS[answerKey]?.[normalized];
    if (staticHit) return staticHit;
    const hit = options?.find((o) => o.value === normalized);
    if (hit) return hit.label;
  }

  const legacy = LEGACY_BOOLEAN_TO_SELECT[answerKey];
  if (typeof value === "boolean" && legacy) {
    const coerced = value ? legacy.true : legacy.false;
    const hit = options?.find((o) => o.value === coerced);
    if (hit) return hit.label;
  }

  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
};
