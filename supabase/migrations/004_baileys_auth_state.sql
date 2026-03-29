-- Auth state do Baileys em Supabase (conforme documentação - não usar useMultiFileAuthState em produção)
-- creds: uma linha por instância
-- keys: chaves Signal (pre-key, session, sender-key, app-state-sync-key, lid-mapping, device-list, tctoken)

CREATE TABLE IF NOT EXISTS public.baileys_auth_creds (
  instance_id text PRIMARY KEY,
  creds jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.baileys_auth_keys (
  instance_id text NOT NULL,
  key_type text NOT NULL,
  key_id text NOT NULL,
  value jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (instance_id, key_type, key_id)
);

CREATE INDEX IF NOT EXISTS idx_baileys_auth_keys_instance_type
  ON public.baileys_auth_keys(instance_id, key_type);

COMMENT ON TABLE public.baileys_auth_creds IS 'Credenciais do Baileys por instância (auth state próprio - substitui useMultiFileAuthState)';
COMMENT ON TABLE public.baileys_auth_keys IS 'Chaves Signal do Baileys por instância (keys.get/set)';

ALTER TABLE public.baileys_auth_creds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baileys_auth_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Backend service only creds"
  ON public.baileys_auth_creds FOR ALL USING (false) WITH CHECK (false);

CREATE POLICY "Backend service only keys"
  ON public.baileys_auth_keys FOR ALL USING (false) WITH CHECK (false);
