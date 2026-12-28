// Xray Panel — Setup Wizard Worker
// ---------------------------------
// A small Cloudflare Worker that serves a Persian setup page (static assets
// live in ./setup-site/ in this repository) and acts as a narrow, stateless
// proxy to a fixed allow-list of Cloudflare API endpoints.
//
// Security model:
//   * The browser sends the user's Cloudflare API credentials only to this
//     Worker, which forwards them directly to api.cloudflare.com.
//   * Nothing is stored, logged, cached, or persisted by this Worker.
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
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const ASSET_TTL_MS = 5 * 60 * 1000;
const PANEL_SOURCE_TTL_MS = 5 * 60 * 1000;

const ID_RE = /^[a-f0-9]{32}$/i;
const SCRIPT_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const WORKERS_HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+workers\.dev$/;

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

async function handleCheck(url) {
  const raw = url.searchParams.get("url") || "";
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return jsonResponse({ status: 0, error: "invalid url" }, 400);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return jsonResponse({ status: 0, error: "invalid protocol" }, 400);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!WORKERS_HOST_RE.test(hostname) || parsed.username || parsed.password || parsed.port) {
    return jsonResponse({ status: 0, error: "host not allowed" }, 400);
  }
  if ((parsed.pathname !== "/health" && parsed.pathname !== "/login") || parsed.search || parsed.hash) {
    return jsonResponse({ status: 0, error: "path not allowed" }, 400);
  }
  try {
    const res = await fetchWithTimeout(
      parsed.toString(),
      {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "manual",
        cache: "no-store",
      },
      10000,
    );
    const body = await res.text();
    return jsonResponse({ status: res.status, body: body.slice(0, 1000) });
  } catch (error) {
    return jsonResponse({ status: 0, error: String((error && error.message) || error) });
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: baseHeaders() });
    }

    const path = url.pathname;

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
        return jsonResponse({ ok: true, service: "xray-panel-setup" });
      case "/api/panel-source":
        return handlePanelSource();
      case "/api/panel-source-info":
        return handlePanelSourceInfo();
      case "/api/check":
        return handleCheck(url);
      default:
        return textResponse("Not found", 404, "text/plain; charset=utf-8");
    }
  },
};
