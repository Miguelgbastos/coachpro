-- Sincroniza automaticamente owner em account_members quando há linha em user_plans

CREATE OR REPLACE FUNCTION public.sync_account_owner_from_user_plan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_full_permissions jsonb := '{
    "can_view_sessions": true,
    "can_run_analysis": true,
    "can_view_dashboard": true,
    "can_manage_connections": true,
    "can_manage_criteria": true,
    "can_manage_team": true,
    "can_manage_billing": true,
    "can_manage_kommo": true
  }'::jsonb;
  v_existing_role text;
  v_existing_owner uuid;
  v_existing_member uuid;
BEGIN
  SELECT lower(u.email)
  INTO v_email
  FROM auth.users u
  WHERE u.id = NEW.user_id;

  SELECT am.role, am.owner_user_id, am.member_user_id
  INTO v_existing_role, v_existing_owner, v_existing_member
  FROM public.account_members am
  WHERE am.member_user_id = NEW.user_id;

  IF FOUND
     AND v_existing_role = 'member'
     AND v_existing_owner IS NOT NULL
     AND v_existing_member IS NOT NULL
     AND v_existing_owner <> v_existing_member THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.account_members (
    owner_user_id,
    member_user_id,
    member_email,
    role,
    status,
    permissions
  ) VALUES (
    NEW.user_id,
    NEW.user_id,
    COALESCE(v_email, ''),
    'owner',
    'active',
    v_full_permissions
  )
  ON CONFLICT (member_user_id) DO UPDATE SET
    owner_user_id = EXCLUDED.owner_user_id,
    member_email = EXCLUDED.member_email,
    role = 'owner',
    status = 'active',
    permissions = EXCLUDED.permissions,
    updated_at = now()
  WHERE public.account_members.owner_user_id = public.account_members.member_user_id
     OR public.account_members.role = 'owner';

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_plans_sync_account_owner ON public.user_plans;
CREATE TRIGGER trg_user_plans_sync_account_owner
  AFTER INSERT OR UPDATE OF user_id, status
  ON public.user_plans
  FOR EACH ROW
  WHEN (NEW.status IS NULL OR NEW.status = 'active')
  EXECUTE FUNCTION public.sync_account_owner_from_user_plan();

-- Backfill: donos de plano existentes
INSERT INTO public.account_members (
  owner_user_id,
  member_user_id,
  member_email,
  role,
  status,
  permissions
)
SELECT
  up.user_id,
  up.user_id,
  lower(u.email),
  'owner',
  'active',
  '{
    "can_view_sessions": true,
    "can_run_analysis": true,
    "can_view_dashboard": true,
    "can_manage_connections": true,
    "can_manage_criteria": true,
    "can_manage_team": true,
    "can_manage_billing": true,
    "can_manage_kommo": true
  }'::jsonb
FROM public.user_plans up
JOIN auth.users u ON u.id = up.user_id
WHERE up.status IS NULL OR up.status = 'active'
ON CONFLICT (member_user_id) DO UPDATE SET
  owner_user_id = EXCLUDED.owner_user_id,
  member_email = EXCLUDED.member_email,
  role = 'owner',
  status = 'active',
  permissions = EXCLUDED.permissions,
  updated_at = now()
WHERE public.account_members.owner_user_id = public.account_members.member_user_id
   OR public.account_members.role = 'owner';
