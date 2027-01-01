#!/usr/bin/env bash
# One-command VPS installer for the Python Xray panel (Ubuntu/Debian).
#
# Normally launched from the setup bots (Bale, Soroush+ or Rubika) with a
# short-lived one-time token:
#
#   curl -fsSL <setup-url>/bale/bootstrap.sh | sudo bash -s -- \
#     --setup-url <setup-url> --token <token>
#
# What it does:
#   1. Fetches the validated install config from <setup-url>/bale/vps-config/<token>
#   2. Installs Python, nginx, certbot and Xray-core
#   3. Installs the panel under /opt/xray-panel (preserving .env and the database)
#   4. Seeds the admin user, a VLESS + WebSocket inbound and the first client
#   5. Obtains a Let's Encrypt certificate and configures nginx:
#          https://<domain>/ws -> Xray (127.0.0.1:10000, plain WS)
#          https://<domain>/   -> panel (127.0.0.1:8080)
#   6. Starts and verifies xray, xray-panel and nginx
#
# The admin password is never written to disk or printed. It is passed to the
# seeder through the process environment and then unset.

set -Eeuo pipefail

SETUP_URL=""
TOKEN=""
DRY_RUN=0

log() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage:
  bootstrap.sh --setup-url https://xray-panel-setup.example.workers.dev --token <token>
  bootstrap.sh --setup-url <url> --token <token> --dry-run

