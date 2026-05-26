import { supabaseAdmin } from "./supabase-admin.js";
import {
  DEFAULT_MEMBER_PERMISSIONS,
  normalizePermissions,
  type AccountMemberStatus,
  type AccountPermissions,
} from "./types/account-members.js";
import { getAccountContext, requireTeamManager } from "./account-context-service.js";

export type AccountMemberDto = {
  id: string;
  ownerUserId: string;
  memberUserId: string;
  memberEmail: string;
  role: "owner" | "member";
  status: AccountMemberStatus;
  permissions: AccountPermissions;
  createdAt: string;
  updatedAt: string;
};

const mapRow = (row: Record<string, unknown>): AccountMemberDto => ({
  id: String(row.id),
  ownerUserId: String(row.owner_user_id),
  memberUserId: String(row.member_user_id),
  memberEmail: String(row.member_email),
  role: row.role === "owner" ? "owner" : "member",
  status: row.status === "disabled" ? "disabled" : "active",
  permissions: normalizePermissions(
    row.permissions as Partial<AccountPermissions> | null,
    row.role === "owner"
      ? {
          ...DEFAULT_MEMBER_PERMISSIONS,
          can_manage_connections: true,
          can_manage_criteria: true,
          can_manage_team: true,
          can_manage_billing: true,
          can_manage_kommo: true,
        }
      : DEFAULT_MEMBER_PERMISSIONS,
  ),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
});

export const listAccountMembers = async (
  authUserId: string,
): Promise<AccountMemberDto[]> => {
  const { workspaceUserId } = await requireTeamManager(authUserId);
  if (!supabaseAdmin) return [];

  const { data, error } = await supabaseAdmin
    .from("account_members")
    .select("*")
    .eq("owner_user_id", workspaceUserId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []).map((row) => mapRow(row as Record<string, unknown>));
};

export const createAccountMember = async (params: {
  authUserId: string;
  email: string;
  password: string;
  permissions?: Partial<AccountPermissions>;
}): Promise<AccountMemberDto> => {
  const { workspaceUserId } = await requireTeamManager(params.authUserId);
  if (!supabaseAdmin) {
    throw new Error("Supabase admin não configurado.");
  }

  const email = params.email.trim().toLowerCase();
  const password = params.password.trim();
  if (!email.includes("@")) {
    throw new Error("E-mail inválido.");
  }
  if (password.length < 6) {
    throw new Error("A senha deve ter pelo menos 6 caracteres.");
  }

  const { data: createdUser, error: createError } =
    await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createError || !createdUser.user) {
    throw new Error(createError?.message || "Não foi possível criar o usuário.");
  }

  const permissions = normalizePermissions(
    params.permissions,
    DEFAULT_MEMBER_PERMISSIONS,
  );

  const { data, error } = await (supabaseAdmin.from("account_members") as any)
    .insert({
      owner_user_id: workspaceUserId,
      member_user_id: createdUser.user.id,
      member_email: email,
      role: "member",
      status: "active",
      permissions,
      created_by: params.authUserId,
    })
    .select("*")
    .single();

  if (error) {
    await supabaseAdmin.auth.admin.deleteUser(createdUser.user.id);
    throw error;
  }

  return mapRow(data as Record<string, unknown>);
};

export const updateAccountMember = async (params: {
  authUserId: string;
  memberId: string;
  permissions?: Partial<AccountPermissions>;
  status?: AccountMemberStatus;
  password?: string;
}): Promise<AccountMemberDto> => {
  const { workspaceUserId } = await requireTeamManager(params.authUserId);
  if (!supabaseAdmin) {
    throw new Error("Supabase admin não configurado.");
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("account_members")
    .select("*")
    .eq("id", params.memberId)
    .eq("owner_user_id", workspaceUserId)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!existing) {
    throw new Error("Usuário não encontrado.");
  }

  const row = existing as Record<string, unknown>;
  if (row.role === "owner") {
    throw new Error("Não é possível editar o administrador principal.");
  }

  if (params.password?.trim()) {
    if (params.password.trim().length < 6) {
      throw new Error("A senha deve ter pelo menos 6 caracteres.");
    }
    const { error: passwordError } = await supabaseAdmin.auth.admin.updateUserById(
      String(row.member_user_id),
      { password: params.password.trim() },
    );
    if (passwordError) throw passwordError;
  }

  const nextPermissions = params.permissions
    ? normalizePermissions(
        params.permissions,
        normalizePermissions(
          row.permissions as Partial<AccountPermissions> | null,
          DEFAULT_MEMBER_PERMISSIONS,
        ),
      )
    : normalizePermissions(
        row.permissions as Partial<AccountPermissions> | null,
        DEFAULT_MEMBER_PERMISSIONS,
      );

  const patch: Record<string, unknown> = {
    permissions: nextPermissions,
    updated_at: new Date().toISOString(),
  };
  if (params.status) {
    patch.status = params.status;
  }

  const { data, error } = await (supabaseAdmin.from("account_members") as any)
    .update(patch)
    .eq("id", params.memberId)
    .select("*")
    .single();

  if (error) throw error;
  return mapRow(data as Record<string, unknown>);
};

export const deleteAccountMember = async (params: {
  authUserId: string;
  memberId: string;
}): Promise<void> => {
  const { workspaceUserId } = await requireTeamManager(params.authUserId);
  if (!supabaseAdmin) {
    throw new Error("Supabase admin não configurado.");
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("account_members")
    .select("member_user_id, role")
    .eq("id", params.memberId)
    .eq("owner_user_id", workspaceUserId)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!existing) {
    throw new Error("Usuário não encontrado.");
  }

  const row = existing as { member_user_id: string; role: string };
  if (row.role === "owner") {
    throw new Error("Não é possível remover o administrador principal.");
  }

  const { error: deleteRowError } = await supabaseAdmin
    .from("account_members")
    .delete()
    .eq("id", params.memberId);

  if (deleteRowError) throw deleteRowError;

  await supabaseAdmin.auth.admin.deleteUser(row.member_user_id);
};

export { getAccountContext };
