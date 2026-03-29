-- Migração: adicionar coluna mp_preapproval_id para assinaturas recorrentes
-- Execute no Supabase SQL Editor se ainda não tiver esta coluna

ALTER TABLE user_plans 
ADD COLUMN IF NOT EXISTS mp_preapproval_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_mp_preapproval 
ON user_plans(mp_preapproval_id) 
WHERE mp_preapproval_id IS NOT NULL;
