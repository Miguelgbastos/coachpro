#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/var/www/coach-pro-ai"
DOC_ROOT="/var/www/html/app"
PM2_APP="coach-backend"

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
npm ci
(cd server && npm ci)

echo "==> Build frontend + backend"
npm run build:all

echo "==> Publicando frontend em $DOC_ROOT"
rsync -av --delete dist/ "$DOC_ROOT/"

echo "==> Reiniciando backend ($PM2_APP)"
pm2 restart "$PM2_APP" --update-env

DEPLOYED_SHA="$(git rev-parse HEAD)"
echo "==> Deploy concluído no commit: $DEPLOYED_SHA"
