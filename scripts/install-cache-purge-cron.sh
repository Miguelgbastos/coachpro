#!/usr/bin/env bash
# Instala cron diário às 03:00 (America/New_York) para purge de cache do servidor.
set -euo pipefail

CRON_LINE='0 3 * * * TZ=America/New_York /var/www/coach-pro-ai/scripts/cache-purge-nightly.sh'
MARKER="# coachpro-cache-purge-nightly"

chmod +x /var/www/coach-pro-ai/scripts/cache-purge-nightly.sh
chmod +x /var/www/coach-pro-ai/scripts/purge-server-cache.mjs

EXISTING="$(crontab -l 2>/dev/null || true)"
if echo "$EXISTING" | grep -Fq "$MARKER"; then
  echo "Cron já instalado."
  echo "$EXISTING" | grep -F "$MARKER" -A1 || true
  exit 0
fi

{
  echo "$EXISTING" | sed '/^$/d'
  echo "$MARKER"
  echo "$CRON_LINE"
} | crontab -

echo "Cron instalado:"
crontab -l | grep -F "$MARKER" -A1
