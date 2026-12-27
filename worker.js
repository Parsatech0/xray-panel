/**
 * Xray WebSocket relay for Cloudflare Workers
 * -------------------------------------------
 * Bridges browser/app WebSocket connections (VLESS / VMess / Trojan over WS)
 * to an Xray server that is NOT directly reachable from the internet, e.g. a
 * home server behind CGNAT, or a server you want to hide behind Cloudflare.
 *
 * The Worker only forwards the WebSocket stream — it does not terminate TLS
 * for Xray and it never sees the client's UUID/password. Xray itself must have
 * a `ws` inbound (streamSettings.network = "ws") and the path configured here
 * must match that inbound's `wsSettings.path`.
 *
 * Deploy
 * ------
 *   npm i -g wrangler
 *   wrangler deploy worker.js --name xray-relay \
 *     --var REMOTE="example.com:443"
 *
 * Or with a `wrangler.toml` (see docs/cloudflare-worker.md):
 *
 *   [vars]
 *   REMOTE = "example.com:443"
 *   # ROUTES = '{"vless":"example.com:443","vmess":"example.com:8443"}'
 *
 * Environment variables
 * ---------------------
 *   REMOTE   host:port, or a full ws:// / wss:// / http:// / https:// URL.
 *            Default target for every path. Required unless ROUTES is set.
 *   ROUTES   Optional JSON object mapping public path -> target. A target may
 *            be a string ("host:port") or an object:
 *              { "remote": "host:port", "path": "/xray-ws", "host": "cdn.example.com" }
 *            Longest matching prefix wins. `path` overrides the path sent to
 *            Xray (useful when the public path differs from the Xray ws path).
 *   ORIGIN_HOST  Optional Host header override forwarded to Xray.
 *
 * Notes
 * -----
 * * Cloudflare Workers can only open outbound connections on a limited set of
 *   ports. Prefer 443 (TLS) or 80. Ports such as 8080/8443 also work in most
 *   plans. Pick the matching scheme automatically below.
 * * Set the Xray inbound to listen on 0.0.0.0 so the Worker can reach it, and
 *   use a firewall rule that only allows Cloudflare IPs if possible.
 * * This file intentionally has no dependencies and no build step.
 */

const CAMOUFLAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Edge CDN</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(900px 500px at 80% -10%, #12305c, transparent 60%), #070b14;
    color: #dbe7ff;
  }
  .box { max-width: 560px; padding: 40px 28px; text-align: center; }
  .badge {
    display: inline-block; padding: 4px 12px; margin-bottom: 18px;
    border: 1px solid #2c4a7d; border-radius: 999px;
    font-size: 12px; color: #8fb3e8; background: #0d1930;
  }
  h1 { margin: 0 0 10px; font-size: 28px; font-weight: 800; letter-spacing: -.4px; }
  p { margin: 0 0 8px; color: #8ba0c4; font-size: 14px; line-height: 1.7; }
  code { color: #a8ccff; }
</style>
</head>
<body>
  <div class="box">
    <span class="badge">EDGE NETWORK</span>
    <h1>This endpoint is online</h1>
    <p>The edge node is healthy. This address only serves WebSocket upgrades.</p>
    <p><code>GET /health</code> returns JSON status.</p>
  </div>
</body>
</html>`;

const DEFAULT_PORTS = { http: 80, https: 443, ws: 80, wss: 443 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Plain HTTP requests get a harmless page instead of a proxy error, so the
    // domain does not advertise that it is an Xray relay.
    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      if (url.pathname === "/health" || url.pathname === "/healthz") {
        return json({ ok: true, edge: "xray-relay", time: new Date().toISOString() });
      }
      return new Response(CAMOUFLAGE_HTML, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    const target = pickTarget(url, env);
    if (!target) {
      return new Response("No upstream configured for this path", { status: 404 });
    }

    // Build the outbound request. We keep the public path unless ROUTES gives
    // an explicit `path`, because Xray matches the WS path exactly.
    const upstreamUrl = new URL(url.toString());
    upstreamUrl.protocol = target.protocol;
    upstreamUrl.hostname = target.hostname;
    upstreamUrl.port = target.port;
    upstreamUrl.pathname = target.path || url.pathname;
    if (target.search) upstreamUrl.search = target.search;

    const headers = new Headers(request.headers);
    headers.set("Upgrade", "websocket");
    headers.set("Connection", "Upgrade");
    const hostHeader = target.hostHeader || env.ORIGIN_HOST;
    if (hostHeader) {
      // Some runtimes treat Host as a forbidden header; never fail the
      // upgrade just because of this optional override.
      try { headers.set("Host", hostHeader); } catch {}
    }

    let upstream;
    try {
      upstream = await fetch(new Request(upstreamUrl.toString(), {
        method: "GET",
        headers,
        redirect: "manual",
      }));
    } catch (err) {
      return new Response(`Upstream connection failed: ${err && err.message ? err.message : err}`, {
        status: 502,
      });
    }

    const remote = upstream.webSocket;
    if (!remote) {
      // Upstream refused the upgrade (wrong path, Xray down, port blocked…).
      return new Response("Upstream did not accept the WebSocket upgrade", {
        status: 502,
        headers: { "x-upstream-status": String(upstream.status) },
      });
    }

    // Bridge both sockets. WebSocketPair gives us the client half for the
    // response and the server half to pipe data through.
    const pair = createWebSocketPair();
    const client = pair[0];
    const server = pair[1];

    server.accept();
    remote.accept();

    forward(server, remote);
    forward(remote, server);

    return new Response(null, { status: 101, webSocket: client });
  },
};

function createWebSocketPair() {
  const Pair = WebSocketPair;
  return new Pair();
}

/** Pipe messages and close events from `from` to `to`. */
function forward(from, to) {
  from.addEventListener("message", (event) => {
    try {
      to.send(event.data);
    } catch {
      try { from.close(1011, "send failed"); } catch {}
    }
  });

  const close = (event) => {
    try {
      to.close(event.code === 1005 || event.code === 1006 ? 1000 : event.code, event.reason || "");
    } catch {}
  };
  from.addEventListener("close", close);
  from.addEventListener("error", () => {
    try { to.close(1011, "upstream error"); } catch {}
  });
}

/**
 * Resolve the upstream for a request.
 * Returns { protocol, hostname, port, path, search, hostHeader } or null.
 */
function pickTarget(url, env) {
  const routes = parseRoutes(env.ROUTES);
  const path = url.pathname;

  // Longest prefix first so "/ws/eu" wins over "/ws".
  const keys = Object.keys(routes).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (matchesPrefix(path, key)) {
      const value = routes[key];
      if (value && typeof value === "object") {
        return normalizeTarget(value.remote || value.url, {
          path: value.path,
          hostHeader: value.hostHeader || value.host,
          search: url.search,
        });
      }
      return normalizeTarget(value, { search: url.search });
    }
  }

  if (env.REMOTE) return normalizeTarget(env.REMOTE, { search: url.search });
  return null;
}

function matchesPrefix(path, prefix) {
  if (prefix === "/" || prefix === "") return true;
  if (path === prefix) return true;
  return path.startsWith(prefix.endsWith("/") ? prefix : prefix + "/");
}

function parseRoutes(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Accepts "host:port", "host", "wss://host:port", "https://host:port/path".
 * Chooses ws/wss automatically based on the port when no scheme is given.
 */
function normalizeTarget(raw, extra = {}) {
  if (!raw || typeof raw !== "string") return null;
  let value = raw.trim();
  if (!value) return null;

  let scheme = "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const parsed = new URL(value);
    scheme = parsed.protocol.replace(":", "");
    return {
      protocol: scheme === "wss" || scheme === "https" ? "https:" : "http:",
      hostname: parsed.hostname,
      port: parsed.port || String(DEFAULT_PORTS[scheme] || 443),
      path: extra.path || parsed.pathname || "/",
      search: extra.search || parsed.search || "",
      hostHeader: extra.hostHeader || "",
    };
  }

  // Strip a path if someone wrote "host:443/custom-path".
  let pathFromValue = "";
  const slash = value.indexOf("/");
  if (slash !== -1) {
    pathFromValue = value.slice(slash);
    value = value.slice(0, slash);
  }

  let hostname = value;
  let port = "";
  const ipv6 = value.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (ipv6) {
    hostname = ipv6[1];
    port = ipv6[2] || "";
  } else {
    const idx = value.lastIndexOf(":");
    if (idx !== -1 && /^\d+$/.test(value.slice(idx + 1))) {
      hostname = value.slice(0, idx);
      port = value.slice(idx + 1);
    }
  }

  if (!port) port = "443";
  const secure = port === "443" || port === "8443" || port === "2096" || port === "2053";

  return {
    protocol: secure ? "https:" : "http:",
    hostname,
    port,
    path: extra.path || pathFromValue || null,
    search: extra.search || "",
    hostHeader: extra.hostHeader || "",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
