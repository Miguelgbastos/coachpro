-- RLS para tabelas do playbook híbrido (workspace_id) + leitura por owner e membros.

CREATE OR REPLACE FUNCTION public.is_workspace_owner_or_member(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() = p_workspace_id
    OR public.is_account_member_of(p_workspace_id);
$$;

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'analysis_playbooks',
    'customer_question_answers',
    'customer_framework_selections',
    'configuration_questions',
    'question_groups'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);

    EXECUTE format(
      'DROP POLICY IF EXISTS "Workspace owner or member access" ON public.%I',
      tbl
    );
    EXECUTE format(
      'DROP POLICY IF EXISTS "Workspace owner or member read catalog" ON public.%I',
      tbl
    );

    IF tbl IN ('configuration_questions', 'question_groups') THEN
      EXECUTE format(
        'CREATE POLICY "Workspace owner or member read catalog" ON public.%I FOR SELECT USING (true)',
        tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY "Workspace owner or member access" ON public.%I FOR ALL USING (public.is_workspace_owner_or_member(workspace_id)) WITH CHECK (public.is_workspace_owner_or_member(workspace_id))',
        tbl
      );
    END IF;
  END LOOP;
END $$;
