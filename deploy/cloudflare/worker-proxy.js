// Edge proxy for a Workers-hosted public hostname in front of a tunnel.
//
// Why this exists:
//   Sometimes the panel + edge-VLESS runtime has to run on a machine behind a
//   tunnel (home PC, office lab, NAT) while clients still need a stable
//   Cloudflare anycast hostname for TLS SNI / WebSocket Host. This tiny Worker
//   stays on workers.dev, forwards every request (including WebSocket
//   upgrades) to the tunnel, and tells the origin the real public hostname
//   through the `x-public-host` header so generated share links keep the
//   workers.dev domain.
//
// Setup:
//   1. Expose local port 8790 through an HTTPS/WebSocket-capable tunnel
//      (e.g. `wrangler dev --remote`, a cloudflared named tunnel, or your own
//      reverse tunnel) and put the tunnel origins in UPSTREAMS below.
//   2. Deploy this file as a normal Worker module (wrangler or REST API):
//        name:   xray-panel
//        main:   deploy/cloudflare/worker-proxy.js
//        compat: 2026-01-01
//   3. The machine running the panel and the tunnel must stay online.
//
// Note: plain HTTP tunnels that intercept WebSocket handshakes (screening
// pages, bot challenges) will break Xray connections — verify that
// `GET /health` and a `101 Switching Protocols` upgrade both pass through.

const UPSTREAMS = [
  "https://your-primary-tunnel.example.com",
  "https://your-fallback-tunnel.example.com",
];
const UPSTREAM_UA = "XrayPanelProxy/1.0";

function upstreamHeaders(request, host, isWebSocket) {
  const headers = new Headers();
  for (const [name, value] of request.headers) {
    const key = name.toLowerCase();
    if (
      key === "host" ||
      key === "connection" ||
      key === "upgrade" ||
      key === "keep-alive" ||
      key === "transfer-encoding" ||
      key === "content-length" ||
      key === "user-agent" ||
      key === "cf-connecting-ip" ||
      key === "cf-connecting-ipv6" ||
      key === "cf-ray" ||
      key === "cf-visitor" ||
      key === "cf-ipcountry" ||
      key === "cf-worker" ||
      key === "x-forwarded-for" ||
      key === "x-forwarded-proto" ||
      key === "x-real-ip" ||
      key === "cdn-loop"
    ) {
      continue;
    }
    headers.set(name, value);
  }
  headers.set("x-public-host", host);
  headers.set("bypass-tunnel-reminder", "true");
  headers.set("user-agent", UPSTREAM_UA);
  if (isWebSocket) {
    headers.set("Upgrade", "websocket");
    headers.set("Connection", "Upgrade");
  }
  return headers;
}

function createWebSocketPair() {
  const Pair = WebSocketPair;
  return new Pair();
}

function pipe(from, to) {
  from.addEventListener("message", (event) => {
    try {
      to.send(event.data);
    } catch {}
  });
  const closeBoth = (code, reason) => {
    try {
      to.close(code || 1000, reason || "");
    } catch {}
  };
  from.addEventListener("close", (event) => closeBoth(event.code, event.reason));
  from.addEventListener("error", () => closeBoth(1011, "relay error"));
}

async function fetchUpstream(pathAndQuery, init) {
  let lastError = null;
  for (const base of UPSTREAMS) {
    try {
      const response = await fetch(base + pathAndQuery, init);
      if (response.status < 500) return response;
      lastError = new Error("upstream status " + response.status);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("no upstream available");
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const host = url.hostname;
    const pathAndQuery = url.pathname + url.search;
    const isWebSocket = (request.headers.get("Upgrade") || "").toLowerCase() === "websocket";

    if (isWebSocket) {
      let upstream = null;
      let lastError = null;
      for (const base of UPSTREAMS) {
        try {
          const response = await fetch(base + pathAndQuery, {
            method: "GET",
            headers: upstreamHeaders(request, host, true),
            redirect: "manual",
          });
          if (response.webSocket) {
            upstream = response;
            break;
          }
          lastError = new Error("upstream refused websocket (" + response.status + ")");
        } catch (error) {
          lastError = error;
        }
      }
      if (!upstream) {
        return new Response(
          "upstream websocket unavailable: " + (lastError && lastError.message),
          { status: 502 },
        );
      }
      const remote = upstream.webSocket;
      const pair = createWebSocketPair();
      const client = pair[0];
      const server = pair[1];
      server.accept();
      remote.accept();
      pipe(server, remote);
      pipe(remote, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    const init = {
      method: request.method,
      headers: upstreamHeaders(request, host, false),
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = await request.arrayBuffer();
    }
    try {
      return await fetchUpstream(pathAndQuery, init);
    } catch (error) {
      return new Response("upstream fetch failed: " + (error && error.message), {
        status: 502,
      });
    }
  },
};
