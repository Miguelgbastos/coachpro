---
name: Playbook híbrido Coach Pro
overview: Refatorar onboarding, catálogo de perguntas, derivação de regras e análise de conversas para um modelo normalizado no Supabase (frameworks, grupos, perguntas, respostas, regras, playbooks), com `workspace_id` alinhado ao utilizador atual e suporte a `instance_id` onde já existe hoje; migrar dados legados de `frameworks_questions` + `criteria_answers`; expor API no Express e alterar o frontend + `geminiService` para usar o playbook compilado em vez do texto bruto do questionário.
todos:
  - id: sql-migration
    content: "Criar migração Supabase: tabelas playbook + RLS + triggers + ALTER conversation_analyses + índices"
    status: pending
  - id: seed-catalog
    content: Seed frameworks, question_groups (14 universais + exclusivos SPIN/BANT/MEDDIC/CHALLENGER/DISC) e configuration_questions
    status: pending
  - id: backfill
    content: Script backfill criteria_answers/frameworks_questions → novo modelo + playbook inicial
    status: pending
  - id: server-playbook
    content: Implementar playbook-routes + services (answers, selections, derive, compile, getActive) no Express
    status: pending
  - id: frontend-wizard
    content: Novo wizard 5 etapas + playbook-api client + integração Ajustes
    status: pending
  - id: analysis-integration
    content: "ChatWindow + geminiService: priorizar compiled_prompt; persistir playbook_id em analyses"
    status: pending
isProject: false
---

# Plano: arquitetura híbrida (perguntas universais + exclusivas → regras → playbook → análise)

## Estado atual (referência)

- **Catálogo:** [`frameworks_questions`](supabase/migrations/010_frameworks_questions_split.sql) — uma linha por metodologia com quatro colunas JSON (`perguntas_base_*`, `perguntas_exclusivas_*`). Leitura em [`src/services/framework-service.ts`](src/services/framework-service.ts).
- **Respostas onboarding:** [`criteria_answers`](supabase/migrations/001_criteria_answers.sql) — `answers` JSON em 5 blocos (`contexto`, `qualificacao`, …), `onboarding_mode`, `framework_id` → FK antiga para `frameworks_questions.id`. Upsert/get em [`src/services/supabase-persistence.ts`](src/services/supabase-persistence.ts) com **`(user_id, instance_id)`** (global = `instance_id` null).
- **Critérios na UI / prompts:** tabela `prompts` + [`src/services/prompt-service.ts`](src/services/prompt-service.ts); `framework_id` ainda referencia `frameworks_questions.id` ([`009_prompts_prompt_framework_framework_id.sql`](supabase/migrations/009_prompts_prompt_framework_framework_id.sql)).
- **Análise de conversa:** no cliente, [`geminiService.ts`](geminiService.ts) `analyzeConversationWithHeatmap`; [`components/chat-window/ChatWindow.tsx`](components/chat-window/ChatWindow.tsx) monta `criteriaTextOverride` com [`buildCriteriaFromAnswers`](src/services/criteria-builder.ts) a partir de `criteria_answers` — **isto é o “anti-pattern” conceitual** que vamos substituir pelo **texto do playbook** quando existir.
- **Persistência de resultados:** [`conversation_analyses`](scripts/supabase-sync-all-tables.sql) — `payload` JSON; sem `playbook_id`.

## Decisão de modelagem: `workspace_id` e `instance_id`

- **`workspace_id`:** na v1, **UUID do tenant = `auth.users.id`** (sem nova tabela `workspaces`), para alinhar com RLS existente (`auth.uid() = user_id`) e com o teu pedido de coluna `workspace_id`. Todas as novas policies usarão `auth.uid() = workspace_id`.
- **`instance_id`:** replicar o padrão atual: **`text NOT NULL DEFAULT ''`** nas tabelas que precisam de critério global vs por instância WhatsApp (evita ambiguidade de UNIQUE com `NULL`). Valor `''` = critério global (equivalente a `instance_id IS NULL` hoje).

## 1) SQL: novas tabelas + índices + RLS + triggers

Criar ficheiro de migração única em [`supabase/migrations/`](supabase/migrations/) (ex.: `0xx_playbook_architecture.sql`) contendo:

- Tabelas pedidas, com os **FKs ajustados** onde faz sentido:
  - `frameworks` (codes: `spin`, `bant`, `meddic`, `challenger`, `disc`).
  - `question_groups` (`is_shared`, `framework_id` nullable, `key` único).
  - `configuration_questions` (FK `question_group_id`; `framework_id` nullable para perguntas só do grupo exclusivo; `macrotheme`, `response_type`, `metadata`).
  - `customer_framework_selections` (**`workspace_id`** + **`instance_id`** default `''` + `framework_id`, **UNIQUE (workspace_id, instance_id, framework_id)**) para multi-framework por workspace/instância.
  - `customer_question_answers` — **UNIQUE (workspace_id, instance_id, question_id)**; RLS `auth.uid() = workspace_id`.
  - `derived_analysis_rules` — índices `(workspace_id, instance_id)`, `(source_question_id)`, `(is_active)`; FK para answers; tratamento de **recompilação**: ao atualizar resposta, incrementar `version` em answers e **desativar ou apagar regras antigas** por `source_question_id` antes de inserir novas (lógica no serviço).
  - `analysis_playbooks` — **UNIQUE (workspace_id, instance_id, version)** ou política “uma linha ativa”: `is_active` + índice parcial único `WHERE is_active`; campos `compiled_rules`, `compiled_prompt`, `prompt_context`.
