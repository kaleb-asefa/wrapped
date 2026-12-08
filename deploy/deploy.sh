#!/usr/bin/env bash
# Build the web app here and push the app to the server (set up once with setup-server.sh).
# Building on the laptop keeps a 1 GB server from swapping through a Vite build while it serves.
# Usage: deploy/deploy.sh azureuser@20.1.2.3 https://rewind.example.com
set -euo pipefail

HOST=${1:?usage: deploy/deploy.sh user@server https://your.domain}
SITE=${2:?usage: deploy/deploy.sh user@server https://your.domain}
ROOT=$(cd "$(dirname "$0")/.." && pwd)

echo "==> building the web app for $SITE"
cd "$ROOT/Frontend"
[ -d node_modules ] || npm install
VITE_SITE_URL="$SITE" API_PROXY_TARGET=http://127.0.0.1:8000 npm run build

echo "==> copying to $HOST"
rsync -az --delete "$ROOT/deploy/" "$HOST:deploy/"
rsync -az --delete \
  --exclude .venv --exclude data --exclude .env --exclude tests \
  --exclude __pycache__ --exclude .pytest_cache --exclude .ruff_cache \
  "$ROOT/Backend/" "$HOST:/opt/rewind/Backend/"
rsync -az --delete "$ROOT/Frontend/.output/" "$HOST:/opt/rewind/web/"

echo "==> installing Python packages and services, restarting"
# Python lives in /opt so the services' user can run the venv (home folders are private).
ssh "$HOST" bash -s <<'REMOTE'
set -euo pipefail
cd /opt/rewind/Backend
UV_PYTHON_INSTALL_DIR=/opt/rewind/python uv sync --frozen --no-dev -q
sudo install -m 644 ~/deploy/rewind-api.service ~/deploy/rewind-web.service /etc/systemd/system/
for u in api web; do
  sudo install -d "/etc/systemd/system/rewind-$u.service.d"
  bash ~/deploy/limits.sh "$u" | sudo tee "/etc/systemd/system/rewind-$u.service.d/limits.conf" >/dev/null
done
grep -h '^Environment' /etc/systemd/system/rewind-*.service.d/limits.conf
sudo systemctl daemon-reload
sudo systemctl restart rewind-api rewind-web
sleep 3
systemctl is-active rewind-api rewind-web
REMOTE

echo "==> checking $SITE"
curl -fsS -o /dev/null -w "home page: HTTP %{http_code}\n" "$SITE/"
