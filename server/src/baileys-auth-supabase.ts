/**
 * Auth state do Baileys persistido no Supabase (substitui useMultiFileAuthState em produção).
 * Conforme documentação: https://baileys.wiki/docs/socket/connecting
 */
import { initAuthCreds, BufferJSON, proto } from "baileys";
import type { AuthenticationCreds, SignalDataTypeMap } from "baileys";
import { supabaseAdmin } from "./supabase-admin.js";

const TABLE_CREDS = "baileys_auth_creds";
const TABLE_KEYS = "baileys_auth_keys";

/** Supabase sem tipagem das tabelas baileys_* (evita never) */
const db = supabaseAdmin as { from(table: string): any } | null;

function serializeForDb(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, BufferJSON.replacer as (key: string, value: unknown) => unknown));
}

function deserializeFromDb(value: unknown): unknown {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value), BufferJSON.reviver as (key: string, value: unknown) => unknown);
}

/**
 * Carrega o auth state (creds + keys) do Supabase para uma instância.
 * Se não existir creds, retorna initAuthCreds() e keys vazias.
 */
export async function loadAuthState(instanceId: string): Promise<{
  state: { creds: AuthenticationCreds; keys: SignalKeyStoreSupabase };
  saveCreds: () => Promise<void>;
}> {
  let creds: AuthenticationCreds;

  if (db) {
    const { data, error } = await db
      .from(TABLE_CREDS)
      .select("creds")
      .eq("instance_id", instanceId)
      .maybeSingle();

    if (!error && data?.creds) {
      creds = deserializeFromDb(data.creds) as AuthenticationCreds;
    } else {
      creds = initAuthCreds();
    }
  } else {
    creds = initAuthCreds();
  }

  const keys = createSupabaseKeyStore(instanceId);

  const saveCreds = async (): Promise<void> => {
    if (!db) return;
    const payload = serializeForDb(creds);
    await db.from(TABLE_CREDS).upsert(
      {
        instance_id: instanceId,
        creds: payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "instance_id" },
    );
  };

  return { state: { creds, keys }, saveCreds };
}

/** Store de chaves que persiste no Supabase (keys.get / keys.set) */
export interface SignalKeyStoreSupabase {
  get<T extends keyof SignalDataTypeMap>(
    type: T,
    ids: string[],
  ): Promise<{ [id: string]: SignalDataTypeMap[T] }>;
  set(data: SignalDataSetSupabase): Promise<void>;
}

type SignalDataSetSupabase = {
  [T in keyof SignalDataTypeMap]?: {
    [id: string]: SignalDataTypeMap[T] | null;
  };
};

function createSupabaseKeyStore(instanceId: string): SignalKeyStoreSupabase {
  return {
    async get(type, ids) {
      if (!db || ids.length === 0) return {};

      const { data, error } = await db
        .from(TABLE_KEYS)
        .select("key_id, value")
        .eq("instance_id", instanceId)
        .eq("key_type", type)
        .in("key_id", ids);

      if (error) return {};

      const result: Record<string, unknown> = {};
      for (const row of data || []) {
        const r = row as { key_id: string; value: unknown };
        const value = r.value != null ? deserializeFromDb(r.value) : null;
        if (value != null) {
          if (type === "app-state-sync-key") {
            result[r.key_id] = proto.Message.AppStateSyncKeyData.fromObject(
              value as Record<string, unknown>,
            );
          } else {
            result[r.key_id] = value;
          }
        }
      }
      return result as { [id: string]: SignalDataTypeMap[typeof type] };
    },

    async set(data) {
      if (!db) return;

      const rows: Array<{
        instance_id: string;
        key_type: string;
        key_id: string;
        value: unknown;
        updated_at: string;
      }> = [];
      const toDelete: Array<{ instance_id: string; key_type: string; key_id: string }> = [];

      for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
        const map = data[category];
        if (!map || typeof map !== "object") continue;
        for (const id of Object.keys(map)) {
          const value = map[id];
          if (value === null || value === undefined) {
            toDelete.push({ instance_id: instanceId, key_type: category, key_id: id });
          } else {
            const serialized = serializeForDb(value);
            rows.push({
              instance_id: instanceId,
              key_type: category,
              key_id: id,
              value: serialized,
              updated_at: new Date().toISOString(),
            });
          }
        }
      }

      if (toDelete.length > 0) {
        for (const d of toDelete) {
          await db
            .from(TABLE_KEYS)
            .delete()
            .eq("instance_id", d.instance_id)
            .eq("key_type", d.key_type)
            .eq("key_id", d.key_id);
        }
      }
      if (rows.length > 0) {
        await db.from(TABLE_KEYS).upsert(rows, {
          onConflict: "instance_id,key_type,key_id",
        });
      }
    },
  };
}

/**
 * Migra auth state de arquivos (useMultiFileAuthState) para Supabase.
 * Chamar quando existir pasta auth/<instanceId>/ mas não existir linha em baileys_auth_creds.
 */
export async function migrateFileAuthToSupabase(
  instanceId: string,
  state: { creds: AuthenticationCreds; keys: SignalKeyStoreSupabase },
  saveCreds: () => Promise<void>,
): Promise<void> {
  await saveCreds();
}

/** Tipos de chave Signal (para migração a partir de nomes de arquivo) */
const KEY_TYPES_BY_LENGTH = [
  "app-state-sync-version",
  "app-state-sync-key",
  "sender-key-memory",
  "device-list",
  "lid-mapping",
  "sender-key",
  "pre-key",
  "session",
  "tctoken",
];

/**
 * Migra chaves do disco (pasta useMultiFileAuthState) para Supabase.
 * Lê arquivos tipo-id.json e insere em baileys_auth_keys.
 */
export async function migrateKeysFromFiles(
  instanceId: string,
  folderPath: string,
  readDirSync: (path: string) => string[],
  readFileSync: (path: string, encoding: "utf-8") => string,
  joinPath: (...parts: string[]) => string,
): Promise<void> {
  if (!db) return;
  const files = readDirSync(folderPath).filter(
    (f) => f.endsWith(".json") && f !== "creds.json",
  );
  const data: Record<string, Record<string, unknown>> = {};
  for (const file of files) {
    const base = file.replace(/\.json$/, "");
    let type: string | null = null;
    let id: string | null = null;
    for (const t of KEY_TYPES_BY_LENGTH) {
      if (base.startsWith(t + "-")) {
        type = t;
        id = base.slice(t.length + 1);
        break;
      }
    }
    if (!type || id == null) continue;
    try {
      const raw = readFileSync(joinPath(folderPath, file), "utf-8");
      const value = JSON.parse(
        raw,
        BufferJSON.reviver as (key: string, value: unknown) => unknown,
      );
      if (!data[type]) data[type] = {};
      data[type][id] = value;
    } catch {
      /* ignore */
    }
  }
  const store = createSupabaseKeyStore(instanceId);
  if (Object.keys(data).length > 0) {
    await store.set(data as SignalDataSetSupabase);
  }
}

/** Persiste creds no Supabase (para migração a partir de arquivo) */
export async function saveCredsForMigration(
  instanceId: string,
  creds: AuthenticationCreds,
): Promise<void> {
  if (!db) return;
  const payload = serializeForDb(creds);
  await db.from(TABLE_CREDS).upsert(
    {
      instance_id: instanceId,
      creds: payload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "instance_id" },
  );
}
