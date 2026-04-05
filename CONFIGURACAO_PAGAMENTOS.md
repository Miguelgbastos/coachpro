# Configuração do Sistema de Pagamentos - Coach Pro (Stripe)

## 1. Variáveis de ambiente do servidor

No arquivo **`server/.env`**, adicione:

```env
PORT=3001

# Supabase
SUPABASE_URL=https://uatdvshccdkmyohbfqwe.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key-aqui

# Stripe (assinaturas via Checkout)
STRIPE_SECRET_KEY=sk_live_...ou_sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...

# URL pública do app React (success/cancel do Checkout; ex.: app.*)
BASE_URL=https://app.coachpro.ia.br
```

### Onde obter as chaves

- **SUPABASE_SERVICE_ROLE_KEY**: Supabase Dashboard → Project Settings → API → `service_role` (secret)
- **STRIPE_SECRET_KEY**: [Stripe Dashboard](https://dashboard.stripe.com/apikeys) → Chaves secretas
- **STRIPE_WEBHOOK_SECRET**: Stripe Dashboard → Developers → Webhooks → endpoint → **Signing secret**

---

## 2. Migração SQL no Supabase (colunas Stripe)

Se o projeto já tem `user_plans` e `payments`, aplique **`scripts/add-stripe-columns.sql`** (ou a migração `add_stripe_columns` já aplicada via CLI/MCP):

- `user_plans`: `stripe_customer_id`, `stripe_subscription_id` + índice único
- `payments`: `stripe_subscription_id`, `stripe_invoice_id`

Para novos ambientes completos, use também **`scripts/supabase-sync-all-tables.sql`** conforme a documentação interna do repositório.

---

## 3. Webhook do Stripe

1. Acesse [Stripe Dashboard → Webhooks](https://dashboard.stripe.com/webhooks)
2. **Add endpoint**
3. **URL** (substitua pelo host real da **API** Node, não o front Vite):

   `https://<seu-backend>/api/webhooks/stripe`

   Exemplo: se a API e o front estiverem no mesmo host em produção, use a URL pública que chega ao Express na porta configurada (ex. proxy reverso em `coachpro.ia.br` apontando para o servidor).

4. Eventos a subscrever (mínimo):

   - `checkout.session.completed`
   - `invoice.paid`

5. Copie o **Signing secret** (`whsec_...`) para `STRIPE_WEBHOOK_SECRET` no `server/.env`.

> O servidor usa `express.raw()` só nesta rota para validar a assinatura do corpo — não altere isso sem atualizar o handler.

---

## 4. Reiniciar o servidor

Após configurar as variáveis de ambiente:

```bash
cd server
npm run build
# PM2/systemd: reinicie o processo do backend
```

---

## Fluxo resumido

1. **Landing (outro domínio)** → redireciona para o app em `https://app.coachpro.ia.br/?checkout=1&channels=X&leads=Y`
2. **App** → Se não logado, mostra login. Após login, chama `POST /api/checkout/create` e redireciona para a **URL do Stripe Checkout**
3. **Stripe Checkout** → Utilizador paga; assinatura mensal (BRL) com valor dinâmico (canais × R$99 + leads × R$1)
4. **Webhook** → `checkout.session.completed` → backend cria/atualiza `user_plans` e regista `payments` (plano inicial); fluxo **guest** atualiza `pending_subscriptions` até o utilizador fazer claim em `POST /api/me/claim-pending`
5. **Renovação** → `invoice.paid` com `billing_reason` de ciclo → backend estende `period_end` em `user_plans` e regista renovação em `payments`

---

## Legado Mercado Pago

Integração antiga (`MP_ACCESS_TOKEN`, `/api/webhooks/mercadopago`) foi removida do código. Linhas `mp_preapproval_id` / `mp_payment_id` podem permanecer no histórico; novas assinaturas usam colunas `stripe_*`.
