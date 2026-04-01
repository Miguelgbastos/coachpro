# Configuração do Sistema de Pagamentos - Coach Pro

## 1. Variáveis de ambiente do servidor

No arquivo **`server/.env`**, adicione:

```env
PORT=3001

# Supabase
SUPABASE_URL=https://uatdvshccdkmyohbfqwe.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key-aqui

# Mercado Pago
MP_ACCESS_TOKEN=APP_USR-seu-access-token-aqui

# URL base do site
BASE_URL=https://coachpro.ia.br
```

### Onde obter as chaves

- **SUPABASE_SERVICE_ROLE_KEY**: Supabase Dashboard → Project Settings → API → `service_role` (secret)
- **MP_ACCESS_TOKEN**: [Mercado Pago Developers](https://www.mercadopago.com.br/developers) → Sua aplicação → Credenciais de produção

---

## 2. Migração SQL no Supabase

Execute o arquivo **`supabase-migration-subscription.sql`** no Supabase SQL Editor:

```sql
ALTER TABLE user_plans 
ADD COLUMN IF NOT EXISTS mp_preapproval_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_mp_preapproval 
ON user_plans(mp_preapproval_id) 
WHERE mp_preapproval_id IS NOT NULL;
```

---

## 3. Webhook do Mercado Pago

1. Acesse [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app)
2. Selecione sua aplicação
3. Vá em **Webhooks** (ou Notificações)
4. Adicione a URL de produção: `https://coachpro.ia.br/api/webhooks/mercadopago`
5. Marque os eventos:
   - **Planos e Assinaturas** → `subscription_preapproval`
   - **Planos e Assinaturas** → `subscription_authorized_payment`

---

## 4. Reiniciar o servidor

Após configurar as variáveis de ambiente:

```bash
cd /var/www/coach-pro-ai/server
npm run build
# Se usar PM2 ou systemd, reinicie o serviço
```

---

## Fluxo resumido

1. **Landing (outro domínio)** → redireciona para o app em `https://app.coachpro.ia.br/?checkout=1&channels=X&leads=Y`
2. **App** → Se não logado, mostra login. Após login, chama API de checkout e redireciona para Mercado Pago
3. **Mercado Pago** → Usuário paga e autoriza recorrência mensal
4. **Webhook** → MP notifica → backend cria/atualiza `user_plans` e `payments`
5. **Renovação** → Todo mês o MP cobra automaticamente → webhook `subscription_authorized_payment` → backend estende o período do plano
