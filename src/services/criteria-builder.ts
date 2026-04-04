import type { CriteriaOnboardingAnswers } from "../../components/criteria-onboarding/types";

const KNOWN_CONTEXTO = new Set([
  "ticketMedio",
  "ciclo",
  "b2bOuB2c",
  "icp",
  "consultivaOuTransacional",
  "maisDeUmDecisor",
]);
const KNOWN_QUALIFICACAO = new Set([
  "oportunidadeQualificada",
  "decisorEconomico",
  "levantarOrcamento",
  "prazoDefinido",
  "metricas",
]);
const KNOWN_DIAGNOSTICO = new Set([
  "problemaExplicito",
  "impactoFinanceiro",
  "quantificarPrejuizo",
  "verbalizarNecessidade",
]);
const KNOWN_POSTURA = new Set([
  "educarCliente",
  "confrontarCrencas",
  "consultivaOuAgressiva",
  "controleConversa",
]);
const KNOWN_SUCESSO = new Set([
  "conversaExcelente",
  "oQueReprova",
  "errosComuns",
  "notaOuFeedback",
  "probabilidadeFechamento",
]);

const formatAnswerValue = (v: unknown): string => {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return String(v);
};

const appendDynamicAnswers = (
  lines: string[],
  block: Record<string, unknown> | undefined,
  knownKeys: Set<string>,
): void => {
  if (!block) return;
  for (const [key, val] of Object.entries(block)) {
    if (knownKeys.has(key)) continue;
    const formatted = formatAnswerValue(val);
    if (!formatted.trim()) continue;
    lines.push(`- ${key}: ${formatted}`);
  }
};

/**
 * Monta um texto de critério a partir das respostas do onboarding.
 * Inclui campos clássicos e chaves dinâmicas (perguntas exclusivas por framework).
 */
export function buildCriteriaFromAnswers(answers: CriteriaOnboardingAnswers): string {
  const parts: string[] = [];

  // ----- Bloco 1: Contexto do Negócio -----
  const c = answers.contexto as Record<string, unknown> | undefined;
  if (c && Object.keys(c).length > 0) {
    const lines: string[] = ["## Contexto do negócio"];
    if (c.ticketMedio) lines.push(`- Ticket médio: ${c.ticketMedio}`);
    if (c.ciclo) lines.push(`- Ciclo de venda: ${c.ciclo}`);
    if (c.b2bOuB2c) lines.push(`- B2B/B2C: ${c.b2bOuB2c}`);
    if (c.icp) lines.push(`- ICP (cliente ideal): ${c.icp}`);
    if (c.consultivaOuTransacional) lines.push(`- Tipo de venda: ${c.consultivaOuTransacional}`);
    if (c.maisDeUmDecisor !== undefined) lines.push(`- Mais de um decisor: ${c.maisDeUmDecisor ? "Sim" : "Não"}`);
    appendDynamicAnswers(lines, c, KNOWN_CONTEXTO);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 2: Qualificação -----
  const q = answers.qualificacao as Record<string, unknown> | undefined;
  if (q && Object.keys(q).length > 0) {
    const lines: string[] = ["## Critérios de qualificação"];
    if (q.oportunidadeQualificada) lines.push(`- Oportunidade qualificada: ${q.oportunidadeQualificada}`);
    if (q.decisorEconomico !== undefined) lines.push(`- Exige decisor econômico: ${q.decisorEconomico ? "Sim" : "Não"}`);
    if (q.levantarOrcamento !== undefined) lines.push(`- Levantar orçamento: ${q.levantarOrcamento ? "Sim" : "Não"}`);
    if (q.prazoDefinido !== undefined) lines.push(`- Prazo definido: ${q.prazoDefinido ? "Sim" : "Não"}`);
    if (Array.isArray(q.metricas) && q.metricas.length > 0) lines.push(`- Métricas a levantar: ${q.metricas.join(", ")}`);
    appendDynamicAnswers(lines, q, KNOWN_QUALIFICACAO);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 3: Diagnóstico (SPIN / dor) -----
  const d = answers.diagnostico as Record<string, unknown> | undefined;
  if (d && Object.keys(d).length > 0) {
    const lines: string[] = ["## Diagnóstico de dor (SPIN)"];
    if (d.problemaExplicito !== undefined) lines.push(`- Problema explícito: ${d.problemaExplicito ? "Obrigatório" : "Não obrigatório"}`);
    if (d.impactoFinanceiro !== undefined) lines.push(`- Impacto financeiro: ${d.impactoFinanceiro ? "Obrigatório" : "Não obrigatório"}`);
    if (d.quantificarPrejuizo !== undefined) lines.push(`- Quantificar prejuízo: ${d.quantificarPrejuizo ? "Sim" : "Não"}`);
    if (d.verbalizarNecessidade !== undefined) lines.push(`- Cliente verbalizar necessidade: ${d.verbalizarNecessidade ? "Sim" : "Não"}`);
    appendDynamicAnswers(lines, d, KNOWN_DIAGNOSTICO);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 4: Postura (Challenger / condução) -----
  const p = answers.postura as Record<string, unknown> | undefined;
  if (p && Object.keys(p).length > 0) {
    const lines: string[] = ["## Postura comercial"];
    if (p.educarCliente !== undefined) lines.push(`- Educar o cliente: ${p.educarCliente ? "Sim" : "Não"}`);
    if (p.confrontarCrencas !== undefined) lines.push(`- Pode confrontar crenças: ${p.confrontarCrencas ? "Sim" : "Não"}`);
    if (p.consultivaOuAgressiva) lines.push(`- Abordagem: ${p.consultivaOuAgressiva}`);
    if (p.controleConversa !== undefined) lines.push(`- Valoriza controle da conversa: ${p.controleConversa ? "Sim" : "Não"}`);
    appendDynamicAnswers(lines, p, KNOWN_POSTURA);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 5: Definição de sucesso -----
  const s = answers.sucesso as Record<string, unknown> | undefined;
  if (s && Object.keys(s).length > 0) {
    const lines: string[] = ["## Definição de sucesso"];
    if (s.conversaExcelente) lines.push(`- Conversa excelente: ${s.conversaExcelente}`);
    if (s.oQueReprova) lines.push(`- O que reprova: ${s.oQueReprova}`);
    if (Array.isArray(s.errosComuns) && s.errosComuns.length > 0) lines.push(`- Erros comuns a evitar: ${s.errosComuns.join(", ")}`);
    appendDynamicAnswers(lines, s, KNOWN_SUCESSO);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Instruções de scoring -----
  const scoringLines: string[] = [];
  if (s?.notaOuFeedback !== undefined) {
    scoringLines.push(
      s.notaOuFeedback
        ? "Incluir nota numérica (0-10 ou similar) na avaliação."
        : "Fornecer apenas feedback qualitativo, sem nota numérica.",
    );
  }
  if (s?.probabilidadeFechamento !== undefined) {
    scoringLines.push(
      s.probabilidadeFechamento
        ? "Incluir probabilidade de fechamento (0-100%) na avaliação."
        : "Não incluir probabilidade de fechamento na avaliação.",
    );
  }
  if (scoringLines.length > 0) {
    parts.push("## Instruções de avaliação\n" + scoringLines.join("\n"));
  }

  if (parts.length === 0) return "";
  return parts.join("\n\n");
}
