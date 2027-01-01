// Tests for the Bale setup bot inside deploy/cloudflare/setup-worker.js.
// Run with:  node tests_bale_worker.mjs
// Uses a fully mocked fetch + in-memory KV; no network or real credentials.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const workerSource = fs.readFileSync(path.join(root, "deploy", "cloudflare", "setup-worker.js"), "utf8");
const tempModule = path.join(os.tmpdir(), `setup-worker-test-${process.pid}.mjs`);
fs.writeFileSync(tempModule, workerSource, "utf8");
const worker = (await import(pathToFileURL(tempModule).href)).default;

const ORIGIN = "https://setup.example.workers.dev";
const SECRET = "b".repeat(48);
const BALE_TOKEN = "123456:TEST-ONLY-TOKEN";
const ACCOUNT_ID = "a".repeat(32);
const KV_ID = "c".repeat(32);
const PANEL_SOURCE =
  "// " + "x".repeat(12000) + "\nexport default { fetch() {} };\n// createWebSocketPair\n";
const BOOTSTRAP_TEXT = fs.readFileSync(path.join(root, "deploy", "bootstrap.sh"), "utf8");

class MemoryKV {
  constructor() {
    this.map = new Map();
    this.puts = [];
  }
  async get(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  async put(key, value, options) {
    this.map.set(key, value);
    this.puts.push({ key, value, options });
  }
  async delete(key) {
    this.map.delete(key);
  }
}

const baleSent = [];
const baleDeleted = [];
const getUpdatesBodies = [];
let pollQueue = [];
let seedBody = "";
let cfTokenHeader = "";
let calls = [];

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const method = String(init.method || "GET").toUpperCase();
  calls.push({ url, method, init });
  if (url.startsWith("https://tapi.bale.ai/bot" + BALE_TOKEN + "/")) {
    const apiMethod = url.split("/").pop();
    let payload = {};
    try {
      payload = JSON.parse(init.body || "{}");
    } catch {
      payload = {};
    }
    if (apiMethod === "sendMessage") {
      baleSent.push(payload);
      return jsonResponse({ ok: true, result: { message_id: baleSent.length } });
    }
    if (apiMethod === "deleteMessage") {
      baleDeleted.push(payload);
      return jsonResponse({ ok: true, result: true });
    }
    if (apiMethod === "getUpdates") {
      getUpdatesBodies.push(payload);
      return jsonResponse({ ok: true, result: pollQueue });
    }
    if (apiMethod === "getMe") {
      return jsonResponse({ ok: true, result: { username: "test_bot" } });
    }
    return jsonResponse({ ok: true, result: true });
  }
  if (url.startsWith("https://api.cloudflare.com/client/v4/")) {
    const u = new URL(url);
    const p = u.pathname.replace(/^\/client\/v4/, "");
    const h = new Headers(init.headers || {});
    cfTokenHeader = h.get("Authorization") || cfTokenHeader;
    if (method === "GET" && p === "/accounts") {
      return jsonResponse({
        success: true,
        result: [{ id: ACCOUNT_ID, name: "Test Account" }],
      });
    }
    if (method === "GET" && p === `/accounts/${ACCOUNT_ID}/workers/subdomain`) {
      return jsonResponse({ success: true, result: { subdomain: "test-sub" } });
    }
    if (method === "GET" && p === `/accounts/${ACCOUNT_ID}/storage/kv/namespaces`) {
      return jsonResponse({ success: true, result: [], result_info: { total_pages: 1 } });
    }
    if (method === "POST" && p === `/accounts/${ACCOUNT_ID}/storage/kv/namespaces`) {
      return jsonResponse({ success: true, result: { id: KV_ID, title: "my-panel" } });
    }
    if (method === "PUT" && p === `/accounts/${ACCOUNT_ID}/workers/scripts/my-panel`) {
      return jsonResponse({ success: true, result: { id: "my-panel" } });
    }
    if (method === "POST" && p === `/accounts/${ACCOUNT_ID}/workers/scripts/my-panel/subdomain`) {
      return jsonResponse({ success: true, result: { enabled: true } });
    }
    if (
      method === "GET" &&
      p === `/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${KV_ID}/values/state`
    ) {
      return jsonResponse({ success: false, errors: [{ code: 10009, message: "not found" }] }, 404);
    }
    if (
      method === "PUT" &&
      p === `/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${KV_ID}/values/state`
    ) {
      seedBody = String(init.body || "");
      return jsonResponse({ success: true, result: {} });
    }
    return jsonResponse(
      { success: false, errors: [{ code: 9999, message: `unmocked ${method} ${p}` }] },
      404,
    );
  }
  if (url.startsWith("https://raw.githubusercontent.com/") && url.endsWith("/deploy/bootstrap.sh")) {
    return new Response(BOOTSTRAP_TEXT, { status: 200 });
  }
  if (url.startsWith("https://raw.githubusercontent.com/") && url.endsWith("/worker-panel.js")) {
    return new Response(PANEL_SOURCE, { status: 200 });
  }
  if (url.startsWith("https://raw.githubusercontent.com/") && url.endsWith("/deploy/cloudflare/setup-site/")) {
    return new Response("x".repeat(100), { status: 200 });
  }
  if (
    url.includes("codeload.github.com") ||
    url.includes("github.com/Parsatech0/xray-panel/archive/")
  ) {
    return new Response(new Uint8Array([31, 139, 8, 0]), { status: 200 });
  }
  throw new Error(`unmocked fetch URL: ${url}`);
};

