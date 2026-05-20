#!/usr/bin/env bash
set -euo pipefail

APP_PATTERN="${1:-node dist/index.js}"
PID="$(pgrep -f "$APP_PATTERN" | head -1 || true)"

if [[ -z "${PID}" ]]; then
  echo "Processo nao encontrado para pattern: $APP_PATTERN"
  exit 1
fi

echo "Monitorando PID $PID ($APP_PATTERN)"
echo "Pressione Ctrl+C para sair"
echo "timestamp,pid,rss_kb,rss_mb,%mem,etime,cmd"

while true; do
  ps -p "$PID" -o pid=,rss=,%mem=,etime=,cmd= | awk -v now="$(date '+%Y-%m-%d %H:%M:%S')" '
    {
      rss_kb=$2
      rss_mb=rss_kb/1024
      printf "%s,%s,%s,%.1f,%s,%s,%s\n", now, $1, rss_kb, rss_mb, $3, $4, substr($0, index($0,$5))
    }'
  sleep 5
done
