-- Script ideal gerado a partir de vendas fechadas (padrões identificados pela IA).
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

CREATE POLICY "Users can manage own ideal_scripts"
  ON public.ideal_scripts
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS ideal_scripts_updated_at ON public.ideal_scripts;
CREATE TRIGGER ideal_scripts_updated_at
  BEFORE UPDATE ON public.ideal_scripts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
