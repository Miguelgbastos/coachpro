-- Colunas Stripe (substituição gradual do Mercado Pago). Executar no Supabase SQL Editor.

ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_stripe_subscription
  ON public.user_plans(stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS stripe_invoice_id TEXT;