Options:
  --setup-url URL   HTTPS origin of the setup Worker (served by the setup bot)
  --token TOKEN     One-time VPS setup token from the setup bot
  --dry-run         Fetch and validate the config only; make no system changes
  -h, --help        Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --setup-url)
      [[ $# -ge 2 ]] || die "--setup-url requires a value"
      SETUP_URL="$2"
      shift 2
      ;;
    --token)
      [[ $# -ge 2 ]] || die "--token requires a value"
      TOKEN="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

[[ -n "$SETUP_URL" ]] || die "--setup-url is required"
[[ -n "$TOKEN" ]] || die "--token is required"
SETUP_URL="${SETUP_URL%/}"
if [[ "$SETUP_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ ]]; then
  :
elif [[ "$DRY_RUN" == "1" && "$SETUP_URL" =~ ^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?$ ]]; then
  :
else
  die "--setup-url must be an https:// origin (no path, query or trailing slash)"
fi
if [[ ! "$TOKEN" =~ ^[0-9a-fA-F]{32,64}$ ]]; then
  die "--token has an invalid format"
fi

if [[ "$DRY_RUN" != "1" && "$(id -u)" -ne 0 ]]; then
  die "Please run as root (for example: ... | sudo bash -s -- --setup-url ... --token ...)"
fi

if ! command -v curl >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1; then
  if [[ "$DRY_RUN" == "1" ]]; then
    die "curl and python3 are required"
  fi
  command -v apt-get >/dev/null 2>&1 || die "apt-get is required (Debian/Ubuntu only)"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates python3 >/dev/null
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/xray-setup.XXXXXX")"
chmod 700 "$TMP_DIR"
cleanup() {
  rm -rf "$TMP_DIR"
  unset ADMIN_PASSWORD 2>/dev/null || true
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# 1. Fetch + validate the one-time config from the setup Worker
# ---------------------------------------------------------------------------
CONFIG_FILE="$TMP_DIR/config.json"
log "Fetching setup configuration"
if ! curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 60 \
  -H 'Accept: application/json' \
  "$SETUP_URL/bale/vps-config/$TOKEN" -o "$CONFIG_FILE" </dev/null; then
  die "Could not fetch setup configuration (the token may have expired; create a new one from the setup bot)"
fi
chmod 600 "$CONFIG_FILE"

EVAL_LINES="$(
  python3 - "$CONFIG_FILE" <<'PY'
import json
import re
import shlex
import sys

try:
    with open(sys.argv[1], encoding="utf-8") as fh:
        payload = json.load(fh)
except Exception as exc:  # noqa: BLE001
    sys.exit("invalid JSON response")

if not isinstance(payload, dict) or payload.get("ok") is not True:
    sys.exit("setup config rejected by server")
cfg = payload.get("config")
if not isinstance(cfg, dict):
    sys.exit("setup config is missing")

domain = str(cfg.get("domain") or "").strip().lower()
if not re.fullmatch(
    r"(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}",
    domain,
):
    sys.exit("invalid domain in setup config")

username = str(cfg.get("adminUsername") or "admin")
if not re.fullmatch(r"[A-Za-z0-9_-]{3,64}", username):
    sys.exit("invalid admin username in setup config")

password = cfg.get("adminPassword")
if not isinstance(password, str) or not re.fullmatch(r"[\x21-\x7e]{8,128}", password):
    sys.exit("invalid admin password in setup config")

client_email = str(cfg.get("clientEmail") or "parsa")
if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", client_email):
    sys.exit("invalid client email in setup config")

inbound_remark = str(cfg.get("inboundRemark") or "Xray Edge")
if (
    not inbound_remark
    or len(inbound_remark) > 64
    or any(ord(ch) < 32 for ch in inbound_remark)
):
    sys.exit("invalid inbound remark in setup config")

ws_path = str(cfg.get("wsPath") or "/ws")
if not re.fullmatch(r"/[A-Za-z0-9._~/-]{0,63}", ws_path):
    sys.exit("invalid WebSocket path in setup config")

port_raw = cfg.get("xrayListenPort", 10000)
if (
    isinstance(port_raw, bool)
    or not isinstance(port_raw, int)
    or not (1024 <= port_raw <= 65535)
):
    sys.exit("invalid Xray listen port in setup config")

values = {
    "DOMAIN": domain,
    "ADMIN_USERNAME": username,
    "ADMIN_PASSWORD": password,
    "CLIENT_EMAIL": client_email,
    "INBOUND_REMARK": inbound_remark,
    "WS_PATH": ws_path,
    "XRAY_PORT": str(port_raw),
}
for key, value in values.items():
    print(f"{key}={shlex.quote(value)}")
PY
)" || die "Setup configuration validation failed"
eval "$EVAL_LINES"
unset EVAL_LINES
rm -f "$CONFIG_FILE"

if [[ "$DRY_RUN" == "1" ]]; then
  log "Setup configuration is valid (dry run)"
  printf 'Domain:        %s\n' "$DOMAIN"
  printf 'Panel URL:     https://%s/login\n' "$DOMAIN"
  printf 'Admin user:    %s\n' "$ADMIN_USERNAME"
  printf 'Client email:  %s\n' "$CLIENT_EMAIL"
  printf 'Xray listen:   127.0.0.1:%s  path=%s\n' "$XRAY_PORT" "$WS_PATH"
  printf 'Admin password: present (not shown)\n'
  exit 0
fi

if ! command -v apt-get >/dev/null 2>&1; then
  die "This installer supports Debian/Ubuntu servers with apt-get"
fi

export DEBIAN_FRONTEND=noninteractive
log "Installing system packages"
SYSTEMCTL_BIN="$(command -v systemctl || true)"
[[ -n "$SYSTEMCTL_BIN" ]] || die "systemd (systemctl) is required on this server"
# Canonical path (/usr/bin/systemctl) so the sudoers rule matches what sudo
# resolves through its secure_path.
SYSTEMCTL_BIN="$(readlink -f "$SYSTEMCTL_BIN" 2>/dev/null || printf '%s' "$SYSTEMCTL_BIN")"
apt-get update -qq </dev/null
apt-get install -y -qq \
  python3 python3-venv python3-pip \
  curl ca-certificates tar gzip \
  nginx certbot sudo \
  >/dev/null </dev/null

# ---------------------------------------------------------------------------
# 2. Xray-core
# ---------------------------------------------------------------------------
if [[ ! -x /usr/local/bin/xray ]]; then
  log "Installing Xray-core"
  if ! XRAY_INSTALLER="$(curl -fsSL --retry 3 --connect-timeout 15 --max-time 60 \
    https://github.com/XTLS/Xray-install/raw/main/install-release.sh </dev/null)"; then
    die "Could not download the Xray installer from GitHub"
  fi
  bash -c "$XRAY_INSTALLER" @ install </dev/null || die "Xray installation failed"
  unset XRAY_INSTALLER
fi
[[ -x /usr/local/bin/xray ]] || die "Xray binary not found at /usr/local/bin/xray"
mkdir -p /usr/local/etc/xray

# ---------------------------------------------------------------------------
# 3. Panel source + .env
# ---------------------------------------------------------------------------
log "Downloading Xray Panel source"
ARCHIVE="$TMP_DIR/xray-panel.tar.gz"
DOWNLOADED=0
for url in \
  "$SETUP_URL/bale/repo.tar.gz" \
  "https://codeload.github.com/Parsatech0/xray-panel/tar.gz/refs/heads/main" \
  "https://github.com/Parsatech0/xray-panel/archive/refs/heads/main.tar.gz"; do
  if curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 "$url" -o "$ARCHIVE" </dev/null; then
    DOWNLOADED=1
    break
  fi
done
[[ "$DOWNLOADED" == "1" ]] || die "Could not download the Xray Panel source archive"

mkdir -p "$TMP_DIR/src"
tar -xzf "$ARCHIVE" -C "$TMP_DIR/src" || die "Could not extract the source archive"
SRC_DIR="$(find "$TMP_DIR/src" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[[ -n "$SRC_DIR" && -f "$SRC_DIR/app/main.py" ]] || die "Downloaded source archive is invalid"

INSTALL_DIR="/opt/xray-panel"
mkdir -p "$INSTALL_DIR"
if ! (
  cd "$SRC_DIR" &&
  tar -cf - \
    --exclude='.env' \
    --exclude='.env.cloudflare' \
    --exclude='*.db' \
    --exclude='*.db-*' \
    --exclude='venv' \
    --exclude='.venv' \
    --exclude='.git' \
    --exclude='.wrangler' \
    --exclude='.sentry-native' \
    . | (cd "$INSTALL_DIR" && tar -xf -)
); then
  die "Could not copy panel files into $INSTALL_DIR"
fi

if [[ ! -f "$INSTALL_DIR/.env" ]]; then
  SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
  umask 077
  cat > "$INSTALL_DIR/.env" <<ENV
XRAY_PANEL_ENV=production
SECRET_KEY=${SECRET_KEY}
PANEL_HOST=127.0.0.1
PANEL_PORT=8080
PANEL_PATH=/
DEFAULT_ADMIN_USERNAME=admin
DEFAULT_ADMIN_PASSWORD=
DATABASE_URL=sqlite:///${INSTALL_DIR}/xray_panel.db
XRAY_BIN_PATH=/usr/local/bin/xray
XRAY_CONFIG_PATH=/usr/local/etc/xray/config.json
XRAY_SERVICE_NAME=xray
XRAY_STATS_ENABLED=1
XRAY_API_HOST=127.0.0.1
XRAY_API_PORT=23231
XRAY_SYSTEMCTL_SUDO=1
MONITOR_INTERVAL_SECONDS=60
PUBLIC_TLS=1
PUBLIC_PORT=443
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
ENV
  umask 022
  log "Wrote $INSTALL_DIR/.env"
else
  log "Keeping existing $INSTALL_DIR/.env"
fi
# The bootstrap deployment is always HTTPS via nginx in front of Xray/panel.
if grep -q '^PUBLIC_TLS=' "$INSTALL_DIR/.env"; then
  sed -i 's/^PUBLIC_TLS=.*/PUBLIC_TLS=1/' "$INSTALL_DIR/.env"
else
  printf '\nPUBLIC_TLS=1\n' >> "$INSTALL_DIR/.env"
fi
if grep -q '^PUBLIC_PORT=' "$INSTALL_DIR/.env"; then
  sed -i 's/^PUBLIC_PORT=.*/PUBLIC_PORT=443/' "$INSTALL_DIR/.env"
else
  printf 'PUBLIC_PORT=443\n' >> "$INSTALL_DIR/.env"
fi
if grep -q '^XRAY_SYSTEMCTL_SUDO=' "$INSTALL_DIR/.env"; then
  sed -i 's/^XRAY_SYSTEMCTL_SUDO=.*/XRAY_SYSTEMCTL_SUDO=1/' "$INSTALL_DIR/.env"
else
  printf 'XRAY_SYSTEMCTL_SUDO=1\n' >> "$INSTALL_DIR/.env"
fi
chmod 600 "$INSTALL_DIR/.env"

# Let the unprivileged panel user start/stop/restart only the xray unit.
install -d -m 750 /etc/sudoers.d
cat > /etc/sudoers.d/xray-panel-xray <<SUDOERS
xraypanel ALL=(root) NOPASSWD: ${SYSTEMCTL_BIN} start xray, ${SYSTEMCTL_BIN} stop xray, ${SYSTEMCTL_BIN} restart xray
SUDOERS
chmod 440 /etc/sudoers.d/xray-panel-xray
visudo -cf /etc/sudoers.d/xray-panel-xray >/dev/null \
  || die "Could not validate the sudoers rule for xray control"

# ---------------------------------------------------------------------------
# 4. Panel service (venv + systemd unit)
# ---------------------------------------------------------------------------
log "Installing panel service"
cd "$INSTALL_DIR"
PANEL_USER="xraypanel" bash deploy/install.sh </dev/null

# ---------------------------------------------------------------------------
# 5. Seed admin + first VLESS/WS inbound + client and generate Xray config
# ---------------------------------------------------------------------------
log "Seeding panel data and Xray config"
systemctl stop xray-panel.service >/dev/null 2>&1 || true
CLIENT_UUID="$(python3 -c 'import uuid; print(uuid.uuid4())')"
if ! PYTHONPATH="$INSTALL_DIR" \
  PANEL_ADMIN_USERNAME="$ADMIN_USERNAME" \
  PANEL_ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  PANEL_ADMIN_PASSWORD_FORCE=1 \
  PANEL_CLIENT_EMAIL="$CLIENT_EMAIL" \
  PANEL_CLIENT_UUID="$CLIENT_UUID" \
  PANEL_INBOUND_REMARK="$INBOUND_REMARK" \
  XRAY_LISTEN_PORT="$XRAY_PORT" \
  XRAY_WS_PATH="$WS_PATH" \
  PUBLIC_HOST="$DOMAIN" \
  RENDER_EXTERNAL_URL="https://$DOMAIN" \
  PANEL_PUBLIC_SETTINGS_FORCE=1 \
  "$INSTALL_DIR/venv/bin/python" "$INSTALL_DIR/deploy/render/seed.py"; then
  die "Panel seeding failed"
fi
unset ADMIN_PASSWORD CLIENT_UUID

chown -R xraypanel:xraypanel "$INSTALL_DIR"
chown -R xraypanel:xraypanel /usr/local/etc/xray
chmod 755 /usr/local/etc/xray

systemctl daemon-reload
systemctl enable xray.service >/dev/null 2>&1 || true
systemctl restart xray.service || die "Could not start Xray"
systemctl enable xray-panel.service >/dev/null 2>&1 || true
systemctl restart xray-panel.service || die "Could not start xray-panel"

# ---------------------------------------------------------------------------
# 6. nginx + HTTPS certificate
# ---------------------------------------------------------------------------
log "Configuring nginx"
mkdir -p /var/www/html
rm -f /etc/nginx/sites-enabled/default

cat > /etc/nginx/conf.d/xray-panel-map.conf <<'NGINX'
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
NGINX

write_http_site() {
  sed -e "s/__DOMAIN__/${DOMAIN}/g" <<'NGINX'
server {
    listen 80;
    server_name __DOMAIN__;

    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}
NGINX
}

write_http_site > /etc/nginx/sites-available/xray-panel
ln -sf /etc/nginx/sites-available/xray-panel /etc/nginx/sites-enabled/xray-panel
nginx -t
systemctl enable --now nginx.service >/dev/null 2>&1 || true
systemctl reload nginx.service

# Open HTTP/HTTPS if ufw is active (best effort; never enable ufw).
if command -v ufw >/dev/null 2>&1; then
  if ufw status 2>/dev/null | grep -q 'Status: active'; then
    ufw allow 80/tcp >/dev/null 2>&1 || true
    ufw allow 443/tcp >/dev/null 2>&1 || true
  fi
fi

if [[ ! -s "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" || ! -s "/etc/letsencrypt/live/${DOMAIN}/privkey.pem" ]]; then
  log "Requesting Let's Encrypt certificate for $DOMAIN"
  certbot certonly --webroot -w /var/www/html -d "$DOMAIN" \
    --non-interactive --agree-tos --register-unsafely-without-email \
    --keep-until-expiring </dev/null || die "Certificate request failed (check the domain's A record points to this server and port 80 is reachable)"
fi

log "Writing final nginx site"
sed -e "s/__DOMAIN__/${DOMAIN}/g" -e "s/__XRAY_PORT__/${XRAY_PORT}/g" <<'NGINX' > /etc/nginx/sites-available/xray-panel
server {
    listen 80;
    server_name __DOMAIN__;

    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    server_name __DOMAIN__;

    ssl_certificate     /etc/letsencrypt/live/__DOMAIN__/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/__DOMAIN__/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:xray_panel_ssl:10m;

    client_max_body_size 20m;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Referrer-Policy same-origin always;

    # VLESS + WebSocket data path (Xray listens on loopback only).
    location = /ws {
        proxy_pass http://127.0.0.1:__XRAY_PORT__;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_connect_timeout 10s;
    }

    # Panel + subscription URLs.
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
NGINX
nginx -t
systemctl reload nginx.service

# ---------------------------------------------------------------------------
# 7. Verify everything is up
# ---------------------------------------------------------------------------
log "Verifying services"
READY=0
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:8080/login 2>/dev/null; then
    READY=1
    break
  fi
  sleep 1
done
[[ "$READY" == "1" ]] || die "Panel did not become reachable on 127.0.0.1:8080"
systemctl is-active --quiet xray-panel.service || die "xray-panel service is not active"
systemctl is-active --quiet xray.service || die "xray service is not active"
systemctl is-active --quiet nginx.service || die "nginx service is not active"
if ! curl -fsS -o /dev/null --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/login"; then
  die "HTTPS check failed for https://${DOMAIN}/login"
fi

cat <<EOF

====================================================================
✅ Xray Panel is deployed

Panel URL : https://${DOMAIN}/login
Username  : ${ADMIN_USERNAME}
Password  : the password you chose in the setup bot

VLESS + WebSocket + TLS is exposed at https://${DOMAIN}${WS_PATH}
nginx proxies it to Xray on 127.0.0.1:${XRAY_PORT}; the panel runs on
127.0.0.1:8080. Sign in to the panel to open the client page and get
its share / subscription link.
====================================================================
EOF
