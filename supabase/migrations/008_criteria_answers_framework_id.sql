-- Liga respostas do onboarding ao framework escolhido (frameworks_questions.id)
ALTER TABLE public.criteria_answers
  ADD COLUMN IF NOT EXISTS framework_id uuid REFERENCES public.frameworks_questions (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_criteria_answers_framework_id ON public.criteria_answers (framework_id);

COMMENT ON COLUMN public.criteria_answers.framework_id IS 'Framework de metodologia usado no questionário (SPICED, MEDDIC, etc.)';
