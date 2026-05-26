import { supabaseAdmin } from "./supabase-admin.js";
import {
  DEFAULT_MEMBER_PERMISSIONS,
  normalizePermissions,
  type AccountMemberStatus,
  type AccountPermissions,
} from "./types/account-members.js";
import { getAccountContext, requireTeamManager } from "./account-context-service.js";

export class AccountMembersServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "AccountMembersServiceError";
    this.statusCode = statusCode;
  }
}

const isEmailAlreadyRegisteredError = (message: string): boolean => {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("already been registered") ||
    normalized.includes("already registered") ||
    normalized.includes("user already registered")
  );
};

const findAuthUserByEmail = async (
  email: string,
): Promise<{ id: string; email: string } | null> => {
  if (!supabaseAdmin) return null;

  let page = 1;
  const perPage = 200;

  while (page <= 20) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new AccountMembersServiceError(500, error.message);
    }

    const match = data.users.find(
      (user) => user.email?.trim().toLowerCase() === email,
    );
    if (match?.id && match.email) {
      return { id: match.id, email: match.email };
    }

    if (data.users.length < perPage) break;
    page += 1;
  }

  return null;
};

const getMembershipByMemberUserId = async (memberUserId: string) => {
  if (!supabaseAdmin) return null;

  const { data, error } = await supabaseAdmin
    .from("account_members")
    .select("*")
    .eq("member_user_id", memberUserId)
    .maybeSingle();

  if (error) {
    throw new AccountMembersServiceError(500, error.message);
  }

  return data as Record<string, unknown> | null;
};

const assertMemberCanBeLinked = (
  membership: Record<string, unknown> | null,
  workspaceUserId: string,
  memberUserId: string,
): void => {
  if (!membership) return;

  const ownerUserId = String(membership.owner_user_id || "");
  const role = String(membership.role || "");
  const existingMemberUserId = String(membership.member_user_id || "");

  if (
    role === "owner" &&
    ownerUserId === existingMemberUserId &&
    existingMemberUserId !== workspaceUserId
  ) {
    throw new AccountMembersServiceError(
      409,
      "Este e-mail já possui conta própria no Coach Pro.",
    );
  }

  if (ownerUserId !== workspaceUserId) {
    throw new AccountMembersServiceError(
      409,
      "Este e-mail já está associado a outra conta.",
    );
  }
};

const upsertWorkspaceMember = async (params: {
  workspaceUserId: string;
  memberUserId: string;
  email: string;
  permissions: AccountPermissions;
  createdBy: string;
}): Promise<AccountMemberDto> => {
  if (!supabaseAdmin) {
    throw new AccountMembersServiceError(500, "Supabase admin não configurado.");
  }

  const existing = await getMembershipByMemberUserId(params.memberUserId);
  assertMemberCanBeLinked(existing, params.workspaceUserId, params.memberUserId);

  if (
    existing &&
    String(existing.owner_user_id) === params.workspaceUserId &&
    String(existing.role) === "member"
  ) {
    const { data, error } = await (supabaseAdmin.from("account_members") as any)
      .update({
        member_email: params.email,
        permissions: params.permissions,
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error) {
      throw new AccountMembersServiceError(500, error.message);
    }

    return mapRow(data as Record<string, unknown>);
  }

  const { data, error } = await (supabaseAdmin.from("account_members") as any)
    .insert({
      owner_user_id: params.workspaceUserId,
      member_user_id: params.memberUserId,
      member_email: params.email,
      role: "member",
      status: "active",
      permissions: params.permissions,
      created_by: params.createdBy,
    })
    .select("*")
    .single();

  if (error) {
    throw new AccountMembersServiceError(500, error.message);
  }

  return mapRow(data as Record<string, unknown>);
};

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
    throw new AccountMembersServiceError(500, "Supabase admin não configurado.");
  }

  const email = params.email.trim().toLowerCase();
  const password = params.password.trim();
  if (!email.includes("@")) {
    throw new AccountMembersServiceError(400, "E-mail inválido.");
  }
  if (password.length < 6) {
    throw new AccountMembersServiceError(400, "A senha deve ter pelo menos 6 caracteres.");
  }

  const permissions = normalizePermissions(
    params.permissions,
    DEFAULT_MEMBER_PERMISSIONS,
  );

  let memberUserId: string | null = null;

  const { data: createdUser, error: createError } =
    await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createError) {
    if (!isEmailAlreadyRegisteredError(createError.message)) {
      throw new AccountMembersServiceError(400, createError.message);
    }

    const existingUser = await findAuthUserByEmail(email);
    if (!existingUser) {
      throw new AccountMembersServiceError(
        409,
        "Este e-mail já está registado, mas não foi possível localizar o usuário.",
      );
    }

    memberUserId = existingUser.id;

    const { error: passwordError } = await supabaseAdmin.auth.admin.updateUserById(
      memberUserId,
      { password },
    );
    if (passwordError) {
      throw new AccountMembersServiceError(400, passwordError.message);
    }
  } else if (!createdUser.user) {
    throw new AccountMembersServiceError(500, "Não foi possível criar o usuário.");
  } else {
    memberUserId = createdUser.user.id;
  }

  return upsertWorkspaceMember({
    workspaceUserId,
    memberUserId,
    email,
    permissions,
    createdBy: params.authUserId,
  });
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
