-- prompts: coluna de texto do framework + vínculo opcional; várias linhas por user (uma por framework)
-- Requer tabela public.frameworks_questions (catálogo).

ALTER TABLE public.prompts
  ADD COLUMN IF NOT EXISTS prompt_framework text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'prompts' AND column_name = 'spiced'
  ) THEN
    UPDATE public.prompts
    SET prompt_framework = COALESCE(NULLIF(trim(prompt_framework), ''), spiced, '')
    WHERE trim(COALESCE(prompt_framework, '')) = '';
  END IF;
END $$;

ALTER TABLE public.prompts
  ADD COLUMN IF NOT EXISTS framework_id uuid REFERENCES public.frameworks_questions (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_prompts_framework_id ON public.prompts (framework_id);

ALTER TABLE public.prompts DROP CONSTRAINT IF EXISTS unique_user_prompt;

CREATE UNIQUE INDEX IF NOT EXISTS prompts_user_legacy_unique
  ON public.prompts (user_id)
  WHERE framework_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS prompts_user_framework_unique
  ON public.prompts (user_id, framework_id)
  WHERE framework_id IS NOT NULL;

COMMENT ON COLUMN public.prompts.prompt_framework IS 'Texto do pilar de metodologia (ex. SPICED/MEDDIC); espelha CriteriaConfig.spiced na app.';
COMMENT ON COLUMN public.prompts.framework_id IS 'Framework de metodologia associado a esta linha de prompts.';
