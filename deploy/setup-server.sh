#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server for Rewind. Safe to run again.
# Usage (on the server, from your normal account): sudo bash ~/deploy/setup-server.sh rewind.example.com
set -euo pipefail

DOMAIN=${1:?usage: sudo bash setup-server.sh your.domain}
DEPLOY_USER=${SUDO_USER:?run this with sudo from your normal account, not as root}
HERE=$(cd "$(dirname "$0")" && pwd)

echo "==> 2 GB swap (a 1 GB VM slows down under a spike instead of crashing)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
echo 'vm.swappiness=10' >/etc/sysctl.d/99-rewind.conf
sysctl -q --system

echo "==> packages"
apt-get update -q
apt-get install -y -q caddy rsync curl ca-certificates
# Ubuntu 24.04 ships Node 18; the web server needs 20+.
if ! node --version 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi
if ! command -v uv >/dev/null; then
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
fi

echo "==> user and folders"
id rewind >/dev/null 2>&1 || useradd --system --home-dir /var/lib/rewind --shell /usr/sbin/nologin rewind
install -d -o rewind -g rewind -m 750 /var/lib/rewind
# Code is owned by the deploy user (deploy.sh rsyncs into it) and only read by the services.
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 755 /opt/rewind /opt/rewind/Backend /opt/rewind/web /opt/rewind/python

echo "==> keep system logs for two weeks"
install -d /etc/systemd/journald.conf.d
# Only finished journal files expire, so start a new one daily.
printf '[Journal]\nMaxRetentionSec=14day\nMaxFileSec=1day\n' >/etc/systemd/journald.conf.d/rewind.conf
systemctl restart systemd-journald

echo "==> services"
install -m 644 "$HERE/rewind-api.service" "$HERE/rewind-web.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable rewind-api rewind-web

echo "==> HTTPS for $DOMAIN"
sed "s/^DOMAIN {/$DOMAIN {/" "$HERE/Caddyfile" >/etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload-or-restart caddy

echo
echo "Done. From your laptop, run: deploy/deploy.sh $DEPLOY_USER@<server-ip> https://$DOMAIN"
