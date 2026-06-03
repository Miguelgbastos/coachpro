import { supabaseAdmin } from "./supabase-admin.js";
import { getAccountContext } from "./account-context-service.js";
import {
  DEFAULT_MEMBER_PERMISSIONS,
  normalizePermissions,
  type AccountPermissions,
} from "./types/account-members.js";

export type KommoWidgetUserMapping = {
  kommo_user_id: number;
  kommo_user_name: string;
  coachpro_user_id: string;
  coachpro_email: string;
};

export type KommoWidgetMemberOption = {
  user_id: string;
  email: string;
  role: "owner" | "member";
  status: "active" | "disabled";
  permissions: AccountPermissions;
  can_run_analysis: boolean;
  label: string;
};

export type KommoCrmUserOption = {
  id: number;
  name: string;
  email: string | null;
  is_active: boolean;
};

const normalizeMappings = (raw: unknown): KommoWidgetUserMapping[] => {
  if (!Array.isArray(raw)) return [];
  const out: KommoWidgetUserMapping[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const kommoUserId = Number(row.kommo_user_id);
    const coachproUserId = String(row.coachpro_user_id ?? "").trim();
    if (!Number.isFinite(kommoUserId) || kommoUserId <= 0 || !coachproUserId) continue;
    out.push({
      kommo_user_id: kommoUserId,
      kommo_user_name: String(row.kommo_user_name ?? "").trim() || `Usuário ${kommoUserId}`,
      coachpro_user_id: coachproUserId,
      coachpro_email: String(row.coachpro_email ?? "").trim(),
    });
  }
  return out;
};

const getInstallationBySubdomain = async (
  subdomain: string,
  workspaceUserId: string,
): Promise<{ id: string; mappings: KommoWidgetUserMapping[] } | null> => {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin
    .from("kommo_oauth_installations")
    .select("id, widget_user_mappings, coachpro_user_id, status")
    .eq("kommo_subdomain", subdomain)
    .eq("coachpro_user_id", workspaceUserId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: String((data as { id: string }).id),
    mappings: normalizeMappings(
      (data as { widget_user_mappings?: unknown }).widget_user_mappings,
    ),
  };
};

export const listKommoWidgetMemberOptions = async (
  workspaceUserId: string,
  ownerEmail?: string,
): Promise<KommoWidgetMemberOption[]> => {
  if (!supabaseAdmin) return [];

  const options: KommoWidgetMemberOption[] = [
    {
      user_id: workspaceUserId,
      email: ownerEmail || "",
      role: "owner",
      status: "active",
      permissions: normalizePermissions(null, DEFAULT_MEMBER_PERMISSIONS),
      can_run_analysis: true,
      label: ownerEmail ? `${ownerEmail} (Administrador)` : "Administrador da conta",
    },
  ];

  const { data, error } = await supabaseAdmin
    .from("account_members")
    .select(
      "member_user_id, member_email, role, status, permissions",
    )
    .eq("owner_user_id", workspaceUserId)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (error) throw error;

  for (const row of data || []) {
    const r = row as {
      member_user_id?: string;
      member_email?: string;
      role?: string;
      status?: string;
      permissions?: Partial<AccountPermissions>;
    };
    const permissions = normalizePermissions(r.permissions);
    if (!permissions.can_run_analysis) continue;
    const email = String(r.member_email ?? "").trim();
    options.push({
      user_id: String(r.member_user_id ?? "").trim(),
      email,
      role: "member",
      status: "active",
      permissions,
      can_run_analysis: true,
      label: email ? `${email} (Membro)` : "Membro da equipe",
    });
  }

  return options.filter((o) => o.user_id.length > 0);
};

const parseKommoUserRow = (raw: unknown): KommoCrmUserOption | null => {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = Number(row.id);
  if (!Number.isFinite(id) || id <= 0) return null;

  const name = String(row.name ?? row.login ?? "").trim() || `Usuário ${id}`;
  const email =
    typeof row.email === "string" && row.email.trim()
      ? row.email.trim()
      : null;
  const rights = row.rights as { is_active?: boolean } | undefined;
  const isActive = rights?.is_active === true;

  return { id, name, email, is_active: isActive };
};

