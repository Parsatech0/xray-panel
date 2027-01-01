// Xray Panel — Setup Wizard Worker
// ---------------------------------
// A small Cloudflare Worker that serves a Persian setup page (static assets
// live in ./setup-site/ in this repository) and acts as a narrow, stateless
// proxy to a fixed allow-list of Cloudflare API endpoints.
//
// Security model:
//   * The browser sends the user's Cloudflare API credentials only to this
//     Worker, which forwards them directly to api.cloudflare.com.
//   * The web wizard is stateless: nothing is stored, logged, cached, or
//     persisted by it.
//   * Optional setup bots for Iranian messengers (Bale, Soroush+, Rubika; see
//     *_BOT_TOKEN bindings) keep short-lived conversation state and VPS
//     install tokens encrypted (AES-GCM) in the shared BOT_STATE KV namespace
//     (legacy BALE_STATE is still accepted).
//   * Only the API endpoints required to deploy the panel are allowed.
//   * Static page assets are read from the project's GitHub repository
//     (raw.githubusercontent.com with jsDelivr fallback) and cached in memory.
//
// Deploy:
//   Upload this file as Worker module `xray-panel-setup` and enable its
//   workers.dev subdomain. See deploy/cloudflare/setup-site/ for the frontend.

const SITE_ASSET_BASES = [
  "https://raw.githubusercontent.com/Parsatech0/xray-panel/main/deploy/cloudflare/setup-site/",
  "https://cdn.jsdelivr.net/gh/Parsatech0/xray-panel@main/deploy/cloudflare/setup-site/",
];

const PANEL_SOURCE_URLS = [
  "https://raw.githubusercontent.com/Parsatech0/xray-panel/main/worker-panel.js",
  "https://cdn.jsdelivr.net/gh/Parsatech0/xray-panel@main/worker-panel.js",
];

const CF_API_BASE = "https://api.cloudflare.com/client/v4/";

const ASSETS = {
  "/": { file: "index.html", type: "text/html; charset=utf-8", csp: true },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8", csp: true },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/app.js": { file: "app.js", type: "application/javascript; charset=utf-8" },
  "/icon.svg": { file: "icon.svg", type: "image/svg+xml; charset=utf-8", cache: "public, max-age=3600" },
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src https://cdn.jsdelivr.net",
  "img-src 'self' data:",
  "connect-src 'self' https://*.workers.dev",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const ASSET_TTL_MS = 5 * 60 * 1000;
const PANEL_SOURCE_TTL_MS = 5 * 60 * 1000;

const ID_RE = /^[a-f0-9]{32}$/i;
const SCRIPT_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const assetCache = new Map();
let panelSourceCache = { text: "", at: 0 };

function baseHeaders(extra) {
  const headers = new Headers(SECURITY_HEADERS);
  if (extra) {
    for (const key of Object.keys(extra)) headers.set(key, extra[key]);
  }
  return headers;
}

function jsonError(message, status, code) {
  const body = JSON.stringify({
    success: false,
    errors: [{ code: code || 1000, message: String(message) }],
  });
  return new Response(body, {
    status: status || 400,
    headers: baseHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    }),
  });
}

function jsonResponse(value, status) {
  return new Response(JSON.stringify(value), {
    status: status || 200,
    headers: baseHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    }),
  });
}

function textResponse(body, status, type, extra) {
  return new Response(body, {
    status: status || 200,
    headers: baseHeaders({
      "Content-Type": type,
      "Cache-Control": "no-store",
      ...(extra || {}),
    }),
  });
}

function authHeadersFrom(request) {
  const h = request.headers;
  const auth = (h.get("Authorization") || "").trim();
  if (/^Bearer\s+\S+$/i.test(auth)) return { Authorization: auth };
  const email = (h.get("X-Auth-Email") || "").trim();
  const key = (h.get("X-Auth-Key") || "").trim();
  if (email && key) return { "X-Auth-Email": email, "X-Auth-Key": key };
  return null;
}

/*
 * Maps a browser-supplied path under /api/cf/ to a fixed allow-list of
 * Cloudflare API endpoints. Everything else is rejected before any request
 * is made.
 */
function resolveCfTarget(method, pathname, searchParams) {
  const prefix = "/api/cf/";
  if (!pathname.startsWith(prefix)) return { error: "invalid endpoint", status: 404 };
  const raw = pathname.slice(prefix.length).replace(/\/+$/, "");
  if (!raw) return { error: "invalid endpoint", status: 404 };

  let seg;
  try {
    seg = raw.split("/").map((part) => decodeURIComponent(part));
  } catch {
    return { error: "invalid endpoint encoding", status: 400 };
  }
  if (seg.some((part) => !part || part === "." || part === "..")) {
    return { error: "invalid endpoint", status: 400 };
  }

  const apiPath = [];
  // GET /accounts
  if (seg.length === 1 && seg[0] === "accounts") {
    if (method !== "GET") return { error: "method not allowed", status: 405 };
    return { url: CF_API_BASE + "accounts", maxBody: 0 };
  }

  if (seg.length < 3 || seg[0] !== "accounts") {
    return { error: "endpoint not allowed", status: 403 };
  }
  const accountId = seg[1];
  if (!ID_RE.test(accountId)) return { error: "invalid account id", status: 400 };
  apiPath.push("accounts", accountId);

  const rest = seg.slice(2);

  // /workers/subdomain  (GET, PUT)
  if (rest.length === 2 && rest[0] === "workers" && rest[1] === "subdomain") {
    if (method === "GET") {
      return { url: CF_API_BASE + apiPath.join("/") + "/workers/subdomain", maxBody: 0 };
    }
    if (method === "PUT") {
      return { url: CF_API_BASE + apiPath.join("/") + "/workers/subdomain", maxBody: 4 * 1024 };
    }
    return { error: "method not allowed", status: 405 };
  }

  // /storage/kv/namespaces  (GET list, POST create)
  if (rest.length === 3 && rest[0] === "storage" && rest[1] === "kv" && rest[2] === "namespaces") {
    if (method === "GET") {
      const params = new URLSearchParams();
      for (const key of ["page", "per_page"]) {
        const value = searchParams.get(key);
        if (value !== null && /^\d{1,4}$/.test(value)) params.set(key, value);
      }
      const qs = params.toString();
      return {
        url: CF_API_BASE + apiPath.join("/") + "/storage/kv/namespaces" + (qs ? "?" + qs : ""),
        maxBody: 0,
      };
    }
    if (method === "POST") {
      return {
        url: CF_API_BASE + apiPath.join("/") + "/storage/kv/namespaces",
        maxBody: 8 * 1024,
      };
    }
    return { error: "method not allowed", status: 405 };
  }

  // /storage/kv/namespaces/:id/values/state  (GET, PUT)
  if (
    rest.length === 6 &&
    rest[0] === "storage" &&
    rest[1] === "kv" &&
    rest[2] === "namespaces" &&
    rest[4] === "values" &&
    rest[5] === "state"
  ) {
    const namespaceId = rest[3];
    if (!ID_RE.test(namespaceId)) return { error: "invalid namespace id", status: 400 };
    if (method !== "GET" && method !== "PUT") {
      return { error: "method not allowed", status: 405 };
    }
    return {
      url:
        CF_API_BASE +
        apiPath.join("/") +
        "/storage/kv/namespaces/" +
        namespaceId +
        "/values/state",
      maxBody: 256 * 1024,
    };
  }

  // /workers/scripts/:name  (PUT multipart upload)
  if (rest.length === 3 && rest[0] === "workers" && rest[1] === "scripts") {
    const scriptName = rest[2];
    if (!SCRIPT_RE.test(scriptName)) return { error: "invalid worker name", status: 400 };
    if (method !== "PUT") return { error: "method not allowed", status: 405 };
    return {
      url: CF_API_BASE + apiPath.join("/") + "/workers/scripts/" + scriptName,
      maxBody: 12 * 1024 * 1024,
    };
  }

  // /workers/scripts/:name/subdomain  (POST enable)
  if (
    rest.length === 4 &&
    rest[0] === "workers" &&
    rest[1] === "scripts" &&
    rest[3] === "subdomain"
  ) {
    const scriptName = rest[2];
    if (!SCRIPT_RE.test(scriptName)) return { error: "invalid worker name", status: 400 };
    if (method !== "POST") return { error: "method not allowed", status: 405 };
    return {
      url: CF_API_BASE + apiPath.join("/") + "/workers/scripts/" + scriptName + "/subdomain",
      maxBody: 8 * 1024,
    };
  }

  return { error: "endpoint not allowed", status: 403 };
}

