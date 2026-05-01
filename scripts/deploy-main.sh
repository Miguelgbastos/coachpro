#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/var/www/coach-pro-ai"
DOC_ROOT="/var/www/html/app"
PM2_APP="coach-backend"
BACKEND_HEALTH_URL="${BACKEND_HEALTH_URL:-http://127.0.0.1:3001/health}"
TMP_BUILD_DIR="$ROOT_DIR/.tmp-build"

echo "==> Deploy from origin/main"
cd "$ROOT_DIR"

if [[ "$(git rev-parse --abbrev-ref HEAD)" != "main" ]]; then
  echo "Erro: branch atual não é main."
  exit 1
fi

# Evita sobrescrever mudanças locais rastreadas durante o rebase/pull.
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Erro: existem mudanças locais rastreadas. Faça commit/stash antes do deploy."
  exit 1
fi

echo "==> Fetch origin"
git fetch origin

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse origin/main)"

if [[ "$LOCAL_SHA" != "$REMOTE_SHA" ]]; then
  echo "==> Sincronizando com origin/main"
  git pull --rebase origin main
fi

echo "==> Instalando dependências (root/server)"
mkdir -p "$TMP_BUILD_DIR"
export TMPDIR="$TMP_BUILD_DIR"
npm ci
(cd server && npm ci)

echo "==> Build frontend + backend"
npm run build:all

echo "==> Publicando frontend em $DOC_ROOT"
rsync -av --delete dist/ "$DOC_ROOT/"

echo "==> Reiniciando backend ($PM2_APP)"
if pm2 describe "$PM2_APP" >/dev/null 2>&1; then
  pm2 restart "$PM2_APP" --update-env
else
  echo "==> Processo PM2 '$PM2_APP' não encontrado; iniciando novo processo"
  pm2 start npm --name "$PM2_APP" --cwd "$ROOT_DIR/server" -- run start
fi

echo "==> Salvando snapshot do PM2"
pm2 save

echo "==> Verificando healthcheck do backend ($BACKEND_HEALTH_URL)"
for attempt in {1..20}; do
  if curl -fsS "$BACKEND_HEALTH_URL" >/dev/null; then
    echo "✅ Backend saudável."
    break
  fi
  if [[ "$attempt" -eq 20 ]]; then
    echo "❌ Backend não respondeu ao healthcheck após múltiplas tentativas."
    pm2 logs "$PM2_APP" --lines 120 --nostream || true
    exit 1
  fi
  sleep 1
done

DEPLOYED_SHA="$(git rev-parse HEAD)"
echo "==> Deploy concluído no commit: $DEPLOYED_SHA"
