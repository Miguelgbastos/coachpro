-- ============================================================
-- Migrações: criteria_answers + ideal_scripts
-- Execute no Supabase: SQL Editor > New query > Cole e rode
-- ============================================================

-- 1) Função para updated_at (usada por ambas as tabelas)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2) Tabela criteria_answers (onboarding de critérios - 24 perguntas)
CREATE TABLE IF NOT EXISTS public.criteria_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  instance_id text,
  answers jsonb NOT NULL DEFAULT '{}',
  onboarding_mode text NOT NULL CHECK (onboarding_mode IN ('quick', 'full')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, instance_id)
);

CREATE INDEX IF NOT EXISTS idx_criteria_answers_user_id ON public.criteria_answers(user_id);
CREATE INDEX IF NOT EXISTS idx_criteria_answers_user_instance ON public.criteria_answers(user_id, instance_id);

COMMENT ON TABLE public.criteria_answers IS 'Respostas do questionário de critérios (onboarding rápido ou completo)';

ALTER TABLE public.criteria_answers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own criteria_answers" ON public.criteria_answers;
CREATE POLICY "Users can manage own criteria_answers"
  ON public.criteria_answers
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS criteria_answers_updated_at ON public.criteria_answers;
CREATE TRIGGER criteria_answers_updated_at
  BEFORE UPDATE ON public.criteria_answers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- 3) Tabela ideal_scripts (script de venda ideal a partir de vendas fechadas)
CREATE TABLE IF NOT EXISTS public.ideal_scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  instance_id text,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, instance_id)
);

CREATE INDEX IF NOT EXISTS idx_ideal_scripts_user_id ON public.ideal_scripts(user_id);
CREATE INDEX IF NOT EXISTS idx_ideal_scripts_user_instance ON public.ideal_scripts(user_id, instance_id);

COMMENT ON TABLE public.ideal_scripts IS 'Script de venda ideal gerado a partir de conversas marcadas como vendas fechadas';

ALTER TABLE public.ideal_scripts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own ideal_scripts" ON public.ideal_scripts;
CREATE POLICY "Users can manage own ideal_scripts"
  ON public.ideal_scripts
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS ideal_scripts_updated_at ON public.ideal_scripts;
CREATE TRIGGER ideal_scripts_updated_at
  BEFORE UPDATE ON public.ideal_scripts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