- **`conversation_analyses`**: `ALTER TABLE` — adicionar `playbook_id` (FK `SET NULL`), `framework_snapshot` JSONB, `rules_snapshot` JSONB; índice em `playbook_id` se útil.
- **Triggers `updated_at`**: reutilizar [`set_updated_at`](supabase/migrations/001_criteria_answers.sql) nas tabelas com `updated_at`.
- **Compatibilidade legado:**
  - Manter `frameworks_questions` e `criteria_answers` **sem apagar** na v1.
  - Adicionar coluna opcional em `frameworks`: `legacy_catalog_row_id uuid` (referência à linha antiga em `frameworks_questions`) **ou** tabela de mapeamento — facilita backfill e debug.
  - Adicionar coluna `new_framework_id uuid` em `frameworks_questions` (opcional) apenas se for preciso para JOIN durante transição.

## 2) Seeds

- Novo ficheiro SQL (ex. [`supabase/seed_playbook_catalog.sql`](supabase/seed_playbook_catalog.sql)) ou secção na mesma migração **após** `CREATE TABLE`:
  - Inserir os **5 frameworks**.
  - Inserir **14 `question_groups` universais** com `key` = macrotemas (`contexto_inicial`, …, `erros_que_derrubam_conversao`), `is_shared = true`, `framework_id` null.
  - Inserir **grupos exclusivos** por framework (chaves listadas no teu enunciado).
  - Inserir `configuration_questions` com **texto** das perguntas (universais + exemplos por macrotema; exclusivas por grupo), `macrotheme` preenchido, `response_type` principalmente `long_text`, `sort_order`, `metadata` mínimo (ex.: `{"legacy_bloco":"contexto"}` apenas onde ajude migração).
- Tamanho do seed será grande; gerar via script ou blocos `INSERT` concatenados — objetivo é cobrir **todos** os grupos pedidos, ainda que some perguntas sejam “modelo” a refinar depois.

## 3) Backfill (migração de dados)

- Script SQL ou **Edge Function / one-off TS** documentado:
  - Para cada `criteria_answers` existente: ler `framework_id` antigo → mapear para `frameworks.code` / `frameworks.id` novo via tabela de correspondência (extrair `code` da linha `frameworks_questions`).
  - Inserir linhas em `customer_framework_selections` (hoje só um framework; no futuro vários).
  - **Extrair pares (pergunta/resposta)** do JSON antigo: usar `framework-service` + JSON em `frameworks_questions` para obter `QuestionDefinition[]` (id, label, bloco, answerKey) e mapear para `configuration_questions.key` estável (**convencionar `key` = `${group_key}.${answerKey}` ou hash**) inserido no seed; respostas em `customer_question_answers`.
  - Se não houver correspondência exata, guardar resíduo em `answer_json` + `answer_normalized` vazio e marcar `metadata.migrated_from = 'criteria_answers'` para revisão manual.
  - Gerar **primeira versão** de `analysis_playbooks`: `compiled_prompt` pode ser o output atual de `buildCriteriaFromAnswers` **uma vez**, para não regressar utilizadores — depois substituir por compilação nova quando recompilarem.

## 4) Backend (Express)

Localizar integração em [`server/src/index.ts`](server/src/index.ts) / [`server/src/auth-middleware.ts`](server/src/auth-middleware.ts).

- Novo router [`server/src/playbook-routes.ts`](server/src/playbook-routes.ts) (ou domínio separado `playbook/`) com `requireAuth` e **`workspaceId === req.userId`** (e validação de `instanceId` no body/query).
- Endpoints REST alinhados aos use cases (tipagem TS + validação Zod recomendada):
  - `GET /api/playbook/questions/shared`
  - `GET /api/playbook/questions/framework?codes=spin,disc` (ou POST com array)
  - `PUT /api/playbook/answers` — body: `{ instanceId?, answers: [{ questionId, answerText?, answerJson? }] }` (idempotente por UPSERT)
  - `PUT /api/playbook/frameworks` — `{ instanceId?, frameworkIds: uuid[] }` (replace ou diff documentado)
  - `POST /api/playbook/derive-rules` — `{ instanceId? }` → chama serviço
  - `POST /api/playbook/compile` — `{ instanceId?, title? }` → nova versão playbook, desativa anterior
  - `GET /api/playbook/active` — último `is_active`
