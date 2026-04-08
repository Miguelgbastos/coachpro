-- =====================================================
-- KANBAN ADAPTATIVO POR IA — Migration completa
-- Coach Pro — Revenue Intelligence
-- Execute no SQL Editor do Supabase. Idempotente.
-- =====================================================

-- ========== 1. PIPELINES ==========
CREATE TABLE IF NOT EXISTS public.pipelines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Pipeline Principal',
  description TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pipelines_user_id ON public.pipelines(user_id);
ALTER TABLE public.pipelines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own pipelines" ON public.pipelines;
CREATE POLICY "Users can manage own pipelines" ON public.pipelines
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 2. PIPELINE_STAGES ==========
CREATE TABLE IF NOT EXISTS public.pipeline_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id UUID NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  color TEXT DEFAULT '#6B7280',
  position INT NOT NULL DEFAULT 0,
  is_terminal BOOLEAN NOT NULL DEFAULT false,
  terminal_type TEXT CHECK (terminal_type IS NULL OR terminal_type IN ('won', 'lost')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT unique_stage_slug_per_pipeline UNIQUE (pipeline_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_pipeline_stages_pipeline ON public.pipeline_stages(pipeline_id);
ALTER TABLE public.pipeline_stages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own stages" ON public.pipeline_stages;
CREATE POLICY "Users can manage own stages" ON public.pipeline_stages
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 3. LEADS ==========
-- Cada conversa pode virar um lead vinculado a um pipeline
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  pipeline_id UUID NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE RESTRICT,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_jid TEXT,
  instance_id TEXT,
  value_cents BIGINT DEFAULT 0,
  notes TEXT,
  expected_close_date DATE,
  lost_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT unique_lead_per_conversation UNIQUE (user_id, conversation_id)
);
CREATE INDEX IF NOT EXISTS idx_leads_user_id ON public.leads(user_id);
CREATE INDEX IF NOT EXISTS idx_leads_pipeline ON public.leads(pipeline_id);
CREATE INDEX IF NOT EXISTS idx_leads_stage ON public.leads(stage_id);
CREATE INDEX IF NOT EXISTS idx_leads_conversation ON public.leads(conversation_id);
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own leads" ON public.leads;
CREATE POLICY "Users can manage own leads" ON public.leads
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 4. AI_STAGE_SUGGESTIONS ==========
CREATE TABLE IF NOT EXISTS public.ai_stage_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  current_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  suggested_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  confidence DECIMAL(4,3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  reasons JSONB NOT NULL DEFAULT '[]',
  objections JSONB DEFAULT '[]',
  closing_score INT CHECK (closing_score IS NULL OR (closing_score >= 0 AND closing_score <= 100)),
  next_best_action TEXT,
  risk_flags JSONB DEFAULT '[]',
  model_name TEXT,
  raw_payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'corrected', 'auto_applied', 'expired')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_suggestions_lead ON public.ai_stage_suggestions(lead_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_status ON public.ai_stage_suggestions(status);
CREATE INDEX IF NOT EXISTS idx_suggestions_user ON public.ai_stage_suggestions(user_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_pending ON public.ai_stage_suggestions(lead_id, status)
  WHERE status = 'pending';
ALTER TABLE public.ai_stage_suggestions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own suggestions" ON public.ai_stage_suggestions;
CREATE POLICY "Users can manage own suggestions" ON public.ai_stage_suggestions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 5. AI_STAGE_FEEDBACK ==========
CREATE TABLE IF NOT EXISTS public.ai_stage_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  suggestion_id UUID NOT NULL REFERENCES public.ai_stage_suggestions(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  previous_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  suggested_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  final_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('approved', 'rejected', 'corrected')),
  feedback_reason TEXT,
  acted_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  acted_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_suggestion ON public.ai_stage_feedback(suggestion_id);
CREATE INDEX IF NOT EXISTS idx_feedback_lead ON public.ai_stage_feedback(lead_id);
ALTER TABLE public.ai_stage_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own feedback" ON public.ai_stage_feedback;
CREATE POLICY "Users can manage own feedback" ON public.ai_stage_feedback
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.leads WHERE leads.id = ai_stage_feedback.lead_id AND leads.user_id = auth.uid())
  );

-- ========== 6. AI_TRANSITION_METRICS ==========
CREATE TABLE IF NOT EXISTS public.ai_transition_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  to_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  total_suggestions INT NOT NULL DEFAULT 0,
  total_approved INT NOT NULL DEFAULT 0,
  total_rejected INT NOT NULL DEFAULT 0,
  total_corrected INT NOT NULL DEFAULT 0,
  total_auto_applied INT NOT NULL DEFAULT 0,
  total_reverted_after_auto INT NOT NULL DEFAULT 0,
  average_confidence DECIMAL(4,3) DEFAULT 0,
  approval_rate DECIMAL(4,3) DEFAULT 0,
  correction_rate DECIMAL(4,3) DEFAULT 0,
  reversal_rate DECIMAL(4,3) DEFAULT 0,
  last_evaluated_at TIMESTAMPTZ,
  automation_eligible BOOLEAN NOT NULL DEFAULT false,
  automation_enabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT unique_transition_metrics UNIQUE (user_id, from_stage_id, to_stage_id)
);
CREATE INDEX IF NOT EXISTS idx_metrics_user ON public.ai_transition_metrics(user_id);
ALTER TABLE public.ai_transition_metrics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own metrics" ON public.ai_transition_metrics;
CREATE POLICY "Users can manage own metrics" ON public.ai_transition_metrics
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 7. KANBAN_STAGE_CHANGE_LOGS ==========
CREATE TABLE IF NOT EXISTS public.kanban_stage_change_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  from_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  to_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  change_source TEXT NOT NULL
    CHECK (change_source IN ('human_manual', 'ai_suggestion_approved', 'ai_auto', 'system_rule', 'integration')),
  suggestion_id UUID REFERENCES public.ai_stage_suggestions(id) ON DELETE SET NULL,
  feedback_id UUID REFERENCES public.ai_stage_feedback(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB,
  changed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_change_logs_lead ON public.kanban_stage_change_logs(lead_id);
CREATE INDEX IF NOT EXISTS idx_change_logs_created ON public.kanban_stage_change_logs(lead_id, created_at DESC);
ALTER TABLE public.kanban_stage_change_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own change logs" ON public.kanban_stage_change_logs;
CREATE POLICY "Users can manage own change logs" ON public.kanban_stage_change_logs
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.leads WHERE leads.id = kanban_stage_change_logs.lead_id AND leads.user_id = auth.uid())
  );

