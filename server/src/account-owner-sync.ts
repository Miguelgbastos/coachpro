import { supabaseAdmin } from "./supabase-admin.js";
import { FULL_OWNER_PERMISSIONS } from "./types/account-members.js";

const OWNER_PERMISSIONS_JSON = FULL_OWNER_PERMISSIONS;

export const ensureAccountOwnerFromUserPlan = async (
  userId: string,
): Promise<void> => {
  if (!supabaseAdmin || !userId) return;

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.admin.getUserById(userId);

  if (userError || !user?.email) {
    console.warn(
      "[account-owner-sync] não foi possível obter e-mail do owner:",
      userError?.message,
    );
    return;
  }

  const { data: existing, error: existingError } = await supabaseAdmin
    .from("account_members")
    .select("id, owner_user_id, member_user_id, role")
    .eq("member_user_id", userId)
    .maybeSingle();

  if (existingError) {
    console.warn("[account-owner-sync] leitura account_members:", existingError.message);
    return;
  }

  const row = existing as {
    owner_user_id?: string;
    member_user_id?: string;
    role?: string;
  } | null;

  if (
    row &&
    row.role === "member" &&
    row.owner_user_id &&
    row.owner_user_id !== row.member_user_id
  ) {
    return;
  }

  const { error } = await (supabaseAdmin.from("account_members") as any).upsert(
    {
      owner_user_id: userId,
      member_user_id: userId,
      member_email: user.email.toLowerCase(),
      role: "owner",
      status: "active",
      permissions: OWNER_PERMISSIONS_JSON,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "member_user_id" },
  );

  if (error) {
    console.warn("[account-owner-sync] upsert owner:", error.message);
  }
};

export const syncAllAccountOwnersFromUserPlans = async (): Promise<void> => {
  if (!supabaseAdmin) return;

  const { data, error } = await supabaseAdmin
    .from("user_plans")
    .select("user_id")
    .eq("status", "active");

  if (error) {
    console.warn("[account-owner-sync] list user_plans:", error.message);
    return;
  }

  for (const row of data || []) {
    const userId = String((row as { user_id?: string }).user_id || "");
    if (!userId) continue;
    await ensureAccountOwnerFromUserPlan(userId);
  }
};
