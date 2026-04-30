# Alterações — Contagem por análise (CoachPro)

Este documento descreve as alterações aplicadas no repositório para que o consumo do plano seja **por análise executada** (e não por lead auditado), usando o saldo direto em `user_plans.current_usages`.

## Objetivo

- **1 análise executada = 1 crédito consumido**
- Consumo contabiliza tanto análises feitas pelo **app** quanto pelo **Kommo** (quando o endpoint recebe `user_id/workspace_id`).
- Persistir histórico de consumo em **eventos** e fazer a contabilização oficial diretamente em `user_plans`.

## Estrutura de dados (Supabase)

- **`public.user_plans`**
  - `channels_limit`
  - `analyses_per_month`
  - `analyses_used_this_month`
  - `current_usages` (**saldo disponível**; decrementa 1 por análise)
- **`public.usage_events`**
  - trilha auditável: 1 linha por análise cobrada
  - inclui `source`, `occurred_at`, `idempotency_key` e `metadata`

## Backend (Express)

### Novo serviço: `server/src/usage-service.ts`

- `getPlanAndUsage(userId)`
  - lê `user_plans`
  - inicializa `current_usages` quando nulo
  - retorna `currentUsages` para o frontend
- `incrementAnalysisUsage({ userId, source, idempotencyKey, metadata, ... })`
  - registra evento em `usage_events`
  - decrementa `user_plans.current_usages` em 1 (controle otimista para concorrência)
  - incrementa `user_plans.analyses_used_this_month`

### Rotas atualizadas: `server/src/subscription-routes.ts`

- `GET /api/me/plan`
  - agora retorna:
    - `channelsLimit`
    - `analysesPerMonth`
    - `analysesUsedThisMonth`
    - `currentUsages`
    - `periodEnd`
    - `hasPlan`
- `POST /api/usage/increment`
  - agora incrementa **por análise**, gravando evento e agregando no mês.

### Stripe (assinatura)

- `server/src/subscription-service.ts`
  - checkout passa a trabalhar com `analysesPerMonth`
  - `upsertUserPlanFromSubscription(...)` grava `analyses_per_month`
  - `parseExternalRef(...)` ajustado para `analysesPerMonth`
- `server/src/stripe-webhook.ts`
  - no `checkout.session.completed`, grava plano usando `analysesPerMonth`

### Kommo Widget

- `server/src/index.ts` (`POST /api/kommo/widget/analyze`)
  - após gerar a análise e criar nota no Kommo, tenta contabilizar uso **se** o payload incluir:
    - `user_id` **ou** `workspace_id`
  - o consumo é registrado com `source: "kommo_widget"`
  - o ID numérico do lead do Kommo é guardado em `metadata.kommo_lead_id` (pois `usage_events.lead_id` é UUID no schema).

## Frontend (React)

### Plano/uso

- `src/services/plan-api.ts`
  - `UserPlan` agora usa:
    - `analysesPerMonth`
    - `analysesUsedThisMonth`
    - `currentUsages`
  - `incrementAnalysisUsage(params)` (antes `incrementLeadUsage`)

- `src/hooks/usePlan.ts`
  - `canAnalyze` agora compara `currentUsages > 0`

### Consumo por ação

- `components/chat-window/ChatWindow.tsx`
  - ao executar análise **clássica**: incrementa com `source: "app_classic"`
  - ao executar **heatmap**: incrementa com `source: "app_heatmap"`
  - ambos com `idempotencyKey` para evitar dupla cobrança.

### UI/labels

- `components/settings/SettingsPanel.tsx` e `pages/credits/CreditsPage.tsx`
  - textos e métricas exibidas agora são de **análises** (mês).

### Checkout via URL

- `App.tsx`
  - checkout por query params agora aceita `analyses` (mantém fallback para `leads`):
    - `/?checkout=1&channels=3&analyses=200`

## Observações / próximos passos

- Para o Kommo widget debitar corretamente por cliente, o widget precisa enviar `user_id`/`workspace_id` (e idealmente um `idempotency_key`).
- Se quiser relatórios detalhados, `usage_events` permite dashboards por `source`, por período e por usuário.