const resolveKommoNextUrl = (baseUrl: string, href: string): string => {
  const trimmed = href.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  const base = baseUrl.replace(/\/+$/, "");
  return trimmed.startsWith("/") ? `${base}${trimmed}` : `${base}/${trimmed}`;
};

const dedupeKommoCrmUsers = (
  users: KommoCrmUserOption[],
): KommoCrmUserOption[] => {
  const byId = new Map<number, KommoCrmUserOption>();
  for (const user of users) {
    if (!user.is_active) continue;
    if (!byId.has(user.id)) {
      byId.set(user.id, user);
    }
  }

  const sorted = [...byId.values()].sort((a, b) => a.id - b.id);
  const seenEmails = new Set<string>();
  const seenNames = new Set<string>();
  const result: KommoCrmUserOption[] = [];

  for (const user of sorted) {
    const emailKey = user.email?.trim().toLowerCase() ?? "";
    if (emailKey && seenEmails.has(emailKey)) continue;

    const nameKey = user.name.trim().toLowerCase();
    if (nameKey && seenNames.has(nameKey)) continue;

    if (emailKey) seenEmails.add(emailKey);
    if (nameKey) seenNames.add(nameKey);
    result.push(user);
  }

  return result.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
};

export const listKommoCrmUsers = async (params: {
  baseUrl: string;
  bearerToken: string;
}): Promise<KommoCrmUserOption[]> => {
  const baseUrl = params.baseUrl.replace(/\/+$/, "");
  const headers = {
    Authorization: `Bearer ${params.bearerToken}`,
    Accept: "application/json",
  };

  const collected: KommoCrmUserOption[] = [];
  let nextUrl: string | null = `${baseUrl}/api/v4/users?limit=250`;

  while (nextUrl) {
    const response = await fetch(nextUrl, { headers });
    const raw = await response.text();
    let data: unknown = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }

    if (!response.ok) {
      const message =
        typeof data === "object" &&
        data &&
        "detail" in data &&
        typeof (data as { detail?: string }).detail === "string"
          ? String((data as { detail: string }).detail)
          : `Falha ao listar usuários Kommo (HTTP ${response.status}).`;
      throw new Error(message);
    }

    const embedded =
      typeof data === "object" && data && "_embedded" in data
        ? (data as { _embedded?: { users?: unknown[] } })._embedded?.users
        : null;
    const users = Array.isArray(embedded) ? embedded : [];

    for (const row of users) {
      const parsed = parseKommoUserRow(row);
      if (parsed) collected.push(parsed);
    }

    const nextHref =
      typeof data === "object" &&
      data &&
      "_links" in data &&
      typeof (data as { _links?: { next?: { href?: string } } })._links?.next
        ?.href === "string"
        ? String(
            (data as { _links: { next: { href: string } } })._links.next.href,
          )
        : "";
    nextUrl = nextHref ? resolveKommoNextUrl(baseUrl, nextHref) : null;
  }

  return dedupeKommoCrmUsers(collected);
};

export const getKommoWidgetUserMappings = async (
  subdomain: string,
  workspaceUserId: string,
): Promise<KommoWidgetUserMapping[]> => {
  const inst = await getInstallationBySubdomain(subdomain, workspaceUserId);
  return inst?.mappings ?? [];
};

