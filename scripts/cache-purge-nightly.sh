#!/usr/bin/env bash
# Purge diário de caches voláteis do servidor Coach Pro.
# Agendado para 03:00 horário dos EUA (America/New_York).
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

ROOT_DIR="/var/www/coach-pro-ai"
LOG_FILE="${LOG_FILE:-/var/log/coachpro-cache-purge.log}"
PM2_APP="${PM2_APP:-coach-backend}"
TMP_BUILD="$ROOT_DIR/.tmp-build"

mkdir -p "$(dirname "$LOG_FILE")"
mkdir -p "$TMP_BUILD"
export TMPDIR="$TMP_BUILD"

{
  echo "==> Início purge $(date -Iseconds) TZ=${TZ:-system}"

  echo "==> Supabase + disco temporário"
  (cd "$ROOT_DIR/server" && node "$ROOT_DIR/scripts/purge-server-cache.mjs")

  echo "==> Reiniciando backend ($PM2_APP) — limpa caches em memória"
  if pm2 describe "$PM2_APP" >/dev/null 2>&1; then
    pm2 restart "$PM2_APP" --update-env
    pm2 save
  else
    echo "WARN: processo PM2 '$PM2_APP' não encontrado"
  fi

  echo "==> Purge concluído $(date -Iseconds)"
} >> "$LOG_FILE" 2>&1
