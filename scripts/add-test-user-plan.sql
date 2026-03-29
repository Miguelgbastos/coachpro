-- Adiciona plano ativo para o usuário de teste miguel-gb@hotmail.com
-- Execute no Supabase: SQL Editor → colar e rodar
--
-- Se ainda aparecer "sem plano", execute ANTES o script:
--   scripts/supabase-setup-plan-and-rpc.sql
-- (cria a função get_user_plan_and_usage que a API usa)

INSERT INTO public.user_plans (
  user_id,
  channels_limit,
  leads_per_month,
  leads_audited_this_month,
  period_start,
  period_end,
  status,
  mp_preapproval_id,
  mp_preference_id,
  updated_at
)
SELECT
  u.id,
  2,
  200,
  0,
  date_trunc('month', now())::date,
  (date_trunc('month', now()) + interval '1 month' - interval '1 day')::date,
  'active',
  'manual-test-miguel',
  NULL,
  now()
FROM auth.users u
WHERE u.email = 'miguel-gb@hotmail.com'
ON CONFLICT (user_id)
DO UPDATE SET
  channels_limit = 2,
  leads_per_month = 200,
  leads_audited_this_month = COALESCE(user_plans.leads_audited_this_month, 0),
  period_start = date_trunc('month', now())::date,
  period_end = (date_trunc('month', now()) + interval '1 month' - interval '1 day')::date,
  status = 'active',
  updated_at = now();
