-- =====================================================
-- Plano e uso: tabela user_plans + RPCs usadas pela API
-- Execute no Supabase SQL Editor (uma vez)
-- =====================================================

-- 1) Tabela user_plans (criar só se não existir)
CREATE TABLE IF NOT EXISTS public.user_plans (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  channels_limit INT NOT NULL DEFAULT 0,
  leads_per_month INT NOT NULL DEFAULT 0,
  leads_audited_this_month INT NOT NULL DEFAULT 0,
  period_start DATE,
  period_end DATE,
  status TEXT NOT NULL DEFAULT 'active',
  mp_preapproval_id TEXT,
  mp_preference_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Colunas que podem ter sido adicionadas por outras migrações
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS mp_preapproval_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS mp_preference_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS leads_audited_this_month INT NOT NULL DEFAULT 0;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_mp_preapproval
  ON public.user_plans(mp_preapproval_id)
  WHERE mp_preapproval_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_stripe_subscription
  ON public.user_plans(stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;

-- 2) RPC que a API GET /api/me/plan chama
CREATE OR REPLACE FUNCTION public.get_user_plan_and_usage(p_user_id UUID)
RETURNS TABLE (
  channels_limit INT,
  leads_per_month INT,
  leads_audited_this_month INT,
  period_end DATE
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(up.channels_limit, 0),
    COALESCE(up.leads_per_month, 0),
    COALESCE(up.leads_audited_this_month, 0),
    up.period_end
  FROM public.user_plans up
  WHERE up.user_id = p_user_id
    AND COALESCE(up.status, 'active') = 'active'
  LIMIT 1;
$$;

-- 3) RPC que a API POST /api/usage/increment chama
CREATE OR REPLACE FUNCTION public.increment_lead_usage(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_count INT;
BEGIN
  UPDATE public.user_plans
  SET
    leads_audited_this_month = COALESCE(leads_audited_this_month, 0) + 1,
    updated_at = now()
  WHERE user_id = p_user_id
  RETURNING leads_audited_this_month INTO new_count;

  RETURN COALESCE(new_count, 0);
END;
$$;

-- Comentário: após rodar este script, execute de novo o scripts/add-test-user-plan.sql
-- para garantir que o usuário miguel-gb@hotmail.com tenha uma linha em user_plans.