- Nova camada [`server/src/playbook/`](server/src/playbook/) (sugerido):
  - `playbook.repository.ts` (Supabase service role **somente** no servidor; sempre filtrar por `workspace_id` do JWT)
  - `playbook.service.ts` — funções espelhando os 7 métodos pedidos
  - `rule-derivation.ts` — **v1 determinística**: templates por `macrotheme` / `rule_type` em `configuration_questions.metadata` ou tabela auxiliar `rule_templates` (opcional); **v2** opcional chamada Gemini no servidor se existir env `GEMINI_API_KEY`
  - `playbook-compiler.ts` — monta JSON `{ workspace_id, frameworks, shared_answers, framework_answers, derived_rules, compiled_prompt_sections, compiled_prompt }` e texto final com instruções que pediste (evidências, scores por macrotema, aderência, próximos passos)

**Idempotência:** `compile` cria `version = max+1`; `derive-rules` remove/desativa regras anteriores ligadas às respostas alteradas (ou por `batch_id` em metadata).

## 5) Frontend

- Novos tipos em [`src/types/playbook.ts`](src/types/playbook.ts) (ou pasta `src/domain/playbook/`).
- Cliente HTTP para API: [`src/services/playbook-api.ts`](src/services/playbook-api.ts) usando `VITE_API_URL` + Bearer (igual [`src/services/plan-api.ts`](src/services/plan-api.ts)).
- Refatorar fluxo de onboarding:
  - Substituir ou envolver [`CriteriaOnboardingWizard`](components/criteria-onboarding/CriteriaOnboardingWizard.tsx) por **wizard de 5 etapas** (frameworks multi → shared → exclusive → revisão → gerar playbook), com componentes reutilizáveis **`QuestionGroupSection`**, **`ConfigurationQuestionField`**.
  - Entrada provável em [`components/criteria-onboarding/CriteriaOnboardingChoice.tsx`](components/criteria-onboarding/CriteriaOnboardingChoice.tsx) / [`components/criteria-config/CriteriaConfig.tsx`](components/criteria-config/CriteriaConfig.tsx) — manter rotas/entrada atuais para não quebrar navegação.
- Estados: loading / empty / erro (Tailwind, padrão existente).

## 6) Análise de conversas (fim-a-fim)

- Alterar [`ChatWindow.tsx`](components/chat-window/ChatWindow.tsx) (e qualquer outro chamador):
  1. Tentar `GET /api/playbook/active?instanceId=...`.
  2. Se existir, passar **`compiled_prompt`** para `analyzeConversationWithHeatmap` como **único gabarito principal** (novo parâmetro dedicado `playbookPrompt` ou reutilizar `criteriaTextOverride` **só** com texto do playbook — documentar).
  3. Se não existir, **fallback** para fluxo legado (`buildCriteriaFromAnswers`) para não cortar utilizadores não migrados.
- Opcional: estender assinatura em [`geminiService.ts`](geminiService.ts) para aceitar secções estruturadas (`compiled_prompt_sections`) e montar o master prompt por blocos.
- Ao gravar análise em [`supabase-persistence.ts`](src/services/supabase-persistence.ts), preencher **`playbook_id`** + snapshots (frameworks + ids de regras ou subset do JSON compilado).

## 7) `prompts` e `CriteriaConfig`

- Curto prazo: após `compile`, **atualizar ou criar** linha em `prompts` com `generated_prompt = compiled_prompt` e mapear os 5 pilares para **resumo** ou cópia de secções — para não quebrar UI que ainda lê `CriteriaConfig` em cache local.
- Médio prazo: UI de ajustes passa a mostrar “Playbook sincronizado em …” em vez de editar pilares crus (fora do âmbito mínimo se o compilador já substitui o essencial).

## 8) Testes e verificação manual

- `npm run build` no [`server/`](server/) e no root (Vite).
- Cenários: utilizador novo (só playbook), utilizador legado (backfill), heatmap com e sem playbook, multi-framework (perguntas exclusivas unidas), recompile após edição de resposta.

## Riscos / atenção manual

- **Volume do seed + revisão de copy** das perguntas exclusivas (especialmente DISC).
- **Mapeamento legado** `frameworks_questions.id` → novo `frameworks.id` se os `code` atuais não forem exatamente os cinco pedidos (normalizar na migração).
- **UNIQUE com instância:** usar `''` para global explicitamente.
- **Análise só no cliente:** chave Gemini continua no browser a menos que movas análise para o servidor (não obrigatório para cumprir “usar playbook”).

```mermaid
flowchart LR
  subgraph config [Configuracao]
    F[frameworks]
    QG[question_groups]
    CQ[configuration_questions]
    CFS[customer_framework_selections]
    CQA[customer_question_answers]
  end
  subgraph derive [Derivacao]
    DAR[derived_analysis_rules]
  end
  subgraph out [Saida]
    AP[analysis_playbooks]
    GEM[geminiService analyze]
    CA[conversation_analyses]
  end
  F --> QG
  QG --> CQ
  F --> CFS
  CQ --> CQA
  CQA --> DAR
  CFS --> AP
  CQ --> AP
  DAR --> AP
  AP --> GEM
  GEM --> CA
  AP --> CA
```
