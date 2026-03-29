-- Tabela para assinaturas pendentes (pagamento antes do cadastro)
-- Execute no Supabase SQL Editor

CREATE TABLE IF NOT EXISTS pending_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  preapproval_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  channels_limit INT NOT NULL,
  leads_per_month INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'authorized', 'completed')),
  created_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pending_subscriptions_email 
ON pending_subscriptions(email) WHERE status = 'authorized';

CREATE INDEX IF NOT EXISTS idx_pending_subscriptions_preapproval 
ON pending_subscriptions(preapproval_id);