function sameOriginOk(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function handleCfProxy(request, url) {
  if (!sameOriginOk(request)) {
    return jsonError("cross-origin request rejected", 403, 1001);
  }
  const method = request.method.toUpperCase();
  const auth = authHeadersFrom(request);
  if (!auth) {
    return jsonError("missing Cloudflare credentials", 401, 1002);
  }

  const target = resolveCfTarget(method, url.pathname, url.searchParams);
  if (target.error) return jsonError(target.error, target.status || 403, 1003);

  const headers = new Headers();
  for (const key of Object.keys(auth)) headers.set(key, auth[key]);
  headers.set("Accept", "application/json");

  let body;
  if (method !== "GET" && method !== "HEAD") {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > target.maxBody) {
      return jsonError("request body too large", 413, 1004);
    }
    const contentType = request.headers.get("Content-Type");
    if (contentType) headers.set("Content-Type", contentType);
    body = buf;
  }

  try {
    const upstream = await fetch(target.url, {
      method,
      headers,
      body,
      redirect: "manual",
    });
    const payload = await upstream.arrayBuffer();
    const outHeaders = baseHeaders({ "Cache-Control": "no-store" });
    const contentType = upstream.headers.get("Content-Type");
    if (contentType) outHeaders.set("Content-Type", contentType);
    return new Response(payload, { status: upstream.status, headers: outHeaders });
  } catch (error) {
    return jsonError(
      "Cloudflare API request failed: " + String((error && error.message) || error),
      502,
      1005,
    );
  }
}

function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...(options || {}), signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

async function handleAsset(assetPath) {
  const asset = ASSETS[assetPath];
  if (!asset) return textResponse("Not found", 404, "text/plain; charset=utf-8");

  const now = Date.now();
  const cached = assetCache.get(asset.file);
  if (cached && now - cached.at < ASSET_TTL_MS) {
    return assetResponse(asset, cached.text);
  }

  const failures = [];
  for (const base of SITE_ASSET_BASES) {
    const sourceUrl = base + asset.file;
    try {
      const res = await fetchWithTimeout(
        sourceUrl,
        { method: "GET", headers: { Accept: "*/*" }, redirect: "follow" },
        10000,
      );
      if (!res.ok) {
        failures.push(sourceUrl + " -> HTTP " + res.status);
        continue;
      }
      const text = await res.text();
      if (!text || text.length < 40) {
        failures.push(sourceUrl + " -> empty asset");
        continue;
      }
      assetCache.set(asset.file, { text, at: Date.now() });
      return assetResponse(asset, text);
    } catch (error) {
      failures.push(sourceUrl + " -> " + String((error && error.message) || error));
    }
  }

  if (asset.csp) {
    return textResponse(
      "<!doctype html><html lang=\"fa\" dir=\"rtl\"><meta charset=\"utf-8\"><title>Xray Panel Setup</title>" +
        "<body style=\"font-family:Tahoma,sans-serif;padding:28px;line-height:1.8\">" +
        "<h3>بارگذاری صفحه راه‌اندازی ناموفق بود</h3>" +
        "<p>لطفاً چند لحظه بعد دوباره تلاش کنید.</p>" +
        "<p dir=\"ltr\" style=\"color:#666;font-size:12px\">" +
        String(failures.join(" | "))
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .slice(0, 400) +
        "</p></body></html>",
      502,
      "text/html; charset=utf-8",
      { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" },
    );
  }
  return textResponse("Asset temporarily unavailable", 502, "text/plain; charset=utf-8");
}

function assetResponse(asset, text) {
  const extra = {};
  if (asset.csp) extra["Content-Security-Policy"] = PAGE_CSP;
  if (asset.cache) extra["Cache-Control"] = asset.cache;
  return textResponse(text, 200, asset.type, extra);
}

async function getPanelSource() {
  const now = Date.now();
  if (panelSourceCache.text && now - panelSourceCache.at < PANEL_SOURCE_TTL_MS) {
    return panelSourceCache.text;
  }
  const failures = [];
  for (const sourceUrl of PANEL_SOURCE_URLS) {
    try {
      const res = await fetchWithTimeout(
        sourceUrl,
        {
          method: "GET",
          headers: {
            Accept: "application/javascript, text/plain, */*",
            "User-Agent": "xray-panel-setup",
          },
          redirect: "follow",
        },
        15000,
      );
      if (!res.ok) {
        failures.push(sourceUrl + " -> HTTP " + res.status);
        continue;
      }
      const text = await res.text();
      if (
        text.length < 10000 ||
        text.indexOf("export default") < 0 ||
        text.indexOf("createWebSocketPair") < 0
      ) {
        failures.push(sourceUrl + " -> invalid source");
        continue;
      }
      panelSourceCache = { text, at: Date.now() };
      return text;
    } catch (error) {
      failures.push(sourceUrl + " -> " + String((error && error.message) || error));
    }
  }
  throw new Error("Unable to fetch panel source. " + failures.join(" | ").slice(0, 500));
}

async function handlePanelSource() {
  try {
    return textResponse(await getPanelSource(), 200, "application/javascript; charset=utf-8");
  } catch (error) {
    return new Response(String((error && error.message) || error), {
      status: 502,
      headers: baseHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
    });
  }
}

async function handlePanelSourceInfo() {
  try {
    const source = await getPanelSource();
    return jsonResponse({ ok: true, size: source.length });
  } catch (error) {
    return jsonError(String((error && error.message) || error), 502, 1014);
  }
}

async function handleDeployUpload(request) {
  if (!sameOriginOk(request)) {
    return jsonError("cross-origin request rejected", 403, 1001);
  }
  const auth = authHeadersFrom(request);
  if (!auth) {
    return jsonError("missing Cloudflare credentials", 401, 1002);
  }
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return jsonError("expected application/json", 415, 1007);
  }
  const raw = await request.arrayBuffer();
  if (raw.byteLength > 16 * 1024) {
    return jsonError("request body too large", 413, 1004);
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return jsonError("invalid JSON", 400, 1008);
  }
  if (!payload || typeof payload !== "object") {
    return jsonError("invalid JSON body", 400, 1008);
  }
  const accountId = String(payload.accountId || "");
  if (!ID_RE.test(accountId)) return jsonError("invalid account id", 400, 1009);
  const name = String(payload.name || "");
  if (!SCRIPT_RE.test(name)) return jsonError("invalid worker name", 400, 1010);
  const namespaceId = String(payload.namespaceId || "");
  if (!ID_RE.test(namespaceId)) return jsonError("invalid namespace id", 400, 1011);
  const password = typeof payload.password === "string" ? payload.password : "";
  if (password.length < 1 || password.length > 512) {
    return jsonError("invalid panel password", 400, 1012);
  }
  const panelSecret = typeof payload.panelSecret === "string" ? payload.panelSecret : "";
  if (!/^[a-f0-9]{16,128}$/i.test(panelSecret)) {
    return jsonError("invalid panel secret", 400, 1013);
  }

  let source;
  try {
    source = await getPanelSource();
  } catch (error) {
    return jsonError(String((error && error.message) || error), 502, 1014);
  }

  const metadata = {
    main_module: "worker-panel.js",
    compatibility_date: "2026-01-01",
    bindings: [
      { type: "kv_namespace", name: "PANEL", namespace_id: namespaceId },
      { type: "secret_text", name: "PANEL_PASSWORD", text: password },
      { type: "secret_text", name: "PANEL_SECRET", text: panelSecret },
    ],
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append(
    "worker-panel.js",
    new Blob([source], { type: "application/javascript+module" }),
    "worker-panel.js",
  );

  try {
    const upstream = await fetchWithTimeout(
      CF_API_BASE + "accounts/" + accountId + "/workers/scripts/" + name,
      {
        method: "PUT",
        headers: new Headers(auth),
        body: form,
        redirect: "manual",
      },
      60000,
    );
    const body = await upstream.arrayBuffer();
    const outHeaders = baseHeaders({ "Cache-Control": "no-store" });
    const upstreamType = upstream.headers.get("Content-Type");
    if (upstreamType) outHeaders.set("Content-Type", upstreamType);
    return new Response(body, { status: upstream.status, headers: outHeaders });
  } catch (error) {
    return jsonError(
      "Cloudflare API request failed: " + String((error && error.message) || error),
      502,
      1005,
    );
  }
}

/* --------------------------------------------------------------------------
 * Setup bots for Iranian messengers (Bale, Soroush+, Rubika)
 * --------------------------------------------------------------------------
 * Commands:
 *   /cloudflare  deploy / update the Workers panel in the user's own account
 *   /vps         generate a one-time VPS installer command (Python panel)
 *   /status      current flow step
 *   /cancel      clear pending state
 *   /retry       retry a failed deployment
 *   /help        command list
 *
 * Shared KV binding:
 *   BOT_STATE              encrypted short-lived per-platform state
 *                          (legacy BALE_STATE is still accepted)
 * Per-platform secrets/bindings:
 *   Bale:    BALE_BOT_TOKEN, BALE_WEBHOOK_SECRET, BALE_SETUP_ORIGIN,
 *            optional BALE_ALLOWED_CHATS, BALE_STATE_KEY
 *   Soroush: SPLUS_BOT_TOKEN, SPLUS_WEBHOOK_SECRET, SPLUS_SETUP_ORIGIN,
 *            optional SPLUS_ALLOWED_CHATS, SPLUS_STATE_KEY
 *   Rubika:  RUBIKA_BOT_TOKEN, RUBIKA_WEBHOOK_SECRET, RUBIKA_SETUP_ORIGIN,
 *            optional RUBIKA_ALLOWED_CHATS, RUBIKA_STATE_KEY
 * ------------------------------------------------------------------------ */

const BALE_DEFAULT_ORIGIN = "https://xray-panel-setup.parsatech0-panel.workers.dev";
const BOT_STATE_TTL_SECONDS = 30 * 60;
const BOT_VPS_CONFIG_TTL_SECONDS = 60 * 60;
const BOOTSTRAP_SOURCE_URLS = [
  "https://raw.githubusercontent.com/Parsatech0/xray-panel/main/deploy/bootstrap.sh",
  "https://cdn.jsdelivr.net/gh/Parsatech0/xray-panel@main/deploy/bootstrap.sh",
];
const REPO_ARCHIVE_URLS = [
  "https://codeload.github.com/Parsatech0/xray-panel/tar.gz/refs/heads/main",
  "https://github.com/Parsatech0/xray-panel/archive/refs/heads/main.tar.gz",
];
const PLATFORM_DEFS = {
  bale: {
    route: "bale",
    label: "Bale",
    kind: "telegram",
    apiBase: "https://tapi.bale.ai/bot",
    tokenEnv: "BALE_BOT_TOKEN",
    secretEnv: "BALE_WEBHOOK_SECRET",
    stateEnv: "BALE_STATE",
    allowedEnv: "BALE_ALLOWED_CHATS",
    originEnv: "BALE_SETUP_ORIGIN",
    stateKeyEnv: "BALE_STATE_KEY",
    transportEnv: "BALE_TRANSPORT",
  },
  soroush: {
    route: "soroush",
    label: "Soroush+",
    kind: "telegram",
    apiBase: "https://api.splus.ir/bot",
    tokenEnv: "SPLUS_BOT_TOKEN",
    secretEnv: "SPLUS_WEBHOOK_SECRET",
    stateEnv: "SPLUS_STATE",
    allowedEnv: "SPLUS_ALLOWED_CHATS",
    originEnv: "SPLUS_SETUP_ORIGIN",
    stateKeyEnv: "SPLUS_STATE_KEY",
    transportEnv: "SPLUS_TRANSPORT",
  },
  rubika: {
    route: "rubika",
    label: "Rubika",
    kind: "rubika",
    apiBase: "https://botapi.rubika.ir/v3/",
    tokenEnv: "RUBIKA_BOT_TOKEN",
    secretEnv: "RUBIKA_WEBHOOK_SECRET",
    stateEnv: "RUBIKA_STATE",
    allowedEnv: "RUBIKA_ALLOWED_CHATS",
    originEnv: "RUBIKA_SETUP_ORIGIN",
    stateKeyEnv: "RUBIKA_STATE_KEY",
    transportEnv: "RUBIKA_TRANSPORT",
  },
};
const PLATFORM_ORDER = ["bale", "soroush", "rubika"];
const baleTextEncoder = new TextEncoder();
let bootstrapScriptCache = { text: "", at: 0 };
const rubikaChatTypeCache = new Map();

function timingSafeEqualText(a, b) {
  const x = String(a || "");
  const y = String(b || "");
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  }
  return diff === 0 && x.length === y.length;
}

function bytesToBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return btoa(out);
}

function base64ToBytes(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomHex(byteCount) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomAlphaNum(length) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function randomUuid() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return (
    hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) +
    "-" + hex.slice(16, 20) + "-" + hex.slice(20)
  );
}

function baleNormalizeDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .trim();
}

function sharedStateKv(env) {
  if (!env) return null;
  return env.BOT_STATE || env.BALE_STATE || env.SPLUS_STATE || env.RUBIKA_STATE || null;
}

function stateKvFor(env, def) {
  if (!env || !def) return null;
  return env[def.stateEnv] || sharedStateKv(env);
}

async function secretsKey(env) {
  const raw = String(
    (env && env.BOT_STATE_KEY) ||
      (env && env.BALE_STATE_KEY) ||
      (env && env.SPLUS_STATE_KEY) ||
      (env && env.RUBIKA_STATE_KEY) ||
      (env && env.BALE_WEBHOOK_SECRET) ||
      (env && env.SPLUS_WEBHOOK_SECRET) ||
      (env && env.RUBIKA_WEBHOOK_SECRET) ||
      (env && env.BALE_BOT_TOKEN) ||
      (env && env.SPLUS_BOT_TOKEN) ||
      (env && env.RUBIKA_BOT_TOKEN) ||
      "",
  );
  if (!raw) throw new Error("messenger webhook secret is not configured");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    baleTextEncoder.encode("xray-panel-bale-v1:" + raw),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encryptBotJson(env, value) {
  const key = await secretsKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = baleTextEncoder.encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return "v1." + bytesToBase64(iv) + "." + bytesToBase64(new Uint8Array(cipher));
}

async function decryptBotJson(env, text) {
  const parts = String(text || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("invalid state");
  const key = await secretsKey(env);
  const iv = base64ToBytes(parts[1]);
  const cipher = base64ToBytes(parts[2]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
  return JSON.parse(new TextDecoder().decode(plain));
}

function makeBot(env, platform) {
  const def = PLATFORM_DEFS[platform];
  if (!def) throw new Error("unknown messenger platform");
  return {
    platform,
    def,
    env: env || {},
    token: String((env && env[def.tokenEnv]) || "").trim(),
    secret: String((env && env[def.secretEnv]) || "").trim(),
    state: stateKvFor(env || {}, def),
    prefix: def.route + ":",
    origin: String((env && env[def.originEnv]) || BALE_DEFAULT_ORIGIN).replace(/\/+$/, ""),
  };
}

async function botGetState(bot, chatId) {
  if (!bot.state) throw new Error("state KV binding is missing");
  const raw = await bot.state.get(bot.prefix + "state:" + chatId);
  if (!raw) return null;
  try {
    const state = await decryptBotJson(bot.env, raw);
    if (!state || typeof state !== "object") return null;
    if (state.expiresAt && state.expiresAt < Date.now()) return null;
    return state;
  } catch {
    return null;
  }
}

async function botSaveState(bot, chatId, state) {
  if (!bot.state) throw new Error("state KV binding is missing");
  state.expiresAt = Date.now() + BOT_STATE_TTL_SECONDS * 1000;
  const encrypted = await encryptBotJson(bot.env, state);
  await bot.state.put(bot.prefix + "state:" + chatId, encrypted, {
    expirationTtl: BOT_STATE_TTL_SECONDS,
  });
}

async function botDeleteState(bot, chatId) {
  if (!bot.state) return;
  try {
    await bot.state.delete(bot.prefix + "state:" + chatId);
  } catch {
    /* best effort */
  }
}

async function saveVpsConfig(bot, token, config) {
  const kv = sharedStateKv(bot.env) || bot.state;
  if (!kv) throw new Error("state KV binding is missing");
  const encrypted = await encryptBotJson(bot.env, config);
  await kv.put("vps:" + token, encrypted, {
    expirationTtl: BOT_VPS_CONFIG_TTL_SECONDS,
  });
}

async function handleVpsConfig(env, token) {
  const kv = sharedStateKv(env);
  if (!kv) return jsonError("state store not configured", 503, 1102);
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return jsonError("not found", 404, 1003);
  let key = "vps:" + token;
  let raw = await kv.get(key);
  if (!raw) {
    // Legacy key used by the first Bale-only implementation.
    key = "bale:vps:" + token;
    raw = await kv.get(key);
  }
  if (!raw) return jsonError("not found", 404, 1003);
  try {
    const config = await decryptBotJson(env, raw);
    // One-time config: consume it as soon as it has been decrypted so the
    // token cannot be replayed from logs or shell history.
    try {
      await kv.delete(key);
    } catch {
      /* TTL will expire it anyway */
    }
    return jsonResponse({ ok: true, config });
  } catch {
    return jsonError("not found", 404, 1003);
  }
}

function botChatAllowed(bot, chatId) {
  const raw = String(bot.env[bot.def.allowedEnv] || "").trim();
  if (!raw) return true;
  const allowed = raw.split(/[,\s]+/).filter(Boolean);
  return allowed.includes(String(chatId));
}

function botChunks(text, size) {
  const input = String(text || "");
  if (input.length <= size) return input ? [input] : [];
  const chunks = [];
  let rest = input;
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size);
    if (cut < Math.floor(size * 0.5)) cut = size;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function telegramApi(bot, method, payload, timeoutMs = 15000) {
  if (!bot.token) throw new Error(bot.def.tokenEnv + " is not configured");
  let res;
  try {
    res = await fetchWithTimeout(
      bot.def.apiBase + bot.token + "/" + method,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload || {}),
      },
      timeoutMs || 15000,
    );
  } catch {
    throw new Error(bot.def.label + " API network error");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || (data.ok !== true && data.OK !== true)) {
    const desc =
      data && data.description
        ? String(data.description).slice(0, 200)
        : "HTTP " + res.status;
    throw new Error(bot.def.label + " API " + method + " failed: " + desc);
  }
  return data.result;
}

async function rubikaApi(bot, method, payload, timeoutMs = 15000) {
  if (!bot.token) throw new Error(bot.def.tokenEnv + " is not configured");
  let res;
  try {
    res = await fetchWithTimeout(
      bot.def.apiBase + bot.token + "/" + method,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload || {}),
      },
      timeoutMs || 15000,
    );
  } catch {
    throw new Error("Rubika API network error");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.status !== "OK") {
    const status =
      data && data.status ? String(data.status).slice(0, 100) : "HTTP " + res.status;
    const detail = data && data.dev_message ? " — " + String(data.dev_message).slice(0, 180) : "";
    throw new Error("Rubika API " + method + " failed: " + status + detail);
  }
  return data.data;
}

