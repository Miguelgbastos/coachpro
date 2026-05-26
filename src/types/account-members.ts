export const ACCOUNT_PERMISSION_KEYS = [
  "can_view_sessions",
  "can_run_analysis",
  "can_view_dashboard",
  "can_manage_connections",
  "can_manage_criteria",
  "can_manage_team",
  "can_manage_billing",
  "can_manage_kommo",
] as const;

export type AccountPermissionKey = (typeof ACCOUNT_PERMISSION_KEYS)[number];

export type AccountPermissions = Record<AccountPermissionKey, boolean>;

export const DEFAULT_MEMBER_PERMISSIONS: AccountPermissions = {
  can_view_sessions: true,
  can_run_analysis: true,
  can_view_dashboard: true,
  can_manage_connections: false,
  can_manage_criteria: false,
  can_manage_team: false,
  can_manage_billing: false,
  can_manage_kommo: false,
};

export const FULL_OWNER_PERMISSIONS: AccountPermissions = {
  can_view_sessions: true,
  can_run_analysis: true,
  can_view_dashboard: true,
  can_manage_connections: true,
  can_manage_criteria: true,
  can_manage_team: true,
  can_manage_billing: true,
  can_manage_kommo: true,
};

export const ACCOUNT_PERMISSION_LABELS: Record<AccountPermissionKey, string> = {
  can_view_sessions: "Ver leads e conversas",
  can_run_analysis: "Executar análises",
  can_view_dashboard: "Ver métricas",
  can_manage_connections: "Gerir conexões",
  can_manage_criteria: "Gerir critérios de avaliação",
  can_manage_team: "Gerir usuários da conta",
  can_manage_billing: "Gerir plano e créditos",
  can_manage_kommo: "Gerir Kommo e automação",
};

export type AccountMemberRole = "owner" | "member";
export type AccountMemberStatus = "active" | "disabled";

export interface AccountMemberRow {
  id: string;
  owner_user_id: string;
  member_user_id: string;
  member_email: string;
  role: AccountMemberRole;
  status: AccountMemberStatus;
  permissions: AccountPermissions;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountContext {
  authUserId: string;
  workspaceUserId: string;
  role: AccountMemberRole;
  status: AccountMemberStatus;
  memberEmail: string;
  permissions: AccountPermissions;
  isOwner: boolean;
  isMember: boolean;
}

export const normalizePermissions = (
  input: Partial<AccountPermissions> | null | undefined,
  fallback: AccountPermissions = DEFAULT_MEMBER_PERMISSIONS,
): AccountPermissions => {
  const result = { ...fallback };
  for (const key of ACCOUNT_PERMISSION_KEYS) {
    if (typeof input?.[key] === "boolean") {
      result[key] = input[key] as boolean;
    }
  }
  return result;
};

export const hasAccountPermission = (
  permissions: AccountPermissions | undefined,
  key: AccountPermissionKey,
): boolean => Boolean(permissions?.[key]);
