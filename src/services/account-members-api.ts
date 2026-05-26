import { supabase } from "../lib/supabase";
import type {
  AccountContext,
  AccountMemberRow,
  AccountPermissions,
} from "../types/account-members";

const API_BASE = import.meta.env.VITE_API_URL || "";

async function getAuthHeaders(): Promise<HeadersInit> {
  if (!supabase) return {};
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export type AccountMemberDto = {
  id: string;
  ownerUserId: string;
  memberUserId: string;
  memberEmail: string;
  role: "owner" | "member";
  status: "active" | "disabled";
  permissions: AccountPermissions;
  createdAt: string;
  updatedAt: string;
};

export async function fetchAccountContext(): Promise<AccountContext | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/api/me/account`, { headers });
    if (!res.ok) return null;
    return (await res.json()) as AccountContext;
  } catch {
    return null;
  }
}

export async function fetchAccountMembers(): Promise<AccountMemberDto[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/account-members`, { headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Erro ao listar usuários.");
  }
  const data = await res.json();
  return data.members ?? [];
}

export async function createAccountMember(input: {
  email: string;
  password: string;
  permissions: AccountPermissions;
}): Promise<AccountMemberDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/account-members`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Erro ao criar usuário.");
  }
  return data.member;
}

export async function updateAccountMember(
  memberId: string,
  input: {
    permissions?: AccountPermissions;
    status?: "active" | "disabled";
    password?: string;
  },
): Promise<AccountMemberDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/account-members/${memberId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Erro ao atualizar usuário.");
  }
  return data.member;
}

export async function deleteAccountMember(memberId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/account-members/${memberId}`, {
    method: "DELETE",
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Erro ao remover usuário.");
  }
}

export type { AccountMemberRow };