async function botSend(bot, chatId, text) {
  const chunks = botChunks(text, 3500);
  for (const chunk of chunks) {
    if (bot.def.kind === "rubika") {
      await rubikaApi(bot, "sendMessage", { chat_id: String(chatId), text: chunk });
    } else {
      await telegramApi(bot, "sendMessage", { chat_id: String(chatId), text: chunk });
    }
  }
}

async function botDeleteMessage(bot, chatId, messageId) {
  if (messageId === undefined || messageId === null) return;
  try {
    if (bot.def.kind === "rubika") {
      await rubikaApi(bot, "deleteMessage", {
        chat_id: String(chatId),
        message_id: String(messageId),
      });
    } else {
      await telegramApi(bot, "deleteMessage", { chat_id: String(chatId), message_id: messageId });
    }
  } catch {
    /* deleting the user's message is best effort */
  }
}

async function rubikaChatIsPrivate(bot, chatId) {
  const key = String(chatId || "");
  if (!key) return false;
  if (rubikaChatTypeCache.has(key)) return rubikaChatTypeCache.get(key);
  try {
    const data = await rubikaApi(bot, "getChat", { chat_id: key });
    const chat =
      data && typeof data === "object" && data.chat && typeof data.chat === "object"
        ? data.chat
        : data;
    const type = chat && chat.chat_type != null ? String(chat.chat_type) : "";
    const isPrivate = type === "User" || type.toLowerCase() === "user";
    if (rubikaChatTypeCache.size >= 512) rubikaChatTypeCache.clear();
    rubikaChatTypeCache.set(key, isPrivate);
    return isPrivate;
  } catch {
    return false;
  }
}

function unwrapRubikaUpdate(update) {
  if (update && typeof update === "object" && update.update && typeof update.update === "object") {
    return update.update;
  }
  return update;
}

async function parseRubikaMessage(bot, update) {
  const u = unwrapRubikaUpdate(update);
  if (!u || typeof u !== "object") return null;
  const type = String(u.type || "");
  if (type === "StartedBot") {
    const started =
      u.started_bot && typeof u.started_bot === "object" ? u.started_bot : {};
    const chatId = String(u.chat_id || started.chat_id || "");
    if (!chatId) return null;
    if (!(await rubikaChatIsPrivate(bot, chatId))) return null;
    return { chatId, messageId: null, chatType: "private", text: "/start" };
  }
  if (type !== "NewMessage") return null;
  const chatId = u.chat_id != null ? String(u.chat_id) : "";
  const message =
    u.new_message && typeof u.new_message === "object" ? u.new_message : {};
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!chatId || !text) return null;
  if (!(await rubikaChatIsPrivate(bot, chatId))) return null;
  return {
    chatId,
    messageId: message.message_id,
    chatType: "private",
    text,
  };
}

function cfErrorMessage(r, title) {
  let msg = "";
  const data = r && r.data;
  if (data && Array.isArray(data.errors) && data.errors.length) {
    msg = data.errors
      .map((e) => {
        if (!e) return "";
        return (e.code ? "[" + e.code + "] " : "") + (e.message || "");
      })
      .join(" | ");
  } else {
    msg = String((r && r.text) || "")
      .replace(/\s+/g, " ")
      .slice(0, 260) || "HTTP " + String((r && r.status) || "?");
  }
  if (
    (r && (r.status === 401 || r.status === 403)) ||
    msg.indexOf("10000") >= 0
  ) {
    msg =
      "دسترسی رد شد؛ توکن/کلید و دسترسی‌های Workers Scripts، Workers KV Storage و Account Settings را بررسی کنید. " +
      msg;
  }
  return title + ": " + msg;
}

async function cfRequest(auth, method, path, options) {
  options = options || {};
  const headers = {
    Authorization: "Bearer " + auth.token,
    Accept: "application/json",
  };
  let body;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.body !== undefined) {
    if (options.contentType) headers["Content-Type"] = options.contentType;
    body = options.body;
  }
  let res;
  try {
    res = await fetchWithTimeout(
      CF_API_BASE + String(path || "").replace(/^\/+/, ""),
      {
        method,
        headers,
        body,
        redirect: "manual",
      },
      options.timeoutMs || 30000,
    );
  } catch {
    throw new Error("Cloudflare API network error");
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data, text };
}

function cfEnsureOk(r, title) {
  if (r && r.status >= 200 && r.status < 300 && r.data && r.data.success === true) {
    return r.data;
  }
  throw new Error(cfErrorMessage(r, title));
}

async function ensureBaleKv(auth, accountId, title) {
  let page = 1;
  while (page <= 20) {
    const r = await cfRequest(
      auth,
      "GET",
      "/accounts/" +
        encodeURIComponent(accountId) +
        "/storage/kv/namespaces?per_page=100&page=" +
        page,
      { timeoutMs: 20000 },
    );
    const d = cfEnsureOk(r, "دریافت فضاهای KV");
    const items = Array.isArray(d.result) ? d.result : [];
    for (const item of items) {
      if (item && item.title === title) {
        return { id: item.id, title, created: false };
      }
    }
    const total =
      d.result_info && d.result_info.total_pages
        ? Number(d.result_info.total_pages)
        : 1;
    if (!Number.isFinite(total) || page >= total) break;
    page++;
  }
  const cr = await cfRequest(
    auth,
    "POST",
    "/accounts/" + encodeURIComponent(accountId) + "/storage/kv/namespaces",
    { json: { title }, timeoutMs: 20000 },
  );
  const cd = cfEnsureOk(cr, "ساخت فضای KV");
  return { id: cd.result.id, title, created: true };
}