function makeEnv() {
  return {
    BALE_STATE: new MemoryKV(),
    BALE_BOT_TOKEN: BALE_TOKEN,
    BALE_WEBHOOK_SECRET: SECRET,
    BALE_SETUP_ORIGIN: ORIGIN,
  };
}

let pending = [];
const ctx = {
  waitUntil(promise) {
    pending.push(Promise.resolve(promise).catch(() => {}));
  },
};
async function settle() {
  const tasks = pending;
  pending = [];
  await Promise.all(tasks);
}

async function sendWebhook(env, update, secret = SECRET) {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/bale/webhook/${secret}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    }),
    env,
    ctx,
  );
  await settle();
  return res;
}

let messageId = 100;
function msg(text, chatId = 777, type = "private") {
  return {
    update_id: messageId,
    message: {
      message_id: messageId++,
      chat: { id: chatId, type },
      text,
    },
  };
}

async function sendText(env, text, chatId = 777, expectedReplies = 1) {
  const before = baleSent.length;
  const res = await sendWebhook(env, msg(text, chatId));
  assert.equal(res.status, 200);
  assert.equal(
    baleSent.length,
    before + expectedReplies,
    `expected ${expectedReplies} bot replies for: ${text}`,
  );
  return baleSent[baleSent.length - 1].text;
}

function lastReply() {
  return baleSent[baleSent.length - 1];
}

// --- health / security -----------------------------------------------------
{
  const env = makeEnv();
  const res = await worker.fetch(new Request(`${ORIGIN}/health`), env, ctx);
  assert.equal(res.status, 200);
  const health = await res.json();
  assert.equal(health.ok, true);
  assert.equal(health.bale, true);

  const bad = await sendWebhook(env, msg("/start"), "wrong-secret");
  assert.equal(bad.status, 403);
  assert.equal(baleSent.length, 0, "bad secret must not trigger bot logic");

  const before = baleSent.length;
  await sendWebhook(env, msg("/start", 555, "group"));
  assert.equal(baleSent.length, before, "group chats must be ignored");
  console.log("[OK] health, webhook secret and private-chat guard");
}

// --- Cloudflare Workers flow ----------------------------------------------
{
  const env = makeEnv();
  let reply = await sendText(env, "/cloudflare");
  assert.match(reply, /راه‌اندازی پنل Cloudflare Workers/);
  assert.ok(env.BALE_STATE.map.has("bale:state:777"));

  const fakeCfToken = "cf-dummy-token-1234567890abcdef";
  const tokenMsgId = messageId;
  reply = await sendText(env, fakeCfToken);
  assert.match(reply, /حساب انتخاب شد/);
  assert.ok(
    baleDeleted.some((item) => item.message_id === tokenMsgId && item.chat_id === "777"),
    "token message should be deleted",
  );
  assert.ok(
    !String(env.BALE_STATE.map.get("bale:state:777")).includes(fakeCfToken),
    "KV state must be encrypted (no plaintext Cloudflare token)",
  );
  assert.equal(cfTokenHeader, "Bearer " + fakeCfToken);

  reply = await sendText(env, "my-panel");
  assert.match(reply, /زیردامنه Workers موجود/);
  assert.match(reply, /test-sub\.workers\.dev/);

  const passMsgId = messageId;
  reply = await sendText(env, "S3cretPass!");
  assert.match(reply, /کانفیگ اولیه VLESS/);
  assert.ok(
    baleDeleted.some((item) => item.message_id === passMsgId),
    "password message should be deleted",
  );
  assert.ok(
    !String(env.BALE_STATE.map.get("bale:state:777")).includes("S3cretPass!"),
    "KV state must be encrypted (no plaintext panel password)",
  );

  reply = await sendText(env, "بله", 777, 2);
  assert.match(reply, /پنل Cloudflare Workers ساخته شد/);
  assert.match(reply, /https:\/\/my-panel\.test-sub\.workers\.dev\/login/);
  assert.ok(!env.BALE_STATE.map.has("bale:state:777"), "state cleared after deploy");
  const seeded = JSON.parse(seedBody);
  assert.equal(seeded.inbounds[0].protocol, "vless");
  assert.equal(seeded.inbounds[0].path, "/ws");
  assert.equal(seeded.inbounds[0].clients[0].email, "parsa");
  assert.match(seeded.inbounds[0].clients[0].uuid, /^[0-9a-f-]{36}$/);
  console.log("[OK] Cloudflare Workers flow (encrypted state, deletion, seeded KV)");
}

