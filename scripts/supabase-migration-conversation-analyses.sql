-- =====================================================
-- Tabelas para persistir Heatmap Score e Análise textual por conversa
-- Execute no Supabase SQL Editor (uma vez)
-- =====================================================

-- 1) Heatmaps (Heatmap Score) por conversa
CREATE TABLE IF NOT EXISTS public.conversation_heatmaps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversation_heatmaps_conversation_id
  ON public.conversation_heatmaps(conversation_id);
CREATE INDEX IF NOT EXISTS idx_conversation_heatmaps_created_at
  ON public.conversation_heatmaps(conversation_id, created_at DESC);

ALTER TABLE public.conversation_heatmaps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can view own conversation_heatmaps"
  ON public.conversation_heatmaps FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can insert own conversation_heatmaps"
  ON public.conversation_heatmaps FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own conversation_heatmaps" ON public.conversation_heatmaps;
CREATE POLICY "Users can delete own conversation_heatmaps"
  ON public.conversation_heatmaps FOR DELETE USING (auth.uid() = user_id);

-- 2) Análises clássicas (textual) por conversa
CREATE TABLE IF NOT EXISTS public.conversation_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversation_analyses_conversation_id
  ON public.conversation_analyses(conversation_id);
CREATE INDEX IF NOT EXISTS idx_conversation_analyses_created_at
  ON public.conversation_analyses(conversation_id, created_at DESC);

ALTER TABLE public.conversation_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can view own conversation_analyses"
  ON public.conversation_analyses FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can insert own conversation_analyses"
  ON public.conversation_analyses FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own conversation_analyses" ON public.conversation_analyses;
CREATE POLICY "Users can delete own conversation_analyses"
  ON public.conversation_analyses FOR DELETE USING (auth.uid() = user_id);
