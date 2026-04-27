-- Políticas RLS para webhooks_kommo (usuário autenticado só acede à própria linha).
-- Sem SELECT o app não mostra o webhook em Ajustes mesmo com dados gravados.
-- Executar no SQL Editor do Supabase (projeto correto).

ALTER TABLE public.webhooks_kommo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "webhooks_kommo_select_own" ON public.webhooks_kommo;
CREATE POLICY "webhooks_kommo_select_own"
  ON public.webhooks_kommo
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "webhooks_kommo_insert_own" ON public.webhooks_kommo;
CREATE POLICY "webhooks_kommo_insert_own"
  ON public.webhooks_kommo
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "webhooks_kommo_update_own" ON public.webhooks_kommo;
CREATE POLICY "webhooks_kommo_update_own"
  ON public.webhooks_kommo
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "webhooks_kommo_delete_own" ON public.webhooks_kommo;
CREATE POLICY "webhooks_kommo_delete_own"
  ON public.webhooks_kommo
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Se `user_id` for TEXT em vez de UUID, use por exemplo:
-- USING (auth.uid()::text = user_id)
-- WITH CHECK (auth.uid()::text = user_id)
