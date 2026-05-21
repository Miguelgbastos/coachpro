-- =====================================================
-- Sincroniza todas as tabelas e RPCs do Coach Pro no Supabase
-- Execute no SQL Editor. Pode rodar mais de uma vez (idempotente).
-- =====================================================

-- ========== 1. PROMPTS ==========
CREATE TABLE IF NOT EXISTS public.prompts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  estrutura TEXT NOT NULL DEFAULT '',
  spiced TEXT NOT NULL DEFAULT '',
  solucao TEXT NOT NULL DEFAULT '',
  objecoes TEXT NOT NULL DEFAULT '',
  rapport TEXT NOT NULL DEFAULT '',
  generated_prompt TEXT,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  CONSTRAINT unique_user_prompt UNIQUE (user_id)
);
CREATE INDEX IF NOT EXISTS idx_prompts_user_id ON public.prompts(user_id);
ALTER TABLE public.prompts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own prompts" ON public.prompts;
CREATE POLICY "Users can view own prompts" ON public.prompts FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own prompts" ON public.prompts;
CREATE POLICY "Users can insert own prompts" ON public.prompts FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own prompts" ON public.prompts;
CREATE POLICY "Users can update own prompts" ON public.prompts FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own prompts" ON public.prompts;
CREATE POLICY "Users can delete own prompts" ON public.prompts FOR DELETE USING (auth.uid() = user_id);

-- ========== 2. INSTANCES ==========
CREATE TABLE IF NOT EXISTS public.instances (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instance_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'disconnected',
  phone_number TEXT,
  connected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  CONSTRAINT unique_user_instance UNIQUE (user_id, instance_id)
);
CREATE INDEX IF NOT EXISTS idx_instances_user_id ON public.instances(user_id);
CREATE INDEX IF NOT EXISTS idx_instances_instance_id ON public.instances(instance_id);
ALTER TABLE public.instances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own instances" ON public.instances;
CREATE POLICY "Users can view own instances" ON public.instances FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own instances" ON public.instances;
CREATE POLICY "Users can insert own instances" ON public.instances FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own instances" ON public.instances;
CREATE POLICY "Users can update own instances" ON public.instances FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own instances" ON public.instances;
CREATE POLICY "Users can delete own instances" ON public.instances FOR DELETE USING (auth.uid() = user_id);