export const saveKommoWidgetUserMappings = async (params: {
  subdomain: string;
  workspaceUserId: string;
  mappings: KommoWidgetUserMapping[];
}): Promise<KommoWidgetUserMapping[]> => {
  if (!supabaseAdmin) {
    throw new Error("Supabase não configurado.");
  }

  const inst = await getInstallationBySubdomain(
    params.subdomain,
    params.workspaceUserId,
  );
  if (!inst?.id) {
    throw new Error(
      "OAuth Kommo não encontrado para esta conta. Conecte o OAuth nas configurações.",
    );
  }

  const allowedMembers = await listKommoWidgetMemberOptions(params.workspaceUserId);
  const allowedIds = new Set(allowedMembers.map((m) => m.user_id));

  const sanitized = params.mappings
    .filter((m) => allowedIds.has(m.coachpro_user_id))
    .map((m) => ({
      kommo_user_id: m.kommo_user_id,
      kommo_user_name: m.kommo_user_name,
      coachpro_user_id: m.coachpro_user_id,
      coachpro_email: m.coachpro_email,
    }));

  const { error } = await (supabaseAdmin as any)
    .from("kommo_oauth_installations")
    .update({ widget_user_mappings: sanitized })
    .eq("id", inst.id);

  if (error) throw error;
  return sanitized;
};

export const resolveMappedCoachProUserId = async (params: {
  subdomain: string;
  workspaceUserId: string;
  kommoUserId: number;
}): Promise<string | null> => {
  if (!Number.isFinite(params.kommoUserId) || params.kommoUserId <= 0) {
    return null;
  }
  const mappings = await getKommoWidgetUserMappings(
    params.subdomain,
    params.workspaceUserId,
  );
  const hit = mappings.find((m) => m.kommo_user_id === params.kommoUserId);
  return hit?.coachpro_user_id ?? null;
};

export const resolveWidgetActor = async (params: {
  authUserId: string | null;
  authEmail?: string;
  subdomain: string;
  kommoUserId?: number | null;
}): Promise<{
  workspaceUserId: string;
  actorUserId: string;
  permissions: AccountPermissions;
  canRunAnalysis: boolean;
  isOwner: boolean;
  isMember: boolean;
  resolvedVia: "jwt" | "mapping" | "owner_fallback";
}> => {
  const subdomain = String(params.subdomain || "").trim();
  if (!subdomain) {
    throw new Error("Subdomínio Kommo ausente.");
  }

  let sharedOwnerUserId: string | null = null;
  if (supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from("kommo_oauth_installations")
      .select("coachpro_user_id")
      .eq("kommo_subdomain", subdomain)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    sharedOwnerUserId = String(
      (data as { coachpro_user_id?: string } | null)?.coachpro_user_id ?? "",
    ).trim() || null;
  }

  if (params.authUserId) {
    const context = await getAccountContext(params.authUserId, params.authEmail);
    if (context.status === "disabled") {
      throw new Error("Conta desativada.");
    }
    const canRun = context.permissions.can_run_analysis === true;
    return {
      workspaceUserId: context.workspaceUserId,
      actorUserId: params.authUserId,
      permissions: context.permissions,
      canRunAnalysis: canRun,
      isOwner: context.isOwner,
      isMember: context.isMember,
      resolvedVia: "jwt",
    };
  }

  const ownerId = sharedOwnerUserId;
  if (!ownerId) {
    throw new Error("Conta Kommo sem vínculo Coach Pro ativo.");
  }

  const kommoUserId = Number(params.kommoUserId);
  if (Number.isFinite(kommoUserId) && kommoUserId > 0) {
    const mapped = await resolveMappedCoachProUserId({
      subdomain,
      workspaceUserId: ownerId,
      kommoUserId,
    });
    if (mapped) {
      const context = await getAccountContext(mapped);
      if (context.status === "disabled") {
        throw new Error("Usuário Coach Pro associado está desativado.");
      }
      return {
        workspaceUserId: context.workspaceUserId,
        actorUserId: mapped,
        permissions: context.permissions,
        canRunAnalysis: context.permissions.can_run_analysis === true,
        isOwner: context.isOwner,
        isMember: context.isMember,
        resolvedVia: "mapping",
      };
    }
  }

  const ownerContext = await getAccountContext(ownerId);
  return {
    workspaceUserId: ownerContext.workspaceUserId,
    actorUserId: ownerId,
    permissions: ownerContext.permissions,
    canRunAnalysis: ownerContext.permissions.can_run_analysis === true,
    isOwner: true,
    isMember: false,
    resolvedVia: "owner_fallback",
  };
};
