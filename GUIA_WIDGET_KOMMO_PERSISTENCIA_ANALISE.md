# Guia — Persistir análise do Widget Kommo no App

Este documento descreve as alterações necessárias para que uma análise executada no CRM (Widget/Indigat) seja salva no banco e apareça no app ao abrir o mesmo lead.

## Problema atual

Hoje o fluxo do widget:

1. chama `POST /api/kommo/widget/analyze`,
2. recebe a análise,
3. publica nota no Kommo,
4. contabiliza uso.

Mas **não persiste a análise em `conversation_analyses`** ligada a uma conversa `kommo-<lead_id>`.  
Resultado: a análise não aparece no histórico do app ao abrir o lead.

## Objetivo

Garantir que cada análise feita no widget:

- crie/atualize a conversa do lead Kommo em `conversations`;
- grave a análise em `conversation_analyses`;
- fique visível no app no `analysisHistory` da sessão `kommo-<lead_id>`.

## Endpoint usado pelo Widget

- URL: `https://app.coachpro.ia.br/api/kommo/widget/analyze`
- Método: `POST`
- Header recomendado: `Authorization: Bearer <KOMMO_WIDGET_API_KEY>` (ou `x-coachpro-key`).

## Rotas do backend (produção) e formato esperado

Base em produção: `https://app.coachpro.ia.br`

### 1) `POST /api/kommo/widget/analyze` (rota principal do Widget)

- **Objetivo:** executar análise do histórico do lead e (após ajuste) persistir em `conversations` + `conversation_analyses`.
- **Auth:** `Authorization: Bearer <KOMMO_WIDGET_API_KEY>` ou `x-coachpro-key`.
- **Request (JSON):**

```json
{
  "user_id": "UUID_DO_USUARIO",
  "lead_id": 123456,
  "historico_bruto": "texto completo do histórico",
  "idempotency_key": "kommo:123456:2026-05-02T18:30:00.000Z",
  "lead_name": "Nome do lead"
}
```

- **Response atual (200):**
  - `output`
  - `lead_id`
  - `note_posted`
  - `note_details`
  - `fallback_used`
  - `fallback_reason`
  - `analyses_used_this_month`
  - `usage_tracking_error`
- **Response esperada após ajuste de persistência (200):**
  - todos os campos acima, mais:
  - `conversation_id`
  - `analysis_id`
  - `analysis_saved: true`

### 2) `POST /api/webhooks/kommo/:secret` (entrada de eventos Kommo)

- **Objetivo:** registrar payload bruto em `webhooks_events` (já persiste eventos do CRM).
- **Auth:** via `:secret` na URL.
- **Request:** payload bruto do Kommo (JSON).
- **Persistência atual:** tabela `webhooks_events`.
- **Uso no app:** construir sessões `kommo-<lead_id>` a partir do evento.
- **Importante:** esta rota **não grava** `conversation_analyses` hoje; ela só registra evento.

### 3) `POST /api/usage/increment` (controle de consumo)

- **Objetivo:** contabilizar 1 análise no plano do usuário.
- **Auth:** JWT do usuário (rota autenticada do app).
- **Request (JSON) típico:**

```json
{
  "source": "kommo_widget",
  "idempotencyKey": "kommo:123456:2026-05-02T18:30:00.000Z",
  "instanceId": "kommo",
  "metadata": { "kommo_lead_id": 123456 }
}
```

- **Persistência atual:** `usage_events` e atualização de `user_plans.current_usages`.
- **Importante:** não salva análise da conversa; apenas consumo.

### 4) `POST /api/kommo/leads/:leadId/notes` (publicar nota no Kommo)

- **Objetivo:** enviar texto de análise como nota no lead do Kommo.
- **Request (JSON):**

```json
{
  "note_text": "texto formatado da análise"
}
```

- **Resposta:** status de sucesso/erro da publicação.
- **Importante:** esta rota não persiste `conversation_analyses`; somente integra com o Kommo.

## Payload mínimo do Widget (obrigatório)

O widget deve enviar estes campos em toda análise:

```json
{
  "user_id": "UUID_DO_USUARIO_DONO_DA_CONTA_NO_APP",
  "lead_id": 123456,
  "historico_bruto": "transcrição completa da conversa",
  "idempotency_key": "kommo:123456:2026-05-02T18:30:00.000Z"
}
```

Campos recomendados:

```json
{
  "lead_name": "Nome do lead",
  "analysis_triggered_at": "2026-05-02T18:30:00.000Z"
}
```

## Mudanças necessárias no backend (referência para quem implementar)

No handler de `POST /api/kommo/widget/analyze`, após gerar `analysis.output`, executar:

1. **Resolver usuário**
   - usar `user_id` (ou fallback `workspace_id`) do payload.
   - sem usuário válido, retornar erro 400/422 para evitar análise "solta".

2. **Upsert de conversa em `conversations`**
   - `user_id`: UUID do payload
   - `instance_id`: `"kommo"`
   - `contact_jid`: `"kommo:<lead_id>"`
   - `contact_name`: `lead_name` ou `Lead <lead_id>`
   - `last_message`: resumo curto ou último trecho de `historico_bruto`
   - `last_message_timestamp`: timestamp atual (ms)
   - conflito: `(user_id, instance_id, contact_jid)`

3. **Inserir análise em `conversation_analyses`**
   - `conversation_id`: id da conversa acima
   - `user_id`
   - `payload`: no formato que o frontend já lê

4. **Idempotência**
   - garantir que a mesma `idempotency_key` não gere dupla gravação.
   - pode ser por tabela auxiliar de eventos ou por deduplicação antes do insert.

5. **Resposta da API**
   - retornar `conversation_id` e `analysis_id` (além de `output`) para rastreabilidade.

