-- Membros associados: permissões em JSONB + RLS para acesso aos dados do owner
-- Execute no SQL Editor do Supabase (idempotente)

CREATE TABLE IF NOT EXISTS public.account_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_email text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  permissions jsonb NOT NULL DEFAULT '{
    "can_view_sessions": true,
    "can_run_analysis": true,
    "can_view_dashboard": true,
    "can_manage_connections": false,
    "can_manage_criteria": false,
    "can_manage_team": false,
    "can_manage_billing": false,
    "can_manage_kommo": false
  }'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_members_owner_member_unique UNIQUE (owner_user_id, member_user_id),
  CONSTRAINT account_members_member_unique UNIQUE (member_user_id)
);

ALTER TABLE public.account_members
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '{
    "can_view_sessions": true,
    "can_run_analysis": true,
    "can_view_dashboard": true,
    "can_manage_connections": false,
    "can_manage_criteria": false,
    "can_manage_team": false,
    "can_manage_billing": false,
    "can_manage_kommo": false
  }'::jsonb;

CREATE INDEX IF NOT EXISTS idx_account_members_owner
  ON public.account_members (owner_user_id, status);
CREATE INDEX IF NOT EXISTS idx_account_members_member
  ON public.account_members (member_user_id, status);
CREATE INDEX IF NOT EXISTS idx_account_members_email
  ON public.account_members (member_email);
CREATE INDEX IF NOT EXISTS idx_account_members_permissions
  ON public.account_members USING gin (permissions);

DROP TRIGGER IF EXISTS account_members_updated_at ON public.account_members;
CREATE TRIGGER account_members_updated_at
  BEFORE UPDATE ON public.account_members
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.account_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner can manage account members" ON public.account_members;
CREATE POLICY "Owner can manage account members"
  ON public.account_members
  FOR ALL
  USING (auth.uid() = owner_user_id)
  WITH CHECK (auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "Member can view own membership" ON public.account_members;
CREATE POLICY "Member can view own membership"
  ON public.account_members
  FOR SELECT
  USING (auth.uid() = member_user_id);

-- Helper: membro activo da conta do owner
CREATE OR REPLACE FUNCTION public.is_account_member_of(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.account_members am
    WHERE am.member_user_id = auth.uid()
      AND am.owner_user_id = p_owner_id
      AND am.status = 'active'
  );
$$;

-- Políticas adicionais: membros leem/escrevem dados do owner
DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'prompts',
    'instances',
    'conversations',
    'messages',
    'criteria_answers',
    'ideal_scripts',
    'conversation_heatmaps',
    'conversation_analyses',
    'pipelines',
    'pipeline_stages',
    'leads',
    'ai_stage_suggestions',
    'ai_stage_feedback',
    'ai_transition_metrics',
    'kanban_stage_change_logs',
    'automation_policies',
    'dashboard_shares',
    'kommo_oauth_installations'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS "Account members can access owner data" ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY "Account members can access owner data" ON public.%I FOR ALL USING (public.is_account_member_of(user_id)) WITH CHECK (public.is_account_member_of(user_id))',
      tbl
    );
  END LOOP;
END $$;

-- kommo_oauth_installations usa coachpro_user_id
DO $$
BEGIN
  IF to_regclass('public.kommo_oauth_installations') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Account members can access owner kommo oauth" ON public.kommo_oauth_installations;
    CREATE POLICY "Account members can access owner kommo oauth"
      ON public.kommo_oauth_installations
      FOR ALL
      USING (coachpro_user_id IS NOT NULL AND public.is_account_member_of(coachpro_user_id))
      WITH CHECK (coachpro_user_id IS NOT NULL AND public.is_account_member_of(coachpro_user_id));
  END IF;
END $$;
