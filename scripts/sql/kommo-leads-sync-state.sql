-- Estado da importação inicial de leads Kommo (uma vez por utilizador).
-- Executar no Supabase → SQL Editor.

CREATE TABLE IF NOT EXISTS public.kommo_leads_sync_state (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  completed_at timestamptz NULL,
  next_page integer NOT NULL DEFAULT 1,
  total_synced bigint NOT NULL DEFAULT 0,
  last_sync_at timestamptz NULL,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT timezone ('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone ('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_kommo_leads_sync_state_completed
  ON public.kommo_leads_sync_state (user_id, completed_at);

ALTER TABLE public.kommo_leads_sync_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kommo_leads_sync_state_select_own" ON public.kommo_leads_sync_state;
CREATE POLICY "kommo_leads_sync_state_select_own"
  ON public.kommo_leads_sync_state FOR SELECT
  USING (auth.uid() = user_id);

-- Escrita apenas via service role (backend).