## Formato de payload em `conversation_analyses` (compatível com app)

O frontend espera objeto no formato abaixo dentro de `conversation_analyses.payload`:

```json
{
  "id": "uuid-ou-id-unico",
  "timestamp": "02/05/2026 15:30:00",
  "promptUsed": "Análise Kommo Widget",
  "result": {
    "score": 0,
    "strengths": [],
    "improvements": [],
    "coachingTips": ""
  }
}
```

Como a saída do Kommo é diferente (ex.: `perfil_disc`, `bant`, `erros_conversao`, `proxima_acao`), mapear para o formato acima:

- `score`: pode ser calculado por regra simples (ou `0` inicialmente);
- `strengths`: extrair pontos positivos da análise;
- `improvements`: mapear `erros_conversao`/riscos;
- `coachingTips`: concatenar recomendações + `proxima_acao`;
- `promptUsed`: string fixa, ex. `"Análise Kommo Widget"`.

## Tabelas envolvidas

- `conversations` (garantir sessão do lead)
- `conversation_analyses` (histórico de análises visível no app)
- `usage_events` / `user_plans.current_usages` (já existente para cobrança por análise)

## Checklist de validação (fim a fim)

1. Executar análise no widget para um lead `X`.
2. Confirmar `POST /api/kommo/widget/analyze` com status 200.
3. Verificar no banco:
   - existe linha em `conversations` com `instance_id='kommo'` e `contact_jid='kommo:X'`;
   - existe nova linha em `conversation_analyses` ligada ao `conversation_id` correto.
4. Abrir o app e entrar no lead `X`.
5. Confirmar que a análise aparece em `analysisHistory`.
6. Repetir o mesmo request com a mesma `idempotency_key` e validar que não duplica.

## Observações importantes para o Widget (Indigat)

- O ponto crítico é enviar `user_id` correto da conta no app. Sem isso, não há como vincular a análise ao workspace correto.
- `lead_id` deve ser estável e sempre presente.
- `idempotency_key` deve ser única por execução para evitar registros duplicados em reenvios/retries.

## Autenticação do Widget por e-mail e senha (modelo desejado)

Modelo definido: o widget deve ser apenas um cliente do backend já existente, autenticando com **Supabase Auth (email + senha)**.

### Resultado esperado desse modelo

- O widget **não envia `user_id` manualmente**.
- O widget faz login no Supabase e recebe `access_token` (JWT).
- O widget chama as rotas do backend com `Authorization: Bearer <JWT>`.
- O backend extrai `user_id` do token e persiste a análise para o usuário certo.

### Rotas do backend necessárias para esse fluxo

#### 1) Login no Supabase (feito no cliente/widget)

Não é rota do seu backend Express; é chamada ao Supabase Auth:

- `supabase.auth.signInWithPassword({ email, password })`

Saída esperada:

- `session.access_token`
- `session.refresh_token`
- `user.id` (interno do Supabase/Auth)

#### 2) `POST /api/kommo/widget/analyze` (sua API principal)

- **Auth de entrada (novo padrão):**
  - `Authorization: Bearer <SUPABASE_JWT>`
- **Comportamento no backend:**
  - validar JWT com middleware (mesmo padrão de `requireAuth`);
  - usar `req.userId` em vez de confiar em `user_id` no body;
  - executar análise;
  - persistir em `conversations` + `conversation_analyses`.

#### 3) `POST /api/usage/increment` (opcional, se desacoplar consumo)

- também com `Authorization: Bearer <SUPABASE_JWT>`.
- consumo vinculado ao mesmo usuário autenticado.

### Request recomendado do Widget para `/api/kommo/widget/analyze`

Com autenticação por JWT, o body mínimo fica:

```json
{
  "lead_id": 123456,
  "historico_bruto": "transcrição completa da conversa",
  "idempotency_key": "kommo:123456:2026-05-02T18:30:00.000Z",
  "lead_name": "Nome do lead"
}
```

`user_id` pode ficar apenas como fallback legado (não obrigatório no modo novo).

### Exemplo de implementação no Widget (cliente)

```ts
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// 1) Login com email/senha
const { data, error } = await supabase.auth.signInWithPassword({
  email,
  password,
});
if (error) throw error;

const token = data.session?.access_token;
if (!token) throw new Error("Token ausente");

// 2) Chamada da análise no backend da aplicação
const res = await fetch("https://app.coachpro.ia.br/api/kommo/widget/analyze", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`,
  },
  body: JSON.stringify({
    lead_id,
    historico_bruto,
    idempotency_key,
    lead_name,
  }),
});
```

### Infos críticas de backend para esse modelo funcionar

1. A rota `/api/kommo/widget/analyze` precisa aceitar JWT Supabase (não só `KOMMO_WIDGET_API_KEY`).
2. O backend deve ler `user_id` do token autenticado.
3. Persistência obrigatória na mesma execução:
   - upsert em `conversations` (`instance_id = "kommo"`, `contact_jid = "kommo:<lead_id>"`);
   - insert em `conversation_analyses`.
4. Resposta da rota deve retornar `conversation_id`, `analysis_id` e `analysis_saved`.

### Segurança no widget (obrigatório)

- Usar apenas `SUPABASE_URL` + `SUPABASE_ANON_KEY`.
- Nunca expor `SUPABASE_SERVICE_ROLE_KEY`.
- Guardar sessão em memória/local storage com cuidado e implementar logout.
- Manter `idempotency_key` para evitar duplicidade em retries.

### Compatibilidade (legado)

Se quiser transição gradual:

- manter suporte à `KOMMO_WIDGET_API_KEY` por um período;
- priorizar JWT quando `Authorization: Bearer <token>` estiver presente.
