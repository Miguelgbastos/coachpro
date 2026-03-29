-- Cache de mensagens para getMessage (Baileys History Sync - documentação)
-- Permite ao backend fornecer mensagens ao socket para reenvio e descriptografia de votos.
-- Chave: (instance_id, remote_jid, message_id).

CREATE TABLE IF NOT EXISTS public.baileys_message_cache (
  instance_id text NOT NULL,
  remote_jid text NOT NULL,
  message_id text NOT NULL,
  from_me boolean NOT NULL DEFAULT false,
  message_payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (instance_id, remote_jid, message_id)
);

CREATE INDEX IF NOT EXISTS idx_baileys_message_cache_instance
  ON public.baileys_message_cache(instance_id);
CREATE INDEX IF NOT EXISTS idx_baileys_message_cache_created
  ON public.baileys_message_cache(created_at);

COMMENT ON TABLE public.baileys_message_cache IS 'Cache de mensagens para getMessage do Baileys (History Sync). Acesso via service role no backend.';

-- RLS: tabela acessada apenas pelo backend com service_role (bypass RLS).
-- Política restritiva para anon/authenticated; backend usa service role.
ALTER TABLE public.baileys_message_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role only (backend)"
  ON public.baileys_message_cache
  FOR ALL
  USING (false)
  WITH CHECK (false);
