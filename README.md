<div align="center">

# Xray Panel

**A self-hosted Xray-core management panel — and a Cloudflare Workers-native panel + edge relay.**

Manage inbounds, clients, subscriptions and clean-IP link variants from one dark, RTL, Persian-first UI.

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![SQLite](https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Tests](https://img.shields.io/badge/tests-7%20suites%20passing-2dd4bf)](#testing--verification)

**English** · [فارسی](README.fa.md)

</div>

---

## Table of contents

1. [What this project is](#what-this-project-is)
2. [Features](#features)
3. [Architecture](#architecture)
4. [How the panel was built — step by step](#how-the-panel-was-built--step-by-step)
5. [Quick start A — Python panel on a VPS](#quick-start-a--python-panel-on-a-vps)
6. [Quick start B — Workers-native panel (no server)](#quick-start-b--workers-native-panel-no-server)
7. [Quick start C — Edge proxy in front of a tunnel](#quick-start-c--edge-proxy-in-front-of-a-tunnel)
8. [Subscriptions and clean-IP links](#subscriptions-and-clean-ip-links)
9. [Connecting with a real Xray client](#connecting-with-a-real-xray-client)
10. [Testing & verification](#testing--verification)
11. [Project structure](#project-structure)
12. [Security notes](#security-notes)
13. [Troubleshooting](#troubleshooting)
14. [Documentation index](#documentation-index)

---

## What this project is

**Xray Panel** gives you a single place to run an Xray-core server:

- **Inbounds** (VLESS, VMess, Trojan, Shadowsocks · TCP/WebSocket/gRPC · none/TLS/Reality)
- **Clients** with UUID, traffic quota, expiry date, IP limit and auto-disable
- **Subscriptions** (`/sub/<token>`) that v2rayNG, Nekoray, Streisand and any Xray client can import
- **Clean-IP links** — every client gets alternative links for hundreds of Cloudflare edge IPs; only the dialled address changes, TLS SNI and WebSocket Host stay on your public domain
- **Traffic accounting** from the Xray gRPC Stats API
- **One-click Xray service control** (start / restart / stop via systemd)
- **A Cloudflare Workers-native twin** (`worker-panel.js`) that lives entirely on Cloudflare's edge, needs no VPS, and can either relay to an origin Xray server or terminate VLESS itself

It ships in two flavours that share the same data model and UI language:

| | Python panel (`app/`) | Workers panel (`worker-panel.js`) |
|---|---|---|
| Runtime | FastAPI + SQLite on a Linux VPS | Cloudflare Workers + KV |
| Best for | Full control: config.json generation, stats, systemd, Telegram bot | Zero-server deployments, censorship-resistant edge entry |
| Protocols | VLESS, VMess, Trojan, Shadowsocks | VLESS, VMess, Trojan over WebSocket + TLS |
| Connection modes | Configures Xray directly | Relay to origin Xray **or** edge VLESS (Worker speaks VLESS itself) |
| Subscription extras | `/sub/<token>`, `/sub/<token>/view`, per-IP links on the client page | `/sub/<token>`, `/view`, `/ips`, `/ips?format=json` |

Branding: the panel emblem + **Xray Panel** header and a `Parsatech0` footer with the project logo.

---

## Features

**Panel & access**
- Password login with signed, `HttpOnly` session cookies and a per-session CSRF token
- Settings page: public link host, subscription base URL, Telegram owner, panel note
- Change-password page with validation
- Styled Persian error pages, `404`/`403` handling, `nosniff` / `frame-deny` / `same-origin` headers

**Inbounds & clients**
- Full inbound CRUD with port, path and Reality/TLS/Shadowsocks validation
- Client CRUD with auto-generated UUID, traffic limit (GB), expiry day, IP limit, enable/disable, reset counters
- Share links for `vless://`, `vmess://`, `trojan://`, `ss://` with inline SVG QR codes
- Client detail page with QR, subscription URL, usage bar, clean-IP grid and actions

**Traffic & automation**
- Xray gRPC Stats API client (HTTP/2 + hand-rolled protobuf, no generated stubs)
- Auto-disable on traffic limit, expiry (the expiry day itself still works) or manual toggle
- Optional background sweep via `MONITOR_INTERVAL_SECONDS`
- Backup / restore as JSON (inbounds + clients, never admin passwords)
- Optional Telegram bot (`/status`, `/traffic`, `/expired`, `/help`) with owner-chat registration

**Clean IPs**
- Managed list (IPv4 + IPv6, validated with `ipaddress`) — **423** preloaded in the Workers panel and **432** defaults in the Python panel (limit 512)
- Per-client IP connection grid; copy a ready link for any IP without leaving the page
- `GET /ips/ping` TCP latency probe that ranks IPs by round-trip time
- Workers panel: `/sub/<token>/ips` (plain `ip:443` lines), `/sub/<token>/ips?format=json`, and a visible IP grid on `/sub/<token>/view`
- Links always keep `sni` and `host` on the public hostname, so the Worker routes the same inbound

**Workers-native panel (`worker-panel.js`)**
- Single dependency-free ES module (`cloudflare:sockets` only), state stored as one KV document
- HMAC-signed sessions, timing-safe password comparison, CSRF on every POST
- Relay mode: forwards WebSocket upgrades to an origin Xray `host:port`
- Edge mode: for VLESS clients, the Worker itself performs the VLESS handshake and opens raw TCP via `cloudflare:sockets` — no origin server required
- Brand assets served from the Worker: `/logo.png`, `/favicon.png`, `/icon.svg`
- `/health` JSON endpoint for uptime checks

**Design & motion**
- Dark teal glassmorphism, RTL Persian UI, self-hosted Vazirmatn font (no blocked CDN needed)
- Aurora / mesh / grain background, pointer spotlight, scroll reveal
- Button sheen, card glow, progress shimmer, toast notifications, count-up numbers
- Five accent themes persisted in `localStorage`
- All motion disabled under `prefers-reduced-motion`
- Brand emblem in the header, `Parsatech0` + logo in the footer

---

## Architecture

### Mode A — Python panel on a VPS + Worker relay

```text
                         ┌─────────────── VPS (Ubuntu) ───────────────┐
  v2rayNG / Nekoray /    │                                            │
  Xray client            │   FastAPI panel (127.0.0.1:8080)           │
      │                  │     │                                      │
      │ wss://domain:443 │     ├─ SQLite (inbounds, clients, stats)   │
      │ (or clean IP)    │     ├─ generates /usr/local/etc/xray/config.json
      ▼                  │     └─ systemctl start/restart/stop xray   │
  Cloudflare edge ───────┼──► Xray-core (VLESS/VMess/Trojan · WS+TLS) │
      │                  │        ▲                                   │
      │  Worker relay    │        │ wss://origin:443                  │
      └─ worker.js ──────┼────────┘                                   │
      (optional)         └────────────────────────────────────────────┘
                         nginx / TLS  ·  GitHub Actions auto-deploy
```

- Cloudflare's orange cloud passes HTTP/WebSocket only. **WS + TLS** inbounds work through it; Reality, Trojan-TCP, Shadowsocks and raw TCP must be DNS-only (grey cloud) — see [`docs/cloudflare-inbounds.md`](docs/cloudflare-inbounds.md).
- `worker.js` hides the origin server behind a `*.workers.dev` (or custom) hostname. The client connects to the Worker; the Worker relays the WebSocket to Xray.

### Mode B — Workers-native panel (`worker-panel.js`)

```text
  Browser ──HTTPS──►  worker-panel.js  (Cloudflare Workers + KV `PANEL`)
                         │
  Xray client ──wss──►  │  /ws (inbound path)
                         ├─ relay mode (inbound.remote = host:port) ──► origin Xray (WS + TLS)
                         └─ edge mode  (inbound.remote empty, VLESS) ──► destination
                                Worker performs the VLESS handshake itself
                                and opens TCP sockets via `cloudflare:sockets`

  Same hostname also serves:
    /login, /          panel UI          /sub/<token>        base64 subscription
    /health            JSON health       /sub/<token>/view   human-readable page + IP grid
    /logo.png …        brand assets      /sub/<token>/ips    plain `ip:443` list
```

The public hostname is always on Cloudflare, so every clean IP in the list points at the same anycast edge and the same Worker — no DNS record is needed per IP.

---

## How the panel was built — step by step

The project grew in ten phases. Each phase is testable on its own and left the previous test suites green.

| Phase | Goal | What was implemented | Key files |
|---|---|---|---|
| **1** | Auth foundation | FastAPI app factory, SQLAlchemy + SQLite, `Admin` model, bcrypt password hashing, JWT/session login, CSRF token rotation, login & dashboard skeleton | `app/main.py`, `app/security.py`, `app/routers/auth.py`, `tests_smoke.py` |
| **2** | Inbounds & config generation | CRUD for VLESS / VMess / Trojan / Shadowsocks; TCP / WebSocket / gRPC; none / TLS / Reality; validation rules; `config.json` generation, `xray run -test` check and atomic apply with `.bak` rollback | `app/validators.py`, `app/xray_gen.py`, `app/routers/inbounds.py`, `tests_phase2.py` |
| **3** | Clients & share links | Clients inside inbounds (UUID / password), traffic limit, expiry, IP limit, per-client links and inline SVG QR codes, unique emails per inbound | `app/share_links.py`, `app/crud.py`, `app/routers/clients.py`, `tests_phase3.py` |
| **4** | Traffic & auto-disable | `dokodemo-door` stats API injected into `config.json`, minimal gRPC-over-h2 client with hand-rolled protobuf, monitor sweep, traffic-limit and expiry auto-disable, background loop | `app/xray_stats.py`, `app/monitor.py`, `tests_phase4.py` |
| **5** | Dashboard & Xray control | Live CPU / RAM / disk / swap cards (psutil), traffic aggregates, systemd `is-active` state, start / restart / stop buttons via a whitelisted endpoint | `app/system_stats.py`, `app/xray_control.py`, `app/routers/admin.py`, `tests_phase5.py` |
| **6** | Subscriptions, backup, bot, installer | Lazy per-client `/sub/<token>` tokens (base64 links), `/sub/<token>/view`, JSON backup & restore, stdlib Telegram bot with owner chat, `deploy/install.sh` (systemd units, venv, random `SECRET_KEY`) | `app/routers/subscription.py`, `app/routers/backup.py`, `app/telegram_bot.py`, `deploy/install.sh`, `tests_phase6.py` |
| **7** | Deployment support | nginx reverse-proxy template, uvicorn TLS flags, Cloudflare orange-vs-grey inbound guide, non-programmer setup guide, GitHub Actions deploy-on-push, hardened `.gitignore` | `deploy/nginx/`, `docs/setup-guide.md`, `docs/cloudflare-inbounds.md`, `.github/workflows/deploy.yml` |
| **8** | Panel completion & Worker relay | Settings page (`public_base_url`, `public_host`, Telegram chat, note), change-password page, rich client detail page, proxy-aware public URLs, dark glass theme, `worker.js` WebSocket relay + `docs/cloudflare-worker.md` | `app/routers/settings.py`, `app/panel_settings.py`, `app/public_urls.py`, `worker.js`, `wrangler.toml` |
| **9** | Clean IPs & motion design | `/ips` page (add / delete / reset, ping probe), per-IP alternative links on client pages (address changes, SNI/Host stay public), motion layer + five accent themes, self-hosted Vazirmatn, 432 clean-IP defaults | `app/clean_ips.py`, `app/routers/ips.py`, `static/css/polish.css`, `static/js/app.js`, `tests_phase9.py` |
| **10** | Workers-native panel | KV-backed panel (`worker-panel.js`): login + CSRF, inbounds, clients, subscriptions, `/sub/<token>/ips`, `/sub/<token>/view` with IP grid, relay mode + edge VLESS mode, brand assets, REST deploy script, local `wrangler dev` config, optional edge proxy | `worker-panel.js`, `deploy/cloudflare/deploy_panel.py`, `deploy/cloudflare/worker-proxy.js`, `wrangler.panel.toml` |

**Design decisions along the way**

- **One data model, two runtimes.** The Python panel is the source of truth on a VPS; the Workers panel is the zero-server alternative. Share links, subscription shape and UI copy are kept aligned.
- **Secrets never live in source.** They come from `.env` / `.env.cloudflare` (both gitignored) and from Cloudflare `secret_text` bindings.
- **Safe config changes.** Generated Xray configs are validated before an atomic `os.replace`, keeping a `.bak` of the previous file.
- **Clean IPs are a link variant, not a different server.** Only the address changes; `sni` and `host` stay on the public domain so Cloudflare routes to the same Worker.
- **Persian-first, RTL, readable.** Self-hosted Vazirmatn, dark teal glass, motion with reduced-motion support.

---

## Quick start A — Python panel on a VPS

### Prerequisites

- Ubuntu 22.04+ (or any Linux with `python3`, `python3-venv`, `git`)
- A domain on Cloudflare (optional for local testing)
- Xray-core on the server (for real traffic):
  ```bash
  bash -c "$(curl -L https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install
  ```

### 1. Clone the repository

```bash
git clone https://github.com/Parsatech0/xray-panel.git /opt/xray-panel
cd /opt/xray-panel
```

### 2. Run the installer (VPS, as root)

```bash
bash deploy/install.sh
# optional flags:
#   --with-telegram
#   --with-ssl /path/to/fullchain.pem /path/to/privkey.pem
```

The installer creates a dedicated `xraypanel` system user, a virtualenv, a `.env` with a random `SECRET_KEY`, and the `xray-panel.service` systemd unit bound to `127.0.0.1:8080`.

### 3. Configure `.env`

```bash
nano .env
```

Set at minimum:

```dotenv
DEFAULT_ADMIN_USERNAME=admin
DEFAULT_ADMIN_PASSWORD=Choose-A-Strong-Password
XRAY_BIN_PATH=/usr/local/bin/xray
XRAY_CONFIG_PATH=/usr/local/etc/xray/config.json
XRAY_SERVICE_NAME=xray
```

Then restart the service:

```bash
systemctl restart xray-panel
```

### 4. Run locally (development)

```bash
python -m venv venv
# Windows: venv\Scripts\activate
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # edit SECRET_KEY + DEFAULT_ADMIN_PASSWORD
python run.py                 # http://127.0.0.1:8080
```

### 5. Put HTTPS in front

Follow [`deploy/nginx/README.md`](deploy/nginx/README.md): copy the vhost template, issue a Let's Encrypt or Cloudflare Origin certificate, reload nginx, and keep port 8080 closed to the internet.

### 6. First login and inbound

1. Open `https://panel.example.com/` and log in.
2. Sidebar → **اینباندها** → **+ اینباند جدید**.

   | Field | Recommended value |
   |---|---|
   | Protocol | `vless` |
   | Transport | `ws` |
   | Security | `tls` |
   | Port | `443` |
   | WebSocket path | `/ws` |
   | TLS cert / key | paths on the server (or terminate TLS in nginx/Cloudflare) |

3. Open the inbound's clients → **+ کاربر جدید** → save. The client page shows the share link, QR, subscription URL and the clean-IP connection grid.
4. Back in **اینباندها**, press **اعمال کانفیگ** to generate, validate and apply `config.json`, then restart Xray from the dashboard or with `systemctl restart xray`.

### 7. Optional: automatic deploy from GitHub

`.github/workflows/deploy.yml` runs on every push to `main`. Add these repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `SSH_HOST` | `panel.example.com` or the server IP |
| `SSH_USER` | `root` or your sudo-capable deploy user |
| `SSH_PRIVATE_KEY` | full private key of that user |
| `SSH_PORT` | optional, default `22` |
| `DEPLOY_DIR` | optional, default `/opt/xray-panel` |

If `SSH_USER` is not `root`, allow the restart without a password:

```bash
# /etc/sudoers.d/xray-panel-deploy
deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart xray-panel.service
```

Full walkthrough: [`docs/setup-guide.md`](docs/setup-guide.md).

---

## Quick start B — Workers-native panel (no server)

`worker-panel.js` is a complete panel that runs on Cloudflare Workers. State lives in one KV namespace (`PANEL`), the password and cookie secret are Worker secrets.

### Prerequisites

- A Cloudflare account (free plan is enough)
- An API token with **Account → Workers Scripts: Edit**, **Workers KV Storage: Edit** and **Account Settings: Read**
- Python 3.11+ with `httpx` (already in `requirements.txt`) — Node.js is optional

### 1. Deploy with the REST script

```bash
export CLOUDFLARE_API_TOKEN=your-token-here

python deploy/cloudflare/deploy_panel.py \
  --name xray-panel \
  --password 'Choose-A-Strong-Password'
```

What the script does:

1. Reuses or creates the KV namespace **`xray-panel`**.
2. Uploads `worker-panel.js` (module `worker-panel.js`, compat date `2026-01-01`) with three bindings:
   - `PANEL` → KV namespace binding
   - `PANEL_PASSWORD` → `secret_text`
   - `PANEL_SECRET` → `secret_text` (cookie/CSRF signing key)
3. Enables `https://<name>.<your-subdomain>.workers.dev`.
4. Saves token, account, password and secret to `.env.cloudflare` (gitignored) so a second run does not rotate them.

Useful flags: `--account <id>`, `--token <token>`, `--secret <hex>`, `--no-subdomain`.

> A newly created `workers.dev` hostname can take 30–90 seconds before DNS/TLS answers. The first request may briefly return `404` or `500`; retry after a minute.

### 2. Local development with Wrangler

```bash
npx wrangler dev --config wrangler.panel.toml --port 8790 --ip 127.0.0.1
```

- Dev URL: `http://127.0.0.1:8790`
- Dev password: `123456` (from `wrangler.panel.toml`; local only — production is deployed by the script above)
- KV is emulated under `.wrangler/` (gitignored)

### 3. First login and inbound

1. Open `https://<name>.<subdomain>.workers.dev/login`.
2. Dashboard → **اینباند جدید**:

   | Field | Value |
   |---|---|
   | Remark | e.g. `Xray Edge` |
   | Protocol | `vless` (or `vmess` / `trojan` with a remote) |
   | WebSocket path | `/ws` |
   | Remote `host:port` | **empty** → edge VLESS mode (VLESS only, no origin) · **set** → relay to an origin Xray server |

3. Add a client (email + auto UUID). Its dashboard card shows the subscription link, `/view`, the share link and **لیست IP‌ها**.
4. Import the subscription URL in v2rayNG / Nekoray / Streisand, or copy any link from the IP grid.

### 4. Routes served by `worker-panel.js`

| Route | Method | Purpose |
|---|---|---|
| `/login` | GET, POST | Panel login (`401` + Persian message on wrong password) |
| `/logout` | GET | Clears session cookie |
| `/` | GET, POST | Dashboard, inbound/client creation, delete, update (CSRF-protected) |
| `/health`, `/healthz` | GET | `{ ok, panel, inbounds, clients, time }` |
| `/ws` (any inbound path) | WebSocket upgrade | Relay to origin Xray, or edge VLESS |
| `/sub/<token>` | GET | Base64 subscription: main link + one link per clean IP |
| `/sub/<token>/view` | GET | Human-readable page: QR, links, **clean IP grid**, copy buttons |
| `/sub/<token>/ips` | GET | Plain text `ip:443` lines |
| `/sub/<token>/ips?format=json` | GET | JSON `{ host, port, count, ips: [{ address, port, label, link }] }` |
| `/logo.png`, `/favicon.png`, `/icon.svg` | GET | Branding assets (base64 PNG / inline SVG) |

### 5. Editing the clean-IP list

The Workers panel ships **423** default addresses in `const DEFAULT_IPS` at the top of `worker-panel.js`:

```js
const DEFAULT_IPS = [
  ["162.159.230.52", "Cloudflare"],
  ["172.65.176.112", "Cloudflare"],
  // … one entry per line: [address, label]
];
```

Edit the array and re-run `deploy_panel.py` (it reuses the KV namespace and secrets from `.env.cloudflare`). No change to the KV state is needed.

---

## Quick start C — Edge proxy in front of a tunnel

[`deploy/cloudflare/worker-proxy.js`](deploy/cloudflare/worker-proxy.js) is a small optional Worker for a specific situation: the panel and edge-VLESS runtime run on a machine behind NAT or a tunnel, but clients still need a Cloudflare anycast hostname for TLS SNI / WebSocket Host.

1. Expose local port `8790` through an HTTPS + WebSocket-capable tunnel and put the origin URL(s) in `UPSTREAMS` at the top of `worker-proxy.js`.
2. Deploy it as a Worker module (Wrangler or REST API, compat date `2026-01-01`).
3. It forwards every request — including `Upgrade: websocket` — to the tunnel and sets `x-public-host: <workers.dev hostname>`. `worker-panel.js` reads that header in `publicHost()` so subscription links keep the public hostname.

Caveats:

- The machine running the panel and the tunnel must stay online.
- Tunnels that intercept WebSocket upgrades (screening pages, bot challenges) will break Xray connections. Verify both `GET /health` and a `101 Switching Protocols` upgrade through the tunnel before sharing links.
- This mode is a convenience bridge, not a substitute for a VPS or for Workers-native edge mode.

---

## Subscriptions and clean-IP links

Every client has a high-entropy subscription token. The links are built as:

```text
vless://<uuid>@<address>:443?encryption=none&type=ws&path=%2Fws&security=tls&sni=<public-host>&host=<public-host>&fp=chrome#<remark>-<email>
```

- **Main link** — `<address>` is the public host.
- **Clean-IP link** — `<address>` is one of the clean IPs (e.g. `162.159.230.52`). `sni` and `host` remain `<public-host>`, so Cloudflare routes the TLS/WebSocket session to the same Worker or origin.

Subscription endpoints in the Workers panel:

| Endpoint | Response |
|---|---|
| `/sub/<token>` | Base64 of all links, one per line (main + every clean IP) — importable by clients |
| `/sub/<token>/view` | HTML page with QR, copy buttons and the **«آی‌پی‌های تمیز»** grid |
| `/sub/<token>/ips` | Plain text, one `address:443` per line |
| `/sub/<token>/ips?format=json` | `{ "host", "port": 443, "count", "ips": [ { "address", "port", "label", "link" } ] }` |

In the Python panel:

- `/sub/<token>` returns the base64 main link, `/sub/<token>/view` renders the page with QR.
- The client detail page has the **اتصال از طریق آی‌پی** grid with a ready link per clean IP.
- `/ips` manages the list (add / delete / restore defaults) and `/ips/ping` measures TCP latency to rank IPs.

---

## Connecting with a real Xray client

Tested with **Xray-core 26.12.22**. Recent Xray versions expect a flat VLESS outbound (`address`, `port`, `id`, `encryption`) instead of the older nested `vnext` object.

```json
{
  "log": { "loglevel": "warning" },
  "inbounds": [
    {
      "listen": "127.0.0.1",
      "port": 10808,
      "protocol": "socks",
      "settings": { "udp": false, "auth": "noauth" }
    }
  ],
  "outbounds": [
    {
      "protocol": "vless",
      "settings": {
        "address": "your-panel.your-subdomain.workers.dev",
        "port": 443,
        "id": "YOUR-CLIENT-UUID",
        "encryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "security": "tls",
        "tlsSettings": {
          "serverName": "your-panel.your-subdomain.workers.dev",
          "fingerprint": "chrome"
        },
        "wsSettings": {
          "path": "/ws",
          "host": "your-panel.your-subdomain.workers.dev"
        }
      }
    }
  ]
}
```

To use a clean IP, change **only** `settings.address` (e.g. `"162.159.230.52"`). Keep `tlsSettings.serverName` and `wsSettings.host` on the public hostname.

Verify the tunnel end to end:

```bash
xray run -c client.json
curl.exe --socks5-hostname 127.0.0.1:10808 -I https://example.com/
curl.exe --socks5-hostname 127.0.0.1:10808 https://www.google.com/generate_204   # expect 204
```

---

## Testing & verification

The repository ships seven self-contained test suites (isolated databases, FastAPI `TestClient`):

```bash
python tests_smoke.py     # Phase 1  — auth flow
python tests_phase2.py    # Phase 2  — inbounds, validation, config generation
python tests_phase3.py    # Phase 3  — clients, share links, QR
python tests_phase4.py    # Phase 4  — stats decoding, auto-disable
python tests_phase5.py    # Phase 5  — dashboard, xray service control
python tests_phase6.py    # Phase 6  — subscriptions, backup/restore, telegram helpers
python tests_phase9.py    # Phase 9  — clean IPs, per-IP links, motion assets
```

Manual checks for the Workers panel:

```bash
# 1. Health
curl https://<name>.<subdomain>.workers.dev/health

# 2. Login page contains branding
curl -s https://<name>.<subdomain>.workers.dev/login | grep -o "Xray Panel\|Parsatech0" | sort -u

# 3. Subscription (base64 → text)
curl -s https://<name>.<subdomain>.workers.dev/sub/<token> | base64 -d | head

# 4. Clean-IP list
curl -s https://<name>.<subdomain>.workers.dev/sub/<token>/ips | head
curl -s "https://<name>.<subdomain>.workers.dev/sub/<token>/ips?format=json"
```

Notes for client-side verification:

- Windows `curl.exe` is used in the examples; on Linux/macOS replace it with `curl`.
- Code points on the machine may route through a system proxy; pass `--noproxy '*'` or use `trust_env=False` in Python `httpx` when calling Cloudflare's API directly.
- A WebSocket upgrade test: `curl -i -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://<host>/ws` should answer `101 Switching Protocols` (it will then wait for frames until timeout).

---

## Project structure

```text
xray-panel/
├── app/                          # Python panel (FastAPI + SQLite)
│   ├── main.py                   # app factory, middleware, error pages, monitor loop
│   ├── config.py                 # settings from .env
│   ├── database.py, models.py    # SQLAlchemy engine/session + ORM models
│   ├── validators.py             # inbound + client validation
│   ├── xray_gen.py               # config.json generation, validation, atomic apply
│   ├── xray_stats.py             # gRPC stats client (h2 + protobuf)
│   ├── monitor.py                # traffic sweep + auto-disable
│   ├── system_stats.py           # psutil snapshots for dashboard
│   ├── xray_control.py           # systemctl start/restart/stop + is-active
│   ├── telegram_bot.py           # stdlib long-polling bot
│   ├── share_links.py            # share links + QR SVG, per-IP overrides
│   ├── clean_ips.py              # clean IP defaults (432) + validation
│   ├── panel_settings.py         # key/value settings store
│   ├── public_urls.py            # proxy-aware base/host/subscription URLs
│   ├── schemas.py, security.py, crud.py, dependencies.py
│   └── routers/                  # auth, admin, inbounds, clients, ips, settings,
│                                 # subscription, monitor, backup, helpers
├── templates/                    # Jinja2 templates (RTL dark theme)
├── static/                       # CSS (style + polish), JS, Vazirmatn fonts, logo
├── worker-panel.js               # Workers-native panel + edge VLESS / relay (single module)
├── worker.js                     # Lightweight Cloudflare Worker WebSocket relay
├── wrangler.toml                 # relay deployment config (REMOTE / ROUTES / ORIGIN_HOST)
├── wrangler.panel.toml           # local dev config for worker-panel.js
├── deploy/
│   ├── install.sh                # VPS installer (venv, .env, systemd units)
│   ├── nginx/                    # reverse-proxy template + README
│   └── cloudflare/
│       ├── deploy_panel.py       # REST deploy of worker-panel.js (KV + secrets)
│       ├── deploy_worker.py      # REST deploy of worker.js
│       └── worker-proxy.js       # optional edge proxy in front of a tunnel
├── docs/
│   ├── setup-guide.md            # end-to-end VPS walkthrough
│   ├── cloudflare-worker.md      # Persian Worker relay guide
│   └── cloudflare-inbounds.md    # orange vs grey cloud per inbound type
├── .github/workflows/deploy.yml  # SSH auto-deploy on push to main
├── tests_*.py                    # 7 test suites
├── README.md                     # this file (English)
├── README.fa.md                  # Persian documentation
├── .env.example                  # environment template
├── requirements.txt
└── run.py                        # uvicorn entry point
```

---

## Security notes

- **Passwords**: bcrypt with per-hash salt in the Python panel; constant-time HMAC comparison in the Workers panel.
- **Sessions**: Python uses signed `HttpOnly` cookies + JWT; Workers uses `panel=<exp>.<hmac-sha256>` cookies (`HttpOnly; Secure; SameSite=Lax`, 7-day TTL) signed with `PANEL_SECRET`.
- **CSRF**: every state-changing POST requires a per-session token (`HMAC(secret, "csrf:"+session)` on Workers).
- **Data access**: SQLAlchemy ORM parameterized queries; Jinja2 auto-escaping on; HTML escaping (`esc`) in the Workers UI.
- **Secrets stay out of git**: `.env`, `.env.*` (except `.env.example`), `.env.cloudflare`, `.dev.vars`, `.wrangler/`, databases, TLS keys and `wrangler.debug.toml` are gitignored.
- **Least exposure**: the Python panel binds `127.0.0.1` by default and should sit behind nginx/HTTPS.
- **Choose strong passwords.** The `123456` value in `wrangler.panel.toml` is a local-development default only. For production pass a strong `--password` to `deploy_panel.py` and never reuse the dev secret.
- **Subscription tokens are credentials**: anyone with `/sub/<token>` can read that client's links. Rotate tokens by generating a new client if a link leaks.

---

## Troubleshooting

| Symptom | Likely cause & fix |
|---|---|
| Worker returns `500 Worker threw exception` | A binding is missing or the deploy metadata is wrong. Re-run `deploy_panel.py` and confirm the KV binding name is `PANEL`, and that `PANEL_PASSWORD` / `PANEL_SECRET` exist. |
| `workers.dev` returns `404` right after deploy | DNS/TLS propagation can take 30–90 s for a new hostname; retry shortly. |
| Cloudflare API returns `Authentication error` / `10000` | Token lacks permissions or is expired. Needs Workers Scripts: Edit, Workers KV Storage: Edit, Account Settings: Read. |
| Login always fails with the right password | `PANEL_PASSWORD` was not the one you think (secret bindings are not shown again). Rotate it with `deploy_panel.py --password …`, or check the local dev value in `wrangler.panel.toml`. |
| Xray client connects but nothing loads | The inbound must be **WebSocket + TLS**, path must match (e.g. `/ws`), and the Worker must be able to reach the origin. Test the WebSocket upgrade with `curl` first. |
| Config fails through a tunnel | Many HTTP tunnels intercept WebSocket handshakes with screening pages and reject `Upgrade`. Use a tunnel that passes `101 Switching Protocols`, or run edge mode / a VPS. |
| Clean-IP link fails but main link works | Keep `sni` and `host` on the public domain — only change the dialled address. Make sure the chosen IP answers on port 443. |
| Reality / Trojan-TCP / Shadowsocks unreachable behind Cloudflare | Expected: the orange cloud only carries HTTP/WebSocket. Use WS+TLS behind Cloudflare, or grey-cloud (DNS-only) those inbounds. See `docs/cloudflare-inbounds.md`. |
| Subscription link imports nothing | Check `/sub/<token>` returns base64 and contains `vless://` (or `vmess://`) lines. `/sub/<token>/view` shows the decoded links. |
| `pip install` unreachable on a filtered network | Try a mirror: `pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple`. |
| Automated deploy fails at SSH | Check GitHub Secrets names, `SSH_PORT`, firewall on 22, and the sudoers rule for `systemctl restart xray-panel.service`. |
| Panel shows a Cloudflare `Just a moment…` / 403 | The request looks automated. Use a normal browser user-agent or open the page in a browser. |

---

## Documentation index

- [`docs/setup-guide.md`](docs/setup-guide.md) — non-programmer VPS walkthrough: SSH key, installer, Cloudflare DNS, HTTPS, GitHub Secrets, first deploy
- [`docs/cloudflare-worker.md`](docs/cloudflare-worker.md) — Persian step-by-step for the WebSocket relay (`worker.js`)
- [`docs/cloudflare-inbounds.md`](docs/cloudflare-inbounds.md) — which inbound types work behind the orange cloud
- [`deploy/nginx/README.md`](deploy/nginx/README.md) — nginx vhost, Let's Encrypt / Cloudflare Origin certificate, firewall
- [`README.fa.md`](README.fa.md) — Persian version of this document

---

<div align="center">

Built and maintained by **Parsatech0** · Xray Panel

</div>