async function deployBaleCloudflare(env, state) {
  const cf = state.cf || {};
  const auth = cf.auth || {};
  const accountId = String(cf.accountId || "");
  const name = String(cf.name || "");
  if (!/^[A-Za-z0-9._-]{20,512}$/.test(String(auth.token || ""))) {
    throw new Error("توکن کلادفلر در وضعیت موجود نیست؛ لطفاً از /cloudflare شروع کنید.");
  }
  if (!ID_RE.test(accountId)) throw new Error("حساب Cloudflare انتخاب نشده است.");
  if (!SCRIPT_RE.test(name)) throw new Error("نام Worker معتبر نیست.");

  let subdomain = String(cf.subdomain || "");
  if (!subdomain) throw new Error("زیردامنه workers.dev انتخاب نشده است.");
  if (!cf.subdomainExisting) {
    const sr = await cfRequest(
      auth,
      "PUT",
      "/accounts/" + encodeURIComponent(accountId) + "/workers/subdomain",
      { json: { subdomain }, timeoutMs: 20000 },
    );
    const sd = cfEnsureOk(sr, "ساخت زیردامنه workers.dev");
    if (sd.result && sd.result.subdomain) {
      subdomain = String(sd.result.subdomain);
    }
    // Keep state truthful so a later /retry (e.g. after a failed upload) does
    // not try to create the same workers.dev subdomain again.
    cf.subdomainExisting = true;
    cf.subdomain = subdomain;
  }

  const kv = await ensureBaleKv(auth, accountId, name);
  const source = await getPanelSource();
  const panelSecret = randomHex(32);
  const password = String(cf.password || "");
  if (password.length < 6 || password.length > 512) {
    throw new Error("رمز پنل معتبر نیست.");
  }

  const metadata = {
    main_module: "worker-panel.js",
    compatibility_date: "2026-01-01",
    bindings: [
      { type: "kv_namespace", name: "PANEL", namespace_id: kv.id },
      { type: "secret_text", name: "PANEL_PASSWORD", text: password },
      { type: "secret_text", name: "PANEL_SECRET", text: panelSecret },
    ],
  };
  const form = new FormData();
  form.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" }),
  );
  form.append(
    "worker-panel.js",
    new Blob([source], { type: "application/javascript+module" }),
    "worker-panel.js",
  );

  const upload = await cfRequest(
    auth,
    "PUT",
    "/accounts/" +
      encodeURIComponent(accountId) +
      "/workers/scripts/" +
      encodeURIComponent(name),
    { body: form, timeoutMs: 60000 },
  );
  cfEnsureOk(upload, "آپلود پنل روی Cloudflare");

  const enable = await cfRequest(
    auth,
    "POST",
    "/accounts/" +
      encodeURIComponent(accountId) +
      "/workers/scripts/" +
      encodeURIComponent(name) +
      "/subdomain",
    { json: { enabled: true }, timeoutMs: 20000 },
  );
  cfEnsureOk(enable, "فعال‌سازی آدرس workers.dev");

  const host = name + "." + subdomain + ".workers.dev";
  let seeded = { skipped: true };
  if (cf.seed) {
    try {
      const kvPath =
        "/accounts/" +
        encodeURIComponent(accountId) +
        "/storage/kv/namespaces/" +
        encodeURIComponent(kv.id) +
        "/values/state";
      const current = await cfRequest(auth, "GET", kvPath, { timeoutMs: 20000 });
      if (current.status === 404) {
        const subToken = randomHex(24);
        const seedState = {
          inbounds: [
            {
              id: randomHex(5),
              remark: "Xray Edge",
              protocol: "vless",
              remote: "",
              path: "/ws",
              clients: [
                {
                  id: randomHex(5),
                  email: "parsa",
                  uuid: randomUuid(),
                  token: subToken,
                  created: new Date().toISOString(),
                  enabled: true,
                  expiresAt: null,
                  trafficLimitBytes: null,
                  usedBytes: 0,
                },
              ],
            },
          ],
          cleanIps: [],
        };
        const put = await cfRequest(auth, "PUT", kvPath, {
          body: JSON.stringify(seedState),
          contentType: "application/json",
          timeoutMs: 20000,
        });
        cfEnsureOk(put, "ذخیره کانفیگ اولیه در KV");
        seeded = {
          created: true,
          email: "parsa",
          subUrl: "https://" + host + "/sub/" + subToken,
        };
      } else if (current.status >= 200 && current.status < 300) {
        seeded = { existing: true };
      } else {
        cfEnsureOk(current, "بررسی وضعیت KV");
      }
    } catch (seedErr) {
      seeded = {
        failed: true,
        error: String((seedErr && seedErr.message) || seedErr).slice(0, 300),
      };
    }
  }

  return {
    host,
    panelUrl: "https://" + host,
    workerName: name,
    password,
    kvTitle: kv.title,
    kvCreated: kv.created,
    seeded,
  };
}

function baleCfResultText(result) {
  let text =
    "✅ پنل Cloudflare Workers ساخته شد!\n\n" +
    "🔗 آدرس پنل: " + result.panelUrl + "/login\n" +
    "🔑 رمز ورود: " + result.password + "\n" +
    "🗄 فضای KV: " + result.kvTitle + (result.kvCreated ? " (جدید)" : " (موجود)") + "\n";
  if (result.seeded && result.seeded.created) {
    text +=
      "🧩 کانفیگ اولیه VLESS (اینباند Xray Edge، کلاینت parsa) ساخته شد.\n" +
      "📎 لینک اشتراک: " + result.seeded.subUrl + "\n";
  } else if (result.seeded && result.seeded.existing) {
    text += "🧩 فضای KV از قبل داده داشت و دست‌نخورده باقی ماند.\n";
  } else if (result.seeded && result.seeded.failed) {
    text +=
      "⚠️ پنل ساخته شد اما کانفیگ اولیه ساخته نشد: " +
      (result.seeded.error || "خطای نامشخص") +
      "\nمی‌توانید بعداً از داشبورد پنل اینباند و کلاینت بسازید.\n";
  } else {
    text += "ℹ️ کانفیگ اولیه ساخته نشد؛ از داشبورد پنل اینباند و کلاینت بسازید.\n";
  }
  text +=
    "\n⏳ اگر آدرس تازه ساخته‌شده ابتدا 404 داد، ۳۰ تا ۹۰ ثانیه صبر کنید و دوباره باز کنید.\n" +
    "🔐 توکن کلادفلر فقط به api.cloudflare.com فرستاده شد و وضعیت گفتگو پاک شد.";
  return text;
}

function parseTelegramMessage(update) {
  const message = update && update.message;
  if (!message || !message.chat) return null;
  const chat = message.chat;
  if (chat.id === undefined || chat.id === null) return null;
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text) return null;
  return {
    chatId: String(chat.id),
    messageId: message.message_id,
    chatType: String(chat.type || ""),
    text,
  };
}

function baleCommandOf(text) {
  const first = String(text || "").trim().split(/\s+/)[0] || "";
  if (!first.startsWith("/")) return "";
  return first.split("@")[0].toLowerCase();
}

function baleYesNo(text) {
  const value = baleNormalizeDigits(String(text || "").trim().toLowerCase());
  if (["بله", "آره", "اره", "بلی", "yes", "y", "1", "true", "فعال"].includes(value)) {
    return true;
  }
  if (["خیر", "نه", "no", "n", "0", "false", "غیرفعال", "لغو"].includes(value)) {
    return false;
  }
  return null;
}

function baleHelpText() {
  return (
    "🤖 ربات راه‌اندازی Xray Panel\n\n" +
    "دستورها:\n" +
    "/cloudflare — ساخت پنل روی Cloudflare Workers (بدون سرور)\n" +
    "/vps — نصب پنل پایتونی روی VPS با دامنه و HTTPS\n" +
    "/status — وضعیت عملیات جاری\n" +
    "/retry — تلاش دوباره پس از خطا\n" +
    "/cancel — لغو عملیات\n" +
    "/help — راهنما\n\n" +
    "اطلاعات حساس فقط برای همان مرحله استفاده می‌شود، رمزنگاری‌شده و موقت نگه داشته می‌شود و پیام‌های توکن/رمز در صورت امکان از چت حذف می‌شوند."
  );
}

function parseBaleDomain(text) {
  let raw = String(text || "").trim().toLowerCase();
  raw = raw.replace(/^https?:\/\//, "").split("/")[0].replace(/\.$/, "");
  if (
    !/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      raw,
    )
  ) {
    return "";
  }
  return raw;
}

async function runCfDeploy(m, chatId, state) {
  state.step = "cf_deploying";
  try {
    await botSaveState(m, chatId, state);
  } catch {
    /* ignore transient KV write failure */
  }
  try {
    await botSend(m, chatId, "⏳ در حال ساخت پنل روی Cloudflare...");
  } catch {
    /* keep going even if the progress message fails */
  }
  try {
    const result = await deployBaleCloudflare(m.env, state);
    await botDeleteState(m, chatId);
    await botSend(m, chatId, baleCfResultText(result));
  } catch (error) {
    state.step = "cf_retry";
    try {
      await botSaveState(m, chatId, state);
    } catch {
      /* ignore */
    }
    const detail = String((error && error.message) || error)
      .replace(/\s+/g, " ")
      .slice(0, 700);
    try {
      await botSend(m,
        chatId,
        "❌ ساخت پنل ناموفق بود:\n" +
          detail +
          "\n\nبرای تلاش دوباره /retry را بفرستید یا با /cancel لغو کنید.",
      );
    } catch {
      /* ignore */
    }
  }
}

async function finalizeVps(m, chatId, state, origin) {
  const vps = state.vps || {};
  const token = randomHex(24);
  const config = {
    domain: vps.domain,
    adminUsername: "admin",
    adminPassword: vps.password,
    clientEmail: "parsa",
    inboundRemark: "Xray Edge",
    wsPath: "/ws",
    xrayListenPort: 10000,
    createdAt: new Date().toISOString(),
  };
  try {
    await saveVpsConfig(m, token, config);
  } catch (error) {
    state.step = "vps_retry";
    try {
      await botSaveState(m, chatId, state);
    } catch {
      /* ignore */
    }
    await botSend(m,
      chatId,
      "❌ ذخیره تنظیمات موقت ناموفق بود: " +
        String((error && error.message) || error).slice(0, 200) +
        "\nچند لحظه بعد /retry را بفرستید یا /cancel کنید.",
    );
    return;
  }
  await botDeleteState(m, chatId);
  const base = String(origin || m.origin || "").replace(/\/+$/, "");
  const command =
    "curl -fsSL " +
    base +
    "/bale/bootstrap.sh | sudo bash -s -- --setup-url " +
    base +
    " --token " +
    token;
  await botSend(m,
    chatId,
    "🖥 دستور نصب پنل پایتونی روی VPS آماده است.\n\n" +
      "دامنه: " + config.domain + "\n" +
      "آدرس پنل: https://" + config.domain + "/login\n" +
      "نام کاربری: admin\n" +
      "رمز عبور: " + config.adminPassword + "\n\n" +
      "این دستور را در ترمینال VPS (اوبونتو/دبیان، با کاربر root) اجرا کنید:\n\n" +
      command +
      "\n\nاسکریپت به‌طور خودکار وابستگی‌ها، Xray، پنل، nginx و گواهی HTTPS را نصب می‌کند، مدیر و اولین کانفیگ VLESS/WS (کلاینت parsa) را می‌سازد و سرویس‌ها را راه‌اندازی می‌کند.\n" +
      "توکن داخل دستور یک‌بارمصرف و تا ۱ ساعت معتبر است؛ رمز عبور داخل دستور نیست. بعد از نصب با همین رمز وارد شوید.",
  );
}