-- ========== 3. CONVERSATIONS ==========
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instance_id TEXT NOT NULL,
  contact_jid TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  last_message TEXT,
  last_message_timestamp BIGINT DEFAULT 0,
  profile_picture TEXT,
  marked_as_sale BOOLEAN DEFAULT FALSE,
  sale_completed_at TEXT,
  custom_prompt TEXT,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  CONSTRAINT unique_user_conversation UNIQUE (user_id, instance_id, contact_jid)
);
CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON public.conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_instance_id ON public.conversations(instance_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user_instance ON public.conversations(user_id, instance_id);
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own conversations" ON public.conversations;
CREATE POLICY "Users can view own conversations" ON public.conversations FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own conversations" ON public.conversations;
CREATE POLICY "Users can insert own conversations" ON public.conversations FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own conversations" ON public.conversations;
CREATE POLICY "Users can update own conversations" ON public.conversations FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own conversations" ON public.conversations;
CREATE POLICY "Users can delete own conversations" ON public.conversations FOR DELETE USING (auth.uid() = user_id);

-- ========== 4. MESSAGES ==========
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  sender TEXT NOT NULL CHECK (sender IN ('client', 'agent')),
  body TEXT NOT NULL DEFAULT '',
  timestamp BIGINT NOT NULL DEFAULT 0,
  contact_name TEXT,
  media_type TEXT,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  CONSTRAINT unique_message UNIQUE (conversation_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON public.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_user_id ON public.messages(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON public.messages(conversation_id, timestamp);
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own messages" ON public.messages;
CREATE POLICY "Users can view own messages" ON public.messages FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own messages" ON public.messages;
CREATE POLICY "Users can insert own messages" ON public.messages FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own messages" ON public.messages;
CREATE POLICY "Users can update own messages" ON public.messages FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own messages" ON public.messages;
CREATE POLICY "Users can delete own messages" ON public.messages FOR DELETE USING (auth.uid() = user_id);

-- ========== 5. USER_PLANS ==========
CREATE TABLE IF NOT EXISTS public.user_plans (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  channels_limit INT NOT NULL DEFAULT 0,
  leads_per_month INT NOT NULL DEFAULT 0,
  leads_audited_this_month INT NOT NULL DEFAULT 0,
  period_start DATE,
  period_end DATE,
  status TEXT NOT NULL DEFAULT 'active',
  mp_preapproval_id TEXT,
  mp_preference_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS leads_audited_this_month INT NOT NULL DEFAULT 0;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS mp_preapproval_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS mp_preference_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_mp_preapproval
  ON public.user_plans(mp_preapproval_id) WHERE mp_preapproval_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_plans_stripe_subscription
  ON public.user_plans(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

-- ========== 6. PENDING_SUBSCRIPTIONS ==========
CREATE TABLE IF NOT EXISTS public.pending_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  preapproval_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  channels_limit INT NOT NULL,
  leads_per_month INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'authorized', 'completed')),
  created_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pending_subscriptions_email ON public.pending_subscriptions(email) WHERE status = 'authorized';
CREATE INDEX IF NOT EXISTS idx_pending_subscriptions_preapproval ON public.pending_subscriptions(preapproval_id);

-- ========== 7. PAYMENTS (webhooks de pagamento) ==========
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mp_preapproval_id TEXT,
  mp_payment_id TEXT,
  stripe_subscription_id TEXT,
  stripe_invoice_id TEXT,
  amount_cents INT,
  type TEXT,
  channels_added INT,
  leads_added INT,
  status TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS stripe_invoice_id TEXT;

-- ========== 8. TRIGGERS updated_at ==========
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_prompts_updated_at ON public.prompts;
CREATE TRIGGER update_prompts_updated_at BEFORE UPDATE ON public.prompts FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_instances_updated_at ON public.instances;
CREATE TRIGGER update_instances_updated_at BEFORE UPDATE ON public.instances FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_conversations_updated_at ON public.conversations;
CREATE TRIGGER update_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

-- ========== 9. RPC get_user_plan_and_usage ==========
CREATE OR REPLACE FUNCTION public.get_user_plan_and_usage(p_user_id UUID)
RETURNS TABLE (
  channels_limit INT,
  leads_per_month INT,
  leads_audited_this_month INT,
  period_end DATE
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    COALESCE(up.channels_limit, 0),
    COALESCE(up.leads_per_month, 0),
    COALESCE(up.leads_audited_this_month, 0),
    up.period_end
  FROM public.user_plans up
  WHERE up.user_id = p_user_id
    AND COALESCE(up.status, 'active') = 'active'
  LIMIT 1;
$$;

-- ========== 10. RPC increment_lead_usage ==========
CREATE OR REPLACE FUNCTION public.increment_lead_usage(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE new_count INT;
BEGIN
  UPDATE public.user_plans
  SET leads_audited_this_month = COALESCE(leads_audited_this_month, 0) + 1, updated_at = now()
  WHERE user_id = p_user_id
  RETURNING leads_audited_this_month INTO new_count;
  RETURN COALESCE(new_count, 0);
END;
$$;

-- ========== 11. CONVERSATION_HEATMAPS ==========
CREATE TABLE IF NOT EXISTS public.conversation_heatmaps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversation_heatmaps_conversation_id ON public.conversation_heatmaps(conversation_id);
CREATE INDEX IF NOT EXISTS idx_conversation_heatmaps_created_at ON public.conversation_heatmaps(conversation_id, created_at DESC);
ALTER TABLE public.conversation_heatmaps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can view own conversation_heatmaps" ON public.conversation_heatmaps FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can insert own conversation_heatmaps" ON public.conversation_heatmaps FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can delete own conversation_heatmaps" ON public.conversation_heatmaps FOR DELETE USING (auth.uid() = user_id);

-- ========== 12. CONVERSATION_ANALYSES ==========
CREATE TABLE IF NOT EXISTS public.conversation_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversation_analyses_conversation_id ON public.conversation_analyses(conversation_id);
CREATE INDEX IF NOT EXISTS idx_conversation_analyses_created_at ON public.conversation_analyses(conversation_id, created_at DESC);
ALTER TABLE public.conversation_analyses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can view own conversation_analyses" ON public.conversation_analyses FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can insert own conversation_analyses" ON public.conversation_analyses FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can delete own conversation_analyses" ON public.conversation_analyses FOR DELETE USING (auth.uid() = user_id);
