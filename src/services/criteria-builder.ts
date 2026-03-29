import type { CriteriaOnboardingAnswers } from "../../components/criteria-onboarding/types";

/**
 * Monta um texto de critério a partir das respostas do onboarding (24 perguntas em 5 blocos).
 * Usado para injetar no prompt de análise da conversa.
 * Respeita q23 (nota vs feedback) e q24 (probabilidade de fechamento) para instruções de scoring.
 */
export function buildCriteriaFromAnswers(answers: CriteriaOnboardingAnswers): string {
  const parts: string[] = [];

  // ----- Bloco 1: Contexto do Negócio -----
  const c = answers.contexto;
  if (c && Object.keys(c).length > 0) {
    const lines: string[] = ["## Contexto do negócio"];
    if (c.ticketMedio) lines.push(`- Ticket médio: ${c.ticketMedio}`);
    if (c.ciclo) lines.push(`- Ciclo de venda: ${c.ciclo}`);
    if (c.b2bOuB2c) lines.push(`- B2B/B2C: ${c.b2bOuB2c}`);
    if (c.icp) lines.push(`- ICP (cliente ideal): ${c.icp}`);
    if (c.consultivaOuTransacional) lines.push(`- Tipo de venda: ${c.consultivaOuTransacional}`);
    if (c.maisDeUmDecisor !== undefined) lines.push(`- Mais de um decisor: ${c.maisDeUmDecisor ? "Sim" : "Não"}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 2: Qualificação (MEDDIC) -----
  const q = answers.qualificacao;
  if (q && Object.keys(q).length > 0) {
    const lines: string[] = ["## Critérios de qualificação (MEDDIC)"];
    if (q.oportunidadeQualificada) lines.push(`- Oportunidade qualificada: ${q.oportunidadeQualificada}`);
    if (q.decisorEconomico !== undefined) lines.push(`- Exige decisor econômico: ${q.decisorEconomico ? "Sim" : "Não"}`);
    if (q.levantarOrcamento !== undefined) lines.push(`- Levantar orçamento: ${q.levantarOrcamento ? "Sim" : "Não"}`);
    if (q.prazoDefinido !== undefined) lines.push(`- Prazo definido: ${q.prazoDefinido ? "Sim" : "Não"}`);
    if (q.metricas && q.metricas.length > 0) lines.push(`- Métricas a levantar: ${q.metricas.join(", ")}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 3: Diagnóstico (SPICED/SPIN) -----
  const d = answers.diagnostico;
  if (d && Object.keys(d).length > 0) {
    const lines: string[] = ["## Diagnóstico de dor (SPICED/SPIN)"];
    if (d.problemaExplicito !== undefined) lines.push(`- Problema explícito: ${d.problemaExplicito ? "Obrigatório" : "Não obrigatório"}`);
    if (d.impactoFinanceiro !== undefined) lines.push(`- Impacto financeiro: ${d.impactoFinanceiro ? "Obrigatório" : "Não obrigatório"}`);
    if (d.quantificarPrejuizo !== undefined) lines.push(`- Quantificar prejuízo: ${d.quantificarPrejuizo ? "Sim" : "Não"}`);
    if (d.verbalizarNecessidade !== undefined) lines.push(`- Cliente verbalizar necessidade: ${d.verbalizarNecessidade ? "Sim" : "Não"}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 4: Postura (Challenger) -----
  const p = answers.postura;
  if (p && Object.keys(p).length > 0) {
    const lines: string[] = ["## Postura comercial (Challenger)"];
    if (p.educarCliente !== undefined) lines.push(`- Educar o cliente: ${p.educarCliente ? "Sim" : "Não"}`);
    if (p.confrontarCrencas !== undefined) lines.push(`- Pode confrontar crenças: ${p.confrontarCrencas ? "Sim" : "Não"}`);
    if (p.consultivaOuAgressiva) lines.push(`- Abordagem: ${p.consultivaOuAgressiva}`);
    if (p.controleConversa !== undefined) lines.push(`- Valoriza controle da conversa: ${p.controleConversa ? "Sim" : "Não"}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Bloco 5: Definição de sucesso -----
  const s = answers.sucesso;
  if (s && Object.keys(s).length > 0) {
    const lines: string[] = ["## Definição de sucesso"];
    if (s.conversaExcelente) lines.push(`- Conversa excelente: ${s.conversaExcelente}`);
    if (s.oQueReprova) lines.push(`- O que reprova: ${s.oQueReprova}`);
    if (s.errosComuns && s.errosComuns.length > 0) lines.push(`- Erros comuns a evitar: ${s.errosComuns.join(", ")}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }

  // ----- Instruções de scoring (q23 e q24) -----
  const scoringLines: string[] = [];
  if (s?.notaOuFeedback !== undefined) {
    scoringLines.push(s.notaOuFeedback
      ? "Incluir nota numérica (0-10 ou similar) na avaliação."
      : "Fornecer apenas feedback qualitativo, sem nota numérica.");
  }
  if (s?.probabilidadeFechamento !== undefined) {
    scoringLines.push(s.probabilidadeFechamento
      ? "Incluir probabilidade de fechamento (0-100%) na avaliação."
      : "Não incluir probabilidade de fechamento na avaliação.");
  }
  if (scoringLines.length > 0) {
    parts.push("## Instruções de avaliação\n" + scoringLines.join("\n"));
  }

  if (parts.length === 0) return "";
  return parts.join("\n\n");
}
