#!/usr/bin/env bash
set -euo pipefail

# Garantir PATH mínimo (alguns ambientes / cron / npm não expõem /usr/bin).
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

ROOT_DIR="/var/www/coach-pro-ai"
DOC_ROOT="/var/www/html/app"
PM2_APP="coach-backend"
BACKEND_HEALTH_URL="${BACKEND_HEALTH_URL:-http://127.0.0.1:3001/health}"
TMP_BUILD_DIR="$ROOT_DIR/.tmp-build"

# Healthcheck HTTP sem depender só de curl (pode faltar no PATH mesmo com pacote instalado).
http_ok() {
  local url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS "$url" >/dev/null && return 0
    return 1
  fi
  if [[ -x /usr/bin/curl ]]; then
    /usr/bin/curl -fsS "$url" >/dev/null && return 0
    return 1
  fi
  if command -v wget >/dev/null 2>&1; then
    wget -qO- "$url" >/dev/null 2>&1 && return 0
    return 1
  fi
  node -e '
    const http = require("http");
    const https = require("https");
    const u = new URL(process.argv[1]);
    const mod = u.protocol === "https:" ? https : http;
    const opts = {
      hostname: u.hostname,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: u.pathname + u.search,
      method: "GET",
      timeout: 8000,
    };
    const req = mod.request(opts, (res) => process.exit(res.statusCode === 200 ? 0 : 1));
    req.on("error", () => process.exit(1));
    req.end();
  ' "$url"
}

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
  if http_ok "$BACKEND_HEALTH_URL"; then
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
