-- Substitui as 11 perguntas universais legadas pelos 14 macrotemas compartilhados.
-- Idempotente: pode rodar de novo com o mesmo resultado.

BEGIN;

UPDATE public.frameworks_infos
SET perguntas_universais = $json$
[
  {
    "id": "ub_u_01",
    "type": "textLong",
    "bloco": "contexto",
    "label": "O que fez você começar a buscar uma solução para isso agora?",
    "answerKey": "contexto_inicial",
    "required": false,
    "quick": true,
    "placeholder": "Descreva o que o vendedor deve identificar ou perguntar neste ponto"
  },
  {
    "id": "ub_u_02",
    "type": "textLong",
    "bloco": "diagnostico",
    "label": "Qual é o maior incômodo ou dificuldade que você enfrenta hoje?",
    "answerKey": "dor_real",
    "required": false,
    "quick": true,
    "placeholder": "Descreva como validar a dor real do lead na conversa"
  },
  {
    "id": "ub_u_03",
    "type": "textLong",
    "bloco": "diagnostico",
    "label": "O que você acredita que está causando esse problema?",
    "answerKey": "profundidade_diagnostico",
    "required": false,
    "placeholder": "Descreva o nível de profundidade esperado no diagnóstico"
  },
  {
    "id": "ub_u_04",
    "type": "textLong",
    "bloco": "diagnostico",
    "label": "Como isso impacta sua rotina, resultados ou objetivos hoje?",
    "answerKey": "impacto_implicacao",
    "required": false,
    "placeholder": "Descreva como o vendedor deve explorar impacto e implicação"
  },
  {
    "id": "ub_u_05",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "O que torna importante resolver isso neste momento?",
    "answerKey": "urgencia_timing",
    "required": false,
    "placeholder": "Descreva sinais de urgência e timing na conversa"
  },
  {
    "id": "ub_u_06",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "Você está apenas pesquisando ou pretende realmente resolver isso?",
    "answerKey": "intencao_compra",
    "required": false,
    "placeholder": "Descreva como distinguir curiosidade de intenção real de compra"
  },
  {
    "id": "ub_u_07",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "Existe um valor que você considera viável investir nisso?",
    "answerKey": "budget_capacidade_financeira",
    "required": false,
    "placeholder": "Descreva como abordar budget e capacidade financeira"
  },
  {
    "id": "ub_u_08",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "Além de você, mais alguém participa dessa decisão?",
    "answerKey": "autoridade_decisor",
    "required": false,
    "placeholder": "Descreva como mapear autoridade e outros decisores"
  },
  {
    "id": "ub_u_09",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "Como você normalmente decide quando vai contratar ou comprar algo assim?",
    "answerKey": "processo_decisao",
    "required": false,
    "placeholder": "Descreva o processo de decisão esperado do lead"
  },
  {
    "id": "ub_u_10",
    "type": "textLong",
    "bloco": "qualificacao",
    "label": "O que mais pesa para você na hora de escolher uma solução?",
    "answerKey": "criterios_decisao",
    "required": false,
    "placeholder": "Descreva os critérios de decisão que devem ser levantados"
  },
  {
    "id": "ub_u_11",
    "type": "textLong",
    "bloco": "postura",
    "label": "O quanto você já entende sobre esse tipo de solução?",
    "answerKey": "educacao_lead",
    "required": false,
    "placeholder": "Descreva como educar o lead conforme o nível de entendimento"
  },
  {
    "id": "ub_u_12",
    "type": "textLong",
    "bloco": "postura",
    "label": "Existe algo específico da sua realidade que precisa ser considerado?",
    "answerKey": "personalizacao_abordagem",
    "required": false,
    "placeholder": "Descreva como personalizar a abordagem à realidade do lead"
  },
  {
    "id": "ub_u_13",
    "type": "textLong",
    "bloco": "postura",
    "label": "Qual seria o melhor resultado possível para você nessa conversa?",
    "answerKey": "controle_conversa",
    "required": false,
    "placeholder": "Descreva o resultado ideal que a conversa deve gerar"
  },
  {
    "id": "ub_u_14",
    "type": "textLong",
    "bloco": "sucesso",
    "label": "O que faz você perder confiança durante uma negociação?",
    "answerKey": "erros_que_derrubam_conversao",
    "required": false,
    "placeholder": "Descreva erros ou comportamentos que derrubam a confiança do lead"
  }
]
$json$::jsonb,
updated_at = NOW();

COMMIT;
