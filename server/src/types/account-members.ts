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

export type AccountMemberRole = "owner" | "member";
export type AccountMemberStatus = "active" | "disabled";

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
