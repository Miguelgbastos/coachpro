-- Controlo de acesso via API Coach Pro (requireAuth + permissões), não via RLS.
-- Idempotente: remove políticas playbook se existirem e desactiva RLS nestas tabelas.

DROP FUNCTION IF EXISTS public.is_workspace_owner_or_member(uuid);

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

    EXECUTE format(
      'DROP POLICY IF EXISTS "Workspace owner or member access" ON public.%I',
      tbl
    );
    EXECUTE format(
      'DROP POLICY IF EXISTS "Workspace owner or member read catalog" ON public.%I',
      tbl
    );
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;
