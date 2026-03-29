-- Corrige 403 ao salvar sessões: o frontend usa upsert em messages (INSERT ou UPDATE em conflito).
-- A tabela messages tinha RLS apenas para SELECT, INSERT e DELETE; faltava UPDATE.
-- Sem política UPDATE, o Supabase rejeita a parte UPDATE do upsert com 403 Forbidden.

DROP POLICY IF EXISTS "Users can update own messages" ON public.messages;
CREATE POLICY "Users can update own messages"
  ON public.messages
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