async function handleCfText(m, chatId, messageId, text, state) {
  if (state.step === "cf_token") {
    const token = text.trim();
    const validFormat = /^[A-Za-z0-9._-]{20,512}$/.test(token);
    // Delete the incoming message even when the format is wrong: it may be
    // a truncated or mistyped real token.
    await botDeleteMessage(m, chatId, messageId);
    if (!validFormat) {
      await botSend(m,
        chatId,
        "فرمت توکن معتبر نیست. توکن API کلادفلر را کامل کپی و بفرستید، یا /cancel.",
      );
      return;
    }
    const r = await cfRequest({ token }, "GET", "accounts", { timeoutMs: 20000 });
    if (
      r.status === 401 ||
      r.status === 403 ||
      (r.data &&
        Array.isArray(r.data.errors) &&
        r.data.errors.some((e) => e && e.code === 10000))
    ) {
      await botSend(m,
        chatId,
        "❌ توکن رد شد. مطمئن شوید توکن فعال است و دسترسی‌های Workers Scripts: Edit، Workers KV Storage: Edit و Account Settings: Read را دارد. دوباره توکن را بفرستید یا /cancel.",
      );
      return;
    }
    if (!r.ok || !r.data || r.data.success !== true || !Array.isArray(r.data.result)) {
      await botSend(m, chatId, "❌ " + cfErrorMessage(r, "دریافت حساب‌ها"));
      return;
    }
    const accounts = r.data.result
      .map((a) => ({ id: String((a && a.id) || ""), name: String((a && a.name) || "") }))
      .filter((a) => ID_RE.test(a.id));
    if (!accounts.length) {
      await botSend(m,
        chatId,
        "هیچ حساب Cloudflare با این توکن پیدا نشد. دسترسی Account Settings: Read را بررسی کنید یا /cancel.",
      );
      return;
    }
    state.cf = {
      auth: { token },
      accounts,
      accountId: "",
      name: "",
      subdomain: "",
      subdomainExisting: false,
      password: "",
      seed: true,
    };
    if (accounts.length === 1) {
      state.cf.accountId = accounts[0].id;
      state.step = "cf_name";
      await botSaveState(m, chatId, state);
      await botSend(m,
        chatId,
        "حساب انتخاب شد: " +
          (accounts[0].name ? accounts[0].name + " — " : "") +
          accounts[0].id +
          "\n\nنام Worker را بفرستید (حروف کوچک انگلیسی، عدد و خط تیره؛ مثلاً xray-panel). برای نام پیش‌فرض /skip را بفرستید.\nاگر Worker با این نام وجود داشته باشد به‌روزرسانی می‌شود.",
      );
    } else {
      state.step = "cf_account";
      await botSaveState(m, chatId, state);
      const lines = accounts
        .map((a, i) => i + 1 + ". " + (a.name || "بدون نام") + " — " + a.id)
        .join("\n");
      await botSend(m, chatId, "چند حساب پیدا شد؛ شماره حساب را بفرستید:\n" + lines);
    }
    return;
  }

  if (state.step === "cf_account") {
    const cf = state.cf;
    const raw = baleNormalizeDigits(text).trim();
    let chosen = null;
    if (/^\d{1,2}$/.test(raw)) {
      const idx = Number(raw) - 1;
      if (idx >= 0 && idx < cf.accounts.length) chosen = cf.accounts[idx];
    }
    if (!chosen) {
      chosen = cf.accounts.find(
        (a) => a.id.toLowerCase() === raw.toLowerCase(),
      );
    }
    if (!chosen) {
      await botSend(m,
        chatId,
        "شماره یا شناسه حساب معتبر نیست. یکی از شماره‌های بالا را بفرستید یا /cancel.",
      );
      return;
    }
    cf.accountId = chosen.id;
    state.step = "cf_name";
    await botSaveState(m, chatId, state);
    await botSend(m,
      chatId,
      "حساب انتخاب شد: " +
        (chosen.name || "بدون نام") +
        "\n\nنام Worker را بفرستید (پیش‌فرض: xray-panel — با /skip).",
    );
    return;
  }

  if (state.step === "cf_name") {
    let name = text.trim().toLowerCase();
    if (name === "/skip" || name === "-" || name === "پیش‌فرض") name = "xray-panel";
    if (!SCRIPT_RE.test(name)) {
      await botSend(m,
        chatId,
        "نام Worker معتبر نیست؛ فقط حروف کوچک انگلیسی، عدد و خط تیره (حداکثر ۶۳ کاراکتر). دوباره بفرستید.",
      );
      return;
    }
    state.cf.name = name;
    const r = await cfRequest(
      state.cf.auth,
      "GET",
      "/accounts/" +
        encodeURIComponent(state.cf.accountId) +
        "/workers/subdomain",
      { timeoutMs: 20000 },
    );
    if (r.ok && r.data && r.data.success === true) {
      const existing =
        r.data.result && r.data.result.subdomain
          ? String(r.data.result.subdomain)
          : "";
      if (existing) {
        state.cf.subdomain = existing;
        state.cf.subdomainExisting = true;
        state.step = "cf_password";
        await botSaveState(m, chatId, state);
        await botSend(m,
          chatId,
          "زیردامنه Workers موجود است: " +
            existing +
            ".workers.dev\n\nرمز ورود پنل را بفرستید (حداقل ۶ کاراکتر) یا /random برای رمز تصادفی. پیام شما حذف می‌شود.",
        );
      } else {
        state.step = "cf_subdomain";
        await botSaveState(m, chatId, state);
        await botSend(m,
          chatId,
          "زیردامنه workers.dev را انتخاب کنید (۳ تا ۶۳ کاراکتر؛ حروف کوچک انگلیسی، عدد و خط تیره):",
        );
      }
    } else if (r.status === 404) {
      state.step = "cf_subdomain";
      await botSaveState(m, chatId, state);
      await botSend(m,
        chatId,
        "زیردامنه workers.dev را انتخاب کنید (۳ تا ۶۳ کاراکتر؛ حروف کوچک انگلیسی، عدد و خط تیره):",
      );
    } else {
      await botSend(m,
        chatId,
        "❌ " +
          cfErrorMessage(r, "بررسی زیردامنه Workers") +
          "\nنام Worker را دوباره بفرستید یا /cancel.",
      );
    }
    return;
  }

  if (state.step === "cf_subdomain") {
    const sub = text.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/.test(sub)) {
      await botSend(m,
        chatId,
        "زیردامنه معتبر نیست؛ ۳ تا ۶۳ کاراکتر با حروف کوچک، عدد و خط تیره (نه با خط تیره شروع/تمام نشود).",
      );
      return;
    }
    state.cf.subdomain = sub;
    state.cf.subdomainExisting = false;
    state.step = "cf_password";
    await botSaveState(m, chatId, state);
    await botSend(m,
      chatId,
      "رمز ورود پنل را بفرستید (حداقل ۶ کاراکتر) یا /random برای رمز تصادفی. پیام شما حذف می‌شود.",
    );
    return;
  }

  if (state.step === "cf_password") {
    await botDeleteMessage(m, chatId, messageId);
    let password = text.trim();
    if (["/random", "random", "تصادفی"].includes(password.toLowerCase())) {
      password = randomAlphaNum(16);
    }
    if (
      password.length < 6 ||
      password.length > 128 ||
      /[\x00-\x1f\x7f]/.test(password)
    ) {
      await botSend(m,
        chatId,
        "رمز باید بین ۶ تا ۱۲۸ کاراکتر و بدون خط جدید باشد. دوباره بفرستید یا /random.",
      );
      return;
    }
    state.cf.password = password;
    state.step = "cf_seed";
    await botSaveState(m, chatId, state);
    await botSend(m,
      chatId,
      "کانفیگ اولیه VLESS (اینباند Xray Edge + کلاینت parsa) ساخته شود؟\nبله یا خیر را بفرستید.",
    );
    return;
  }

  if (state.step === "cf_seed") {
    const yn = baleYesNo(text);
    if (yn === null) {
      await botSend(m, chatId, "لطفاً «بله» یا «خیر» را بفرستید.");
      return;
    }
    state.cf.seed = yn;
    await runCfDeploy(m, chatId, state);
    return;
  }

  if (state.step === "cf_retry" || state.step === "cf_deploying") {
    await botSend(m, chatId, "برای تلاش دوباره /retry را بفرستید یا /cancel کنید.");
    return;
  }

  await botSend(m, chatId, "برای شروع دوباره /cloudflare یا /cancel را بفرستید.");
}