// --- VPS flow + one-time config + bootstrap archive -----------------------
const vpsPassword = "VpsPass123!";
let vpsToken = "";
{
  const env = makeEnv();
  let reply = await sendText(env, "/vps");
  assert.match(reply, /راه‌اندازی پنل پایتونی روی VPS/);
  reply = await sendText(env, "panel.example.com");
  assert.match(reply, /رمز عبور مدیر پنل/);
  const passMsgId = messageId;
  reply = await sendText(env, vpsPassword);
  assert.match(reply, /دستور نصب پنل پایتونی روی VPS آماده است/);
  assert.ok(baleDeleted.some((item) => item.message_id === passMsgId));
  const match = reply.match(/\/bale\/bootstrap\.sh[^\n]*--token ([a-f0-9]{48})/);
  assert.ok(match, "install command should contain a one-time token");
  vpsToken = match[1];
  const cfgKey = "bale:vps:" + vpsToken;
  assert.ok(env.BALE_STATE.map.has(cfgKey));
  assert.ok(
    !String(env.BALE_STATE.map.get(cfgKey)).includes(vpsPassword),
    "VPS config must be encrypted",
  );
  assert.ok(!env.BALE_STATE.map.has("bale:state:777"), "chat state cleared after VPS flow");

  const cfgRes = await worker.fetch(
    new Request(`${ORIGIN}/bale/vps-config/${vpsToken}`),
    env,
    ctx,
  );
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.headers.get("Cache-Control"), "no-store");
  const cfg = await cfgRes.json();
  assert.equal(cfg.ok, true);
  assert.equal(cfg.config.domain, "panel.example.com");
  assert.equal(cfg.config.adminPassword, vpsPassword);
  assert.equal(cfg.config.xrayListenPort, 10000);

  const replayRes = await worker.fetch(
    new Request(`${ORIGIN}/bale/vps-config/${vpsToken}`),
    env,
    ctx,
  );
  assert.equal(replayRes.status, 404, "VPS config token must be one-time");
  assert.ok(!env.BALE_STATE.map.has(cfgKey), "VPS config consumed from KV");

  const missingRes = await worker.fetch(
    new Request(`${ORIGIN}/bale/vps-config/${"f".repeat(48)}`),
    env,
    ctx,
  );
  assert.equal(missingRes.status, 404);

  const bootRes = await worker.fetch(new Request(`${ORIGIN}/bale/bootstrap.sh`), env, ctx);
  assert.equal(bootRes.status, 200);
  const bootText = await bootRes.text();
  assert.ok(bootText.includes("/bale/vps-config/"));
  assert.ok(bootText.includes("--setup-url"));

  const archiveRes = await worker.fetch(new Request(`${ORIGIN}/bale/repo.tar.gz`), env, ctx);
  assert.equal(archiveRes.status, 200);
  assert.equal(archiveRes.headers.get("Content-Type"), "application/gzip");
  console.log("[OK] VPS flow, one-time config endpoint, bootstrap script and archive proxy");
}

// --- polling mode (cron scheduled handler) --------------------------------
{
  const env = makeEnv();
  getUpdatesBodies.length = 0;
  pollQueue = [{ update_id: 41, message: { message_id: 1, chat: { id: 888, type: "private" }, text: "/start" } }];
  const beforeSent = baleSent.length;
  await worker.scheduled({}, env);
  pollQueue = [];
  assert.equal(baleSent.length, beforeSent + 1);
  assert.match(lastReply().text, /ربات راه‌اندازی Xray Panel/);
  assert.equal(getUpdatesBodies[0].offset, undefined);
  assert.equal(getUpdatesBodies[0].limit, 20);
  assert.equal(await env.BALE_STATE.get("bale:offset"), "42");

  await worker.scheduled({}, env);
  assert.equal(getUpdatesBodies[1].offset, 42);
  assert.equal(baleSent.length, beforeSent + 1, "no new updates, no new messages");
  console.log("[OK] scheduled polling uses persistent offset");
}

fs.rmSync(tempModule, { force: true });
console.log("ALL BALE WORKER TESTS PASSED");
