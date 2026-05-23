import fs from "node:fs/promises";
import path from "node:path";
import { supabaseAdmin } from "./supabase-admin.js";

export type KommoLeadsSyncState = {
  user_id: string;
  completed_at: string | null;
  next_page: number;
  total_synced: number;
  last_sync_at: string | null;
  last_error: string | null;
};

const defaultState = (userId: string): KommoLeadsSyncState => ({
  user_id: userId,
  completed_at: null,
  next_page: 1,
  total_synced: 0,
  last_sync_at: null,
  last_error: null,
});

const stateDir = (): string =>
  path.join(process.cwd(), "data", "kommo-leads-sync-state");

const filePathForUser = (userId: string): string =>
  path.join(stateDir(), `${userId}.json`);

let tableAvailable: boolean | null = null;

const checkTableAvailable = async (): Promise<boolean> => {
  if (tableAvailable !== null) return tableAvailable;
  if (!supabaseAdmin) {
    tableAvailable = false;
    return false;
  }
  const db = supabaseAdmin as any;
  const { error } = await db
    .from("kommo_leads_sync_state")
    .select("user_id")
    .limit(1);
  tableAvailable = !error;
  if (error) {
    console.warn(
      "[kommo-leads-sync-state] Tabela kommo_leads_sync_state ausente — usando ficheiro local. Execute scripts/sql/kommo-leads-sync-state.sql no Supabase.",
    );
  }
  return tableAvailable;
};

const readFileState = async (userId: string): Promise<KommoLeadsSyncState | null> => {
  try {
    const raw = await fs.readFile(filePathForUser(userId), "utf8");
    const parsed = JSON.parse(raw) as KommoLeadsSyncState;
    return { ...defaultState(userId), ...parsed, user_id: userId };
  } catch {
    return null;
  }
};

const writeFileState = async (state: KommoLeadsSyncState): Promise<void> => {
  await fs.mkdir(stateDir(), { recursive: true });
  await fs.writeFile(filePathForUser(state.user_id), JSON.stringify(state, null, 2));
};

const inferStateFromConversations = async (
  userId: string,
): Promise<KommoLeadsSyncState | null> => {
  if (!supabaseAdmin) return null;
  const db = supabaseAdmin as any;
  const { count } = await db
    .from("conversations")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("instance_id", "kommo")
    .eq("last_message", "Kommo · lead (metadados da API)");
  if (typeof count !== "number" || count <= 0) return null;
  return {
    ...defaultState(userId),
    next_page: Math.max(1, Math.floor(count / 250) + 1),
    total_synced: count,
  };
};

export const getKommoLeadsSyncState = async (
  userId: string,
): Promise<KommoLeadsSyncState> => {
  if (await checkTableAvailable()) {
    const db = supabaseAdmin as any;
    const { data, error } = await db
      .from("kommo_leads_sync_state")
      .select(
        "user_id, completed_at, next_page, total_synced, last_sync_at, last_error",
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (!error && data) {
      return {
        user_id: userId,
        completed_at: data.completed_at ?? null,
        next_page: Math.max(1, Number(data.next_page) || 1),
        total_synced: Number(data.total_synced) || 0,
        last_sync_at: data.last_sync_at ?? null,
        last_error: data.last_error ?? null,
      };
    }
  }

  const fromFile = await readFileState(userId);
  if (fromFile) return fromFile;

  const inferred = await inferStateFromConversations(userId);
  if (inferred) return inferred;

  return defaultState(userId);
};

export const isKommoLeadsSyncComplete = (state: KommoLeadsSyncState): boolean =>
  Boolean(state.completed_at);

export const saveKommoLeadsSyncState = async (
  state: KommoLeadsSyncState,
): Promise<void> => {
  if (await checkTableAvailable()) {
    const db = supabaseAdmin as any;
    const { error } = await db.from("kommo_leads_sync_state").upsert(
      {
        user_id: state.user_id,
        completed_at: state.completed_at,
        next_page: state.next_page,
        total_synced: state.total_synced,
        last_sync_at: state.last_sync_at,
        last_error: state.last_error,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (!error) {
      await writeFileState(state);
      return;
    }
    console.warn("[kommo-leads-sync-state] save DB failed:", error.message);
  }

  await writeFileState(state);
};

export const resetKommoLeadsSyncState = async (userId: string): Promise<void> => {
  await saveKommoLeadsSyncState(defaultState(userId));
};
