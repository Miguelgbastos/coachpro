-- Tabela para armazenar respostas do onboarding de critérios (24 perguntas em 5 blocos).
-- user_id deve ser o id do auth.users (uuid). Ajuste REFERENCES se usar tabela customizada.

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
COMMENT ON COLUMN public.criteria_answers.answers IS 'JSON com blocos: contexto, qualificacao, diagnostico, postura, sucesso';
COMMENT ON COLUMN public.criteria_answers.instance_id IS 'Opcional: critério específico por canal/instância WhatsApp';

-- RLS
ALTER TABLE public.criteria_answers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own criteria_answers"
  ON public.criteria_answers
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Trigger para updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS criteria_answers_updated_at ON public.criteria_answers;
CREATE TRIGGER criteria_answers_updated_at
  BEFORE UPDATE ON public.criteria_answers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
