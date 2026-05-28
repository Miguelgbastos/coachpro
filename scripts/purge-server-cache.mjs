/**
 * Purge volátil de cache no servidor (Supabase + disco temporário).
 * Credenciais Baileys (baileys_auth_*) NÃO são apagadas.
 * Executar a partir de server/: node ../scripts/purge-server-cache.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { existsSync, readFileSync, readdirSync, rmSync, truncateSync } from "fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const loadEnvFile = (filePath) => {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, "utf8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null) {
      process.env[key] = value;
    }
  }
};

loadEnvFile(join(ROOT, "server", ".env"));
loadEnvFile(join(ROOT, ".env"));

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);

const purgeSupabase = async () => {
  if (!supabaseUrl || !serviceKey) {
    log("WARN: SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes — skip DB purge");
    return;
  }

  const db = createClient(supabaseUrl, serviceKey);

  let totalDeleted = 0;
  const instanceIds = new Set();

  const { data: instanceRows, error: instancesErr } = await db
    .from("instances")
    .select("instance_id");

  if (instancesErr) {
    log(`WARN instances: ${instancesErr.message}`);
  } else {
    for (const row of instanceRows ?? []) {
      if (row.instance_id) instanceIds.add(String(row.instance_id));
    }
  }

  const { data: cacheRows, error: cacheSelectErr } = await db
    .from("baileys_message_cache")
    .select("instance_id")
    .limit(5000);

  if (cacheSelectErr) {
    log(`WARN baileys_message_cache list: ${cacheSelectErr.message}`);
  } else {
    for (const row of cacheRows ?? []) {
      if (row.instance_id) instanceIds.add(String(row.instance_id));
    }
  }

  for (const instanceId of instanceIds) {
    const { error: deleteErr, count } = await db
      .from("baileys_message_cache")
      .delete({ count: "exact" })
      .eq("instance_id", instanceId);

    if (deleteErr) {
      log(`ERROR baileys_message_cache (${instanceId}): ${deleteErr.message}`);
      continue;
    }

    totalDeleted += count ?? 0;
    if ((count ?? 0) > 0) {
      log(`OK baileys_message_cache (${instanceId}): ${count} linha(s)`);
    }
  }

  log(`OK baileys_message_cache total: ${totalDeleted} linha(s) removida(s)`);

  const { error: sharesErr, count: sharesCount } = await db
    .from("dashboard_shares")
    .delete({ count: "exact" })
    .lt("expires_at", new Date().toISOString());

  if (sharesErr) {
    log(`WARN dashboard_shares expirados: ${sharesErr.message}`);
  } else {
    log(`OK dashboard_shares expirados: ${sharesCount ?? 0} removido(s)`);
  }
};

const purgeTempDirs = () => {
  const targets = [join(ROOT, ".tmp-build"), join(ROOT, ".tmp")];

  for (const dir of targets) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      try {
        rmSync(full, { recursive: true, force: true });
        log(`OK removido: ${full}`);
      } catch (err) {
        log(`WARN não removeu ${full}: ${err?.message ?? err}`);
      }
    }
  }
};

const purgeDebugLogs = () => {
  const debugLog = join(ROOT, ".cursor", "debug-e67c65.log");
  if (!existsSync(debugLog)) return;
  try {
    truncateSync(debugLog, 0);
    log(`OK truncado: ${debugLog}`);
  } catch {
    try {
      rmSync(debugLog, { force: true });
      log(`OK removido: ${debugLog}`);
    } catch (err) {
      log(`WARN debug log: ${err?.message ?? err}`);
    }
  }
};

await purgeSupabase();
purgeTempDirs();
purgeDebugLogs();
log("Purge concluído.");