async function handleVpsText(m, chatId, messageId, text, state, origin) {
  if (state.step === "vps_domain") {
    const domain = parseBaleDomain(text);
    if (!domain) {
      await botSend(m,
        chatId,
        "دامنه معتبر نیست؛ یک دامنه مثل panel.example.com بفرستید (بدون https و مسیر). برای لغو /cancel.",
      );
      return;
    }
    state.vps = { domain, password: "" };
    state.step = "vps_password";
    await botSaveState(m, chatId, state);
    await botSend(m,
      chatId,
      "✅ دامنه: " +
        domain +
        "\n\nرمز عبور مدیر پنل (نام کاربری: admin) را بفرستید (حداقل ۸ کاراکتر) یا /random برای رمز تصادفی. پیام شما حذف می‌شود.",
    );
    return;
  }

  if (state.step === "vps_password") {
    await botDeleteMessage(m, chatId, messageId);
    let password = text.trim();
    if (["/random", "random", "تصادفی"].includes(password.toLowerCase())) {
      password = randomAlphaNum(16);
    }
    if (!/^[\x21-\x7e]{8,128}$/.test(password)) {
      await botSend(m,
        chatId,
        "رمز باید بین ۸ تا ۱۲۸ کاراکتر انگلیسی/عددی/نماد و بدون فاصله باشد. دوباره بفرستید یا /random.",
      );
      return;
    }
    state.vps.password = password;
    await botSaveState(m, chatId, state);
    await finalizeVps(m, chatId, state, origin);
    return;
  }

  if (state.step === "vps_retry") {
    await botSend(m, chatId, "برای تلاش دوباره /retry را بفرستید یا /cancel کنید.");
    return;
  }

  await botSend(m, chatId, "برای شروع دوباره /vps یا /cancel را بفرستید.");
}

async function handleBotUpdate(m, update, origin) {
  const msg =
    m.def.kind === "rubika"
      ? await parseRubikaMessage(m, update)
      : parseTelegramMessage(update);
  if (!msg) return;
  // Setup flows contain panel passwords and one-time install tokens: only
  // ever operate in a private chat with the bot (never in groups/channels).
  if (m.def.kind !== "rubika" && msg.chatType !== "private") return;
  if (!botChatAllowed(m, msg.chatId)) return;
  const { chatId, messageId, text } = msg;
  const cmd = baleCommandOf(text);

  if (cmd === "/cancel") {
    await botDeleteState(m, chatId);
    await botSend(m, chatId, "❎ عملیات لغو شد.");
    return;
  }
  if (cmd === "/start" || cmd === "/help") {
    if (cmd === "/start") await botDeleteState(m, chatId);
    await botSend(m, chatId, baleHelpText());
    return;
  }
  if (cmd === "/cloudflare") {
    await botDeleteState(m, chatId);
    await botSaveState(m, chatId, { flow: "cf", step: "cf_token" });
    await botSend(m,
      chatId,
      "🧩 راه‌اندازی پنل Cloudflare Workers\n\n" +
        "یک توکن API از کلادفلر با این دسترسی‌ها بسازید:\n" +
        "• Account → Workers Scripts: Edit\n" +
        "• Account → Workers KV Storage: Edit\n" +
        "• Account → Account Settings: Read\n\n" +
        "توکن را همین‌جا بفرستید. توکن فقط برای ساخت پنل در حساب خودتان به api.cloudflare.com فرستاده می‌شود، رمزنگاری‌شده و موقت نگه داشته می‌شود و پیام شما پس از خواندن حذف می‌شود.\n\n" +
        "برای لغو: /cancel",
    );
    return;
  }
  if (cmd === "/vps") {
    await botDeleteState(m, chatId);
    await botSaveState(m, chatId, { flow: "vps", step: "vps_domain" });
    await botSend(m,
      chatId,
      "🖥 راه‌اندازی پنل پایتونی روی VPS (اوبونتو/دبیان)\n\n" +
        "دامنه پنل را بفرستید؛ مثلاً:\npanel.example.com\n\n" +
        "دامنه باید رکورد A به IP سرور داشته باشد تا گواهی HTTPS گرفته شود.\n" +
        "برای لغو: /cancel",
    );
    return;
  }

  const state = await botGetState(m, chatId);
  if (cmd === "/status") {
    if (!state) {
      await botSend(m, chatId, "وضعیت: آماده. یکی از /cloudflare یا /vps را بفرستید.");
    } else {
      const stepNames = {
        cf_token: "در انتظار توکن کلادفلر",
        cf_account: "انتخاب حساب",
        cf_name: "انتخاب نام Worker",
        cf_subdomain: "انتخاب زیردامنه",
        cf_password: "انتظار رمز پنل",
        cf_seed: "انتخاب کانفیگ اولیه",
        cf_deploying: "در حال ساخت پنل",
        cf_retry: "آماده تلاش دوباره (/retry)",
        vps_domain: "انتظار دامنه VPS",
        vps_password: "انتظار رمز مدیر",
        vps_retry: "آماده تلاش دوباره (/retry)",
      };
      await botSend(m,
        chatId,
        "وضعیت: " +
          (state.flow === "cf" ? "راه‌اندازی Cloudflare" : "راه‌اندازی VPS") +
          " — " +
          (stepNames[state.step] || state.step),
      );
    }
    return;
  }
  if (cmd === "/retry") {
    if (
      state &&
      state.flow === "cf" &&
      (state.step === "cf_retry" || state.step === "cf_deploying")
    ) {
      await runCfDeploy(m, chatId, state);
    } else if (state && state.flow === "vps" && state.step === "vps_retry") {
      await finalizeVps(m, chatId, state, origin);
    } else {
      await botSend(m, chatId, "عملیات قابل تکراری وجود ندارد.");
    }
    return;
  }
  if (!state) {
    await botSend(m,
      chatId,
      "برای شروع یکی از دستورها را بفرستید:\n/cloudflare — پنل Cloudflare Workers\n/vps — پنل پایتونی روی VPS\n/help — راهنما",
    );
    return;
  }
  if (
    cmd &&
    !["/start", "/help", "/cancel", "/cloudflare", "/vps", "/status", "/retry"].includes(cmd)
  ) {
    await botSend(m, chatId, "دستور شناخته نشد. برای لغو /cancel را بفرستید.");
    return;
  }
  if (state.flow === "cf") {
    await handleCfText(m, chatId, messageId, text, state);
  } else if (state.flow === "vps") {
    await handleVpsText(m, chatId, messageId, text, state, origin);
  }
}

async function handleBotWebhook(request, url, env, ctx, platform) {
  const bot = makeBot(env, platform);
  if (!bot.token || !bot.secret) {
    return jsonError(platform + " bot is not configured", 503, 1101);
  }
  if (!bot.state) {
    return jsonError(platform + " state store is not configured", 503, 1102);
  }
  let provided = "";
  const prefix = "/" + bot.def.route + "/webhook/";
  if (url.pathname.startsWith(prefix)) {
    try {
      provided = decodeURIComponent(url.pathname.slice(prefix.length));
    } catch {
      provided = "";
    }
  }
  if (!provided) {
    provided =
      request.headers.get("X-Bale-Api-Secret-Token") ||
      request.headers.get("X-Soroush-Api-Secret-Token") ||
      request.headers.get("X-Telegram-Bot-Api-Secret-Token") ||
      "";
  }
  if (!timingSafeEqualText(provided, bot.secret)) {
    return jsonError("forbidden", 403, 1001);
  }
  const okBody = bot.def.kind === "rubika" ? { status: "OK" } : { ok: true };
  let update;
  try {
    update = await request.json();
  } catch {
    return jsonResponse(okBody);
  }
  const task = handleBotUpdate(bot, update, url.origin).catch(async () => {
    let target = null;
    if (bot.def.kind === "rubika") {
      const u = unwrapRubikaUpdate(update);
      const rawChat =
        (u && u.chat_id != null ? String(u.chat_id) : "") ||
        (u && u.started_bot && u.started_bot.chat_id != null
          ? String(u.started_bot.chat_id)
          : "");
      if (rawChat && (await rubikaChatIsPrivate(bot, rawChat))) {
        target = { chatId: rawChat };
      }
    } else {
      target = parseTelegramMessage(update);
      if (target && target.chatType && target.chatType !== "private") target = null;
    }
    if (!target || !botChatAllowed(bot, target.chatId)) return;
    try {
      await botSend(
        bot,
        target.chatId,
        "❌ خطای غیرمنتظره در پردازش درخواست رخ داد. لطفاً دوباره تلاش کنید یا /cancel را بفرستید.",
      );
    } catch {
      /* best effort */
    }
  });
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  } else {
    await task;
  }
  return jsonResponse(okBody);
}

