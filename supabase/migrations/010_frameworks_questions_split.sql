-- Perguntas em base universal + exclusivas por framework (remove questions_complete / questions_fast).
-- Se já aplicaste isto no Dashboard, esta migration é idempotente.

ALTER TABLE public.frameworks_questions
  ADD COLUMN IF NOT EXISTS perguntas_base_rapida jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS perguntas_base_completo jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS perguntas_exclusivas_rapido jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS perguntas_exclusivas_completo jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.frameworks_questions.perguntas_base_rapida IS 'Perguntas universais (modo rápido)';
COMMENT ON COLUMN public.frameworks_questions.perguntas_base_completo IS 'Perguntas universais (modo completo)';
COMMENT ON COLUMN public.frameworks_questions.perguntas_exclusivas_rapido IS 'Perguntas exclusivas do framework (rápido)';
COMMENT ON COLUMN public.frameworks_questions.perguntas_exclusivas_completo IS 'Perguntas exclusivas do framework (completo)';

-- Opcional: após backfill dos JSON nas colunas novas, podes remover colunas antigas:
-- ALTER TABLE public.frameworks_questions DROP COLUMN IF EXISTS questions_complete;
-- ALTER TABLE public.frameworks_questions DROP COLUMN IF EXISTS questions_fast;
