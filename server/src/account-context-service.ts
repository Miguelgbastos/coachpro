import { supabaseAdmin } from "./supabase-admin.js";
import {
  ACCOUNT_PERMISSION_KEYS,
  type AccountMemberRole,
  type AccountMemberStatus,
  type AccountPermissions,
  DEFAULT_MEMBER_PERMISSIONS,
  FULL_OWNER_PERMISSIONS,
  normalizePermissions,
} from "./types/account-members.js";

export interface ResolvedAccountContext {
  authUserId: string;
  workspaceUserId: string;
  role: AccountMemberRole;
  status: AccountMemberStatus;
  memberEmail: string;
  permissions: AccountPermissions;
  isOwner: boolean;
  isMember: boolean;
}

type MembershipRow = {
  owner_user_id: string;
  member_user_id: string;
  member_email: string;
  role: AccountMemberRole;
  status: AccountMemberStatus;
  permissions: Partial<AccountPermissions> | null;
};

const parsePermissions = (
  value: unknown,
  role: AccountMemberRole,
): AccountPermissions => {
  if (role === "owner") {
    return { ...FULL_OWNER_PERMISSIONS };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_MEMBER_PERMISSIONS };
  }
  return normalizePermissions(value as Partial<AccountPermissions>);
};

const buildSelfOwnerContext = (
  authUserId: string,
  authEmail?: string,
): ResolvedAccountContext => ({
  authUserId,
  workspaceUserId: authUserId,
  role: "owner",
  status: "active",
  memberEmail: authEmail || "",
  permissions: { ...FULL_OWNER_PERMISSIONS },
  isOwner: true,
  isMember: false,
});

const hasActiveUserPlan = async (authUserId: string): Promise<boolean> => {
  if (!supabaseAdmin) return false;

  const { data, error } = await supabaseAdmin
    .from("user_plans")
    .select("user_id, status")
    .eq("user_id", authUserId)
    .maybeSingle();

  if (error) {
    console.warn("[account-context] hasActiveUserPlan:", error.message);
    return false;
  }

  const row = data as { user_id?: string; status?: string } | null;
  if (!row?.user_id) return false;
  const status = String(row.status || "active").toLowerCase();
  return status === "active";
};

/** Dono com registo em user_plans (inclui contas de teste/manual). */
export const isBillingWorkspaceOwner = async (
  authUserId: string,
): Promise<boolean> => {
  if (!supabaseAdmin) return false;
  const { data, error } = await supabaseAdmin
    .from("user_plans")
    .select("user_id, status")
    .eq("user_id", authUserId)
    .maybeSingle();
  if (error) {
    console.warn("[account-context] isBillingWorkspaceOwner:", error.message);
    return false;
  }
  const row = data as { user_id?: string; status?: string } | null;
  if (!row?.user_id) return false;
  const status = String(row.status || "active").toLowerCase();
  return status === "active";
};

export const resolveWorkspaceOwner = async (
  authUserId: string,
): Promise<string> => {
  if (!supabaseAdmin) return authUserId;

  if (await hasActiveUserPlan(authUserId)) {
    return authUserId;
  }

  const { data, error } = await supabaseAdmin
    .from("account_members")
    .select("owner_user_id")
    .eq("member_user_id", authUserId)
    .eq("status", "active")
    .maybeSingle();

  if (error) {
    console.warn("[account-context] resolveWorkspaceOwner:", error.message);
    return authUserId;
  }

  return (data as { owner_user_id?: string } | null)?.owner_user_id ?? authUserId;
};

export const getAccountContext = async (
  authUserId: string,
  authEmail?: string,
): Promise<ResolvedAccountContext> => {
  if (!supabaseAdmin) {
    return buildSelfOwnerContext(authUserId, authEmail);
  }

  if (await hasActiveUserPlan(authUserId)) {
    return buildSelfOwnerContext(authUserId, authEmail);
  }

  const { data, error } = await supabaseAdmin
    .from("account_members")
    .select(
      "owner_user_id, member_user_id, member_email, role, status, permissions",
    )
    .eq("member_user_id", authUserId)
    .maybeSingle();

  if (error) {
    console.warn("[account-context] getAccountContext:", error.message);
  }

  const row = data as MembershipRow | null;
  if (!row) {
    return buildSelfOwnerContext(authUserId, authEmail);
  }

  const role = row.role === "owner" ? "owner" : "member";
  const permissions = parsePermissions(row.permissions, role);

  return {
    authUserId,
    workspaceUserId: row.owner_user_id,
    role,
    status: row.status === "disabled" ? "disabled" : "active",
    memberEmail: row.member_email || authEmail || "",
    permissions,
    isOwner: role === "owner",
    isMember: role === "member",
  };
};

export const requireTeamManager = async (
  authUserId: string,
): Promise<{ workspaceUserId: string; permissions: AccountPermissions }> => {
  const context = await getAccountContext(authUserId);
  if (context.status !== "active") {
    throw new Error("Conta desativada.");
  }
  if (!context.permissions.can_manage_team) {
    throw new Error("Sem permissão para gerir usuários.");
  }
  return {
    workspaceUserId: context.workspaceUserId,
    permissions: context.permissions,
  };
};

export const assertPermission = (
  permissions: AccountPermissions,
  key: (typeof ACCOUNT_PERMISSION_KEYS)[number],
  message: string,
): void => {
  if (!permissions[key]) {
    throw new Error(message);
  }
};