-- ========== 8. AUTOMATION_POLICIES ==========
CREATE TABLE IF NOT EXISTS public.automation_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  to_stage_id UUID NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'suggestion_only'
    CHECK (mode IN ('manual_only', 'suggestion_only', 'auto_when_eligible', 'fully_auto')),
  min_confidence_threshold DECIMAL(4,3) NOT NULL DEFAULT 0.85,
  min_review_count INT NOT NULL DEFAULT 30,
  min_approval_rate DECIMAL(4,3) NOT NULL DEFAULT 0.8,
  max_reversal_rate DECIMAL(4,3) NOT NULL DEFAULT 0.1,
  always_require_human BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT unique_automation_policy UNIQUE (user_id, from_stage_id, to_stage_id)
);
CREATE INDEX IF NOT EXISTS idx_policies_user ON public.automation_policies(user_id);
ALTER TABLE public.automation_policies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own policies" ON public.automation_policies;
CREATE POLICY "Users can manage own policies" ON public.automation_policies
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========== 9. TRIGGERS updated_at ==========
DROP TRIGGER IF EXISTS update_pipelines_updated_at ON public.pipelines;
CREATE TRIGGER update_pipelines_updated_at BEFORE UPDATE ON public.pipelines
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_pipeline_stages_updated_at ON public.pipeline_stages;
CREATE TRIGGER update_pipeline_stages_updated_at BEFORE UPDATE ON public.pipeline_stages
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_leads_updated_at ON public.leads;
CREATE TRIGGER update_leads_updated_at BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_suggestions_updated_at ON public.ai_stage_suggestions;
CREATE TRIGGER update_suggestions_updated_at BEFORE UPDATE ON public.ai_stage_suggestions
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_metrics_updated_at ON public.ai_transition_metrics;
CREATE TRIGGER update_metrics_updated_at BEFORE UPDATE ON public.ai_transition_metrics
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_policies_updated_at ON public.automation_policies;
CREATE TRIGGER update_policies_updated_at BEFORE UPDATE ON public.automation_policies
  FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

-- ========== 10. RPC: Criar pipeline padrão para um usuário ==========
CREATE OR REPLACE FUNCTION public.ensure_default_pipeline(p_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_pipeline_id UUID;
  v_stages TEXT[] := ARRAY[
    'novo_lead',
    'contato_iniciado',
    'qualificando',
    'proposta_enviada',
    'em_negociacao',
    'fechamento_provavel',
    'ganhou',
    'perdeu'
  ];
  v_labels TEXT[] := ARRAY[
    'Novo Lead',
    'Contato Iniciado',
    'Qualificando',
    'Proposta Enviada',
    'Em Negociação',
    'Fechamento Provável',
    'Ganhou',
    'Perdeu'
  ];
  v_colors TEXT[] := ARRAY[
    '#6B7280',
    '#3B82F6',
    '#8B5CF6',
    '#F59E0B',
    '#EF4444',
    '#10B981',
    '#059669',
    '#DC2626'
  ];
  i INT;
BEGIN
  SELECT id INTO v_pipeline_id FROM public.pipelines
    WHERE user_id = p_user_id AND is_default = true LIMIT 1;

  IF v_pipeline_id IS NOT NULL THEN
    RETURN v_pipeline_id;
  END IF;

  INSERT INTO public.pipelines (user_id, name, is_default)
    VALUES (p_user_id, 'Pipeline Principal', true)
    RETURNING id INTO v_pipeline_id;

  FOR i IN 1..array_length(v_stages, 1) LOOP
    INSERT INTO public.pipeline_stages (pipeline_id, user_id, name, slug, color, position, is_terminal, terminal_type)
      VALUES (
        v_pipeline_id,
        p_user_id,
        v_labels[i],
        v_stages[i],
        v_colors[i],
        i - 1,
        v_stages[i] IN ('ganhou', 'perdeu'),
        CASE
          WHEN v_stages[i] = 'ganhou' THEN 'won'
          WHEN v_stages[i] = 'perdeu' THEN 'lost'
          ELSE NULL
        END
      );
  END LOOP;

  RETURN v_pipeline_id;
END;
$$;
