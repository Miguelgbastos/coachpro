-- Catálogo unificado de frameworks (substitui public.frameworks + public.frameworks_questions).
-- Idempotente: seguro se a tabela já existir no Supabase (criada manualmente).

CREATE TABLE IF NOT EXISTS public.frameworks_infos (
  id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  display_order integer NOT NULL DEFAULT 0,
  perguntas_universais jsonb NOT NULL DEFAULT '[]'::jsonb,
  perguntas_exclusivas jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT frameworks_infos_pkey PRIMARY KEY (id),
  CONSTRAINT frameworks_infos_code_unique UNIQUE (code),
  CONSTRAINT frameworks_infos_perguntas_universais_is_array
    CHECK (jsonb_typeof(perguntas_universais) = 'array'),
  CONSTRAINT frameworks_infos_perguntas_exclusivas_is_array
    CHECK (jsonb_typeof(perguntas_exclusivas) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_frameworks_infos_display_order
  ON public.frameworks_infos (display_order);

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS frameworks_infos_updated_at ON public.frameworks_infos;
    CREATE TRIGGER frameworks_infos_updated_at
      BEFORE UPDATE ON public.frameworks_infos
      FOR EACH ROW
      EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

COMMENT ON TABLE public.frameworks_infos IS
  'Catálogo único: metadados do framework + perguntas universais + exclusivas.';

COMMENT ON COLUMN public.frameworks_infos.perguntas_universais IS
  'Perguntas universais (shared). Mesmo conjunto em todas as linhas.';

COMMENT ON COLUMN public.frameworks_infos.perguntas_exclusivas IS
  'Perguntas específicas deste framework.';