async function handleTelegramPoll(bot) {
  let offset = 0;
  try {
    const raw = await bot.state.get(bot.prefix + "offset");
    const parsed = Number(raw || 0);
    if (Number.isFinite(parsed) && parsed > 0) offset = Math.floor(parsed);
  } catch {
    return;
  }
  let updates;
  try {
    const payload = { limit: 20, timeout: 0 };
    if (offset > 0) payload.offset = offset;
    const result = await telegramApi(bot, "getUpdates", payload, 20000);
    updates = Array.isArray(result) ? result : [];
  } catch {
    return;
  }
  if (!updates.length) return;
  for (const update of updates) {
    const updateId = Number(update && update.update_id);
    if (Number.isFinite(updateId)) {
      if (updateId < offset) continue;
      offset = updateId + 1;
    }
    try {
      await handleBotUpdate(bot, update, bot.origin);
    } catch {
      /* keep processing the rest of the batch */
    }
  }
  if (offset > 0) {
    try {
      await bot.state.put(bot.prefix + "offset", String(offset));
    } catch {
      /* next scheduled run will retry the batch */
    }
  }
}

async function handleRubikaPoll(bot) {
  let offset = "";
  try {
    offset = String((await bot.state.get(bot.prefix + "offset")) || "");
  } catch {
    return;
  }
  let data;
  try {
    const payload = { limit: 20 };
    if (offset) payload.offset_id = offset;
    data = await rubikaApi(bot, "getUpdates", payload, 20000);
  } catch {
    return;
  }
  const updates = data && Array.isArray(data.updates) ? data.updates : [];
  const next =
    data && data.next_offset_id !== undefined && data.next_offset_id !== null
      ? String(data.next_offset_id)
      : "";
  for (const update of updates) {
    try {
      await handleBotUpdate(bot, update, bot.origin);
    } catch {
      /* keep processing the rest of the batch */
    }
  }
  if (next) {
    try {
      await bot.state.put(bot.prefix + "offset", next);
    } catch {
      /* next scheduled run will retry the batch */
    }
  }
}

function pollEnabled(env, def) {
  const transport = String((env && env[def.transportEnv]) || "").trim().toLowerCase();
  return transport !== "webhook";
}

async function handleBotPoll(env, platform) {
  const bot = makeBot(env, platform);
  if (!bot.token || !bot.state) return;
  if (bot.def.kind === "rubika") {
    await handleRubikaPoll(bot);
  } else {
    await handleTelegramPoll(bot);
  }
}

async function getBootstrapScript() {
  const now = Date.now();
  if (bootstrapScriptCache.text && now - bootstrapScriptCache.at < PANEL_SOURCE_TTL_MS) {
    return bootstrapScriptCache.text;
  }
  const failures = [];
  for (const sourceUrl of BOOTSTRAP_SOURCE_URLS) {
    try {
      const res = await fetchWithTimeout(
        sourceUrl,
        {
          method: "GET",
          headers: { Accept: "text/plain, */*", "User-Agent": "xray-panel-setup" },
          redirect: "follow",
        },
        15000,
      );
      if (!res.ok) {
        failures.push(sourceUrl + " -> HTTP " + res.status);
        continue;
      }
      const text = await res.text();
      if (text.length < 500 || text.indexOf("/bale/vps-config/") < 0) {
        failures.push(sourceUrl + " -> invalid source");
        continue;
      }
      bootstrapScriptCache = { text, at: Date.now() };
      return text;
    } catch (error) {
      failures.push(sourceUrl + " -> " + String((error && error.message) || error));
    }
  }
  throw new Error("Unable to fetch bootstrap script. " + failures.join(" | ").slice(0, 300));
}

async function handleBaleBootstrapScript() {
  try {
    const text = await getBootstrapScript();
    return textResponse(text, 200, "text/x-shellscript; charset=utf-8", {
      "Cache-Control": "public, max-age=300",
    });
  } catch (error) {
    return textResponse(
      "#!/bin/sh\necho \"bootstrap script temporarily unavailable\" >&2\nexit 1\n",
      502,
      "text/x-shellscript; charset=utf-8",
      { "Cache-Control": "no-store" },
    );
  }
}

async function handleBaleRepoArchive() {
  const failures = [];
  for (const sourceUrl of REPO_ARCHIVE_URLS) {
    // Buffer the archive (the source tarball is well under 1 MB) instead of
    // streaming the upstream body: piping codeload's chunked response through
    // the Worker stalled mid-download in production. A buffered Response has
    // a fixed Content-Length and downloads reliably.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const upstream = await fetch(sourceUrl, {
        method: "GET",
        headers: {
          Accept: "application/gzip, application/x-gzip, */*",
          "User-Agent": "xray-panel-setup",
        },
        redirect: "follow",
        signal: controller.signal,
      });
      if (!upstream.ok) {
        failures.push(sourceUrl + " -> HTTP " + upstream.status);
        continue;
      }
      const buffer = await upstream.arrayBuffer();
      if (!buffer || buffer.byteLength === 0) {
        failures.push(sourceUrl + " -> empty archive");
        continue;
      }
      const headers = baseHeaders({
        "Content-Type": "application/gzip",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": 'attachment; filename="xray-panel.tar.gz"',
        "Cache-Control": "no-store",
      });
      return new Response(buffer, { status: 200, headers });
    } catch (error) {
      failures.push(
        sourceUrl +
          " -> " +
          String((error && (error.name || error.message)) || error),
      );
    } finally {
      clearTimeout(timer);
    }
  }
  return textResponse(
    "repository archive temporarily unavailable: " + failures.join(" | ").slice(0, 300) + "\n",
    502,
    "text/plain; charset=utf-8",
    { "Cache-Control": "no-store" },
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: baseHeaders() });
    }

    const path = url.pathname;

    for (const platform of PLATFORM_ORDER) {
      const def = PLATFORM_DEFS[platform];
      const base = "/" + def.route;

      if (path === base + "/bootstrap.sh") {
        if (method !== "GET" && method !== "HEAD") {
          return textResponse("Method not allowed", 405, "text/plain; charset=utf-8");
        }
        return handleBaleBootstrapScript();
      }

      if (path === base + "/repo.tar.gz") {
        if (method !== "GET" && method !== "HEAD") {
          return textResponse("Method not allowed", 405, "text/plain; charset=utf-8");
        }
        return handleBaleRepoArchive();
      }

      if (path.startsWith(base + "/vps-config/")) {
        if (method !== "GET") return jsonError("method not allowed", 405, 1006);
        const token = path.slice((base + "/vps-config/").length);
        if (!token || token.indexOf("/") >= 0) {
          return jsonError("not found", 404, 1003);
        }
        return handleVpsConfig(env || {}, token);
      }

      if (path === base + "/webhook" || path.startsWith(base + "/webhook/")) {
        if (method !== "POST") return jsonError("method not allowed", 405, 1006);
        return handleBotWebhook(request, url, env || {}, ctx, platform);
      }
    }

    if (path === "/api/deploy/upload") {
      if (method !== "POST") return jsonError("method not allowed", 405, 1006);
      return handleDeployUpload(request);
    }

    if (path === "/api/cf/" || path.startsWith("/api/cf/")) {
      if (method !== "GET" && method !== "POST" && method !== "PUT") {
        return jsonError("method not allowed", 405, 1006);
      }
      return handleCfProxy(request, url);
    }

    if (method !== "GET" && method !== "HEAD") {
      return textResponse("Method not allowed", 405, "text/plain; charset=utf-8");
    }

    switch (path) {
      case "/":
      case "/index.html":
      case "/style.css":
      case "/app.js":
      case "/icon.svg":
        return handleAsset(path);
      case "/favicon.ico":
        return Response.redirect(url.origin + "/icon.svg", 302);
      case "/health":
      {
        const bots = {};
        for (const platform of PLATFORM_ORDER) {
          bots[platform] = Boolean(env && env[PLATFORM_DEFS[platform].tokenEnv]);
        }
        return jsonResponse({
          ok: true,
          service: "xray-panel-setup",
          ...bots,
        });
      }
      case "/api/panel-source":
        return handlePanelSource();
      case "/api/panel-source-info":
        return handlePanelSourceInfo();
      default:
        return textResponse("Not found", 404, "text/plain; charset=utf-8");
    }
  },

  async scheduled(event, env) {
    const safeEnv = env || {};
    for (const platform of PLATFORM_ORDER) {
      try {
        if (!pollEnabled(safeEnv, PLATFORM_DEFS[platform])) continue;
        await handleBotPoll(safeEnv, platform);
      } catch {
        /* best effort background polling */
      }
    }
  },
};
