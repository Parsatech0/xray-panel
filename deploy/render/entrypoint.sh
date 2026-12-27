#!/bin/sh
# Container entrypoint for the Render (Docker) deployment.
# - seeds the SQLite database (admin/admin 123456, Xray Edge inbound, parsa client)
# - starts Xray via the systemctl shim
# - runs the FastAPI panel on 127.0.0.1:8000
# - runs nginx on $PORT, routing /ws to Xray and / to the panel
set -eu

mkdir -p /data /usr/local/etc/xray /var/log/xray /run

export DATABASE_URL="${DATABASE_URL:-sqlite:////data/xray_panel.db}"
export XRAY_BIN_PATH="${XRAY_BIN_PATH:-/usr/local/bin/xray}"
export XRAY_CONFIG_PATH="${XRAY_CONFIG_PATH:-/usr/local/etc/xray/config.json}"
export XRAY_STATS_ENABLED="${XRAY_STATS_ENABLED:-true}"
export XRAY_API_HOST="${XRAY_API_HOST:-127.0.0.1}"
export XRAY_API_PORT="${XRAY_API_PORT:-23231}"
export PANEL_HOST="${PANEL_HOST:-127.0.0.1}"
export PANEL_PORT="${PANEL_PORT:-8000}"
export PUBLIC_TLS="${PUBLIC_TLS:-true}"
export DISABLE_CLEAN_IPS="${DISABLE_CLEAN_IPS:-true}"

# Keep a stable session secret on the instance's ephemeral disk when the
# platform does not provide one.
if [ -z "${SECRET_KEY:-}" ]; then
  if [ ! -s /data/secret_key ]; then
    python -c 'import secrets; print(secrets.token_urlsafe(48))' > /data/secret_key
  fi
  SECRET_KEY="$(cat /data/secret_key)"
  export SECRET_KEY
fi

cd /app

# Create the admin, inbound, client, settings and the live Xray config.
python /app/deploy/render/seed.py

# Start Xray through the container's systemctl shim.
systemctl restart xray || true

# Render routes public HTTPS to $PORT; nginx splits the traffic inside the
# container (Xray WebSocket on /ws, panel everywhere else).
PORT="${PORT:-10000}"
sed "s/__PORT__/${PORT}/g" /app/deploy/render/nginx.conf.template > /etc/nginx/conf.d/default.conf
rm -f /etc/nginx/sites-enabled/default

uvicorn app.main:app \
  --host 127.0.0.1 \
  --port "${PANEL_PORT}" \
  --proxy-headers \
  --forwarded-allow-ips="127.0.0.1" &

PANEL_PID=$!

# Wait for the panel to answer before opening the public port.
i=0
while [ "$i" -lt 40 ]; do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PANEL_PORT}/login" 2>/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 0.5
done

nginx -g 'daemon off;' &
NGINX_PID=$!

cleanup() {
  kill "$PANEL_PID" "$NGINX_PID" 2>/dev/null || true
  systemctl stop xray >/dev/null 2>&1 || true
  exit 0
}
trap cleanup TERM INT

wait
