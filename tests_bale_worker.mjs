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
const SOROUSH_SECRET = "s".repeat(48);
const SOROUSH_TOKEN = "654321:TEST-ONLY-SOROUSH-TOKEN";
const RUBIKA_SECRET = "r".repeat(48);
const RUBIKA_TOKEN = "TEST-ONLY-RUBIKA-TOKEN";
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
const soroushSent = [];
const soroushDeleted = [];
const soroushGetUpdatesBodies = [];
let soroushPollQueue = [];
const rubikaSent = [];
const rubikaDeleted = [];
const rubikaGetUpdatesBodies = [];
let rubikaPoll = { updates: [], next_offset_id: "" };
const rubikaChats = new Map();
const rubikaCalls = [];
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
  if (url.startsWith("https://api.splus.ir/bot" + SOROUSH_TOKEN + "/")) {
    const apiMethod = url.split("/").pop();
    let payload = {};
    try {
      payload = JSON.parse(init.body || "{}");
    } catch {
      payload = {};
    }
    if (apiMethod === "sendMessage") {
      soroushSent.push(payload);
      return jsonResponse({ ok: true, result: { message_id: soroushSent.length } });
    }
    if (apiMethod === "deleteMessage") {
      soroushDeleted.push(payload);
      return jsonResponse({ ok: true, result: true });
    }
    if (apiMethod === "getUpdates") {
      soroushGetUpdatesBodies.push(payload);
      return jsonResponse({ ok: true, result: soroushPollQueue });
    }
    if (apiMethod === "getMe") {
      return jsonResponse({ ok: true, result: { username: "soroush_test_bot" } });
    }
    return jsonResponse({ ok: true, result: true });
  }
  if (url.startsWith("https://botapi.rubika.ir/v3/" + RUBIKA_TOKEN + "/")) {
    const apiMethod = url.split("/").pop();
    let payload = {};
    try {
      payload = JSON.parse(init.body || "{}");
    } catch {
      payload = {};
    }
    rubikaCalls.push({ method: apiMethod, payload });
    if (apiMethod === "sendMessage") {
      rubikaSent.push(payload);
      return jsonResponse({
        status: "OK",
        data: { message_id: String(1000 + rubikaSent.length) },
      });
    }
    if (apiMethod === "deleteMessage") {
      rubikaDeleted.push(payload);
      return jsonResponse({ status: "OK", data: {} });
    }
    if (apiMethod === "getChat") {
      const chatId = String(payload.chat_id || "");
      const chatType = rubikaChats.get(chatId);
      if (!chatType) return jsonResponse({ status: "INVALID_INPUT", dev_message: "chat not found" });
      return jsonResponse({
        status: "OK",
        data: { chat: { chat_id: chatId, chat_type: chatType } },
      });
    }
    if (apiMethod === "getUpdates") {
      rubikaGetUpdatesBodies.push(payload);
      return jsonResponse({ status: "OK", data: rubikaPoll });
    }
    if (apiMethod === "getMe") {
      return jsonResponse({
        status: "OK",
        data: { bot: { bot_id: "bot-1", username: "rubika_test_bot" } },
      });
    }
    return jsonResponse({ status: "OK", data: true });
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

async function sendWebhook(env, update, secret = SECRET, platform = "bale") {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/${platform}/webhook/${secret}`, {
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
  const cfgKey = "vps:" + vpsToken;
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

// --- Soroush+ (Telegram-compatible API) -----------------------------------
async function sendSoroushText(env, text, chatId = 777, expectedReplies = 1) {
  const before = soroushSent.length;
  const update = msg(text, chatId);
  const res = await sendWebhook(env, update, SOROUSH_SECRET, "soroush");
  assert.equal(res.status, 200);
  assert.equal(
    soroushSent.length,
    before + expectedReplies,
    `expected ${expectedReplies} Soroush bot replies for: ${text}`,
  );
  return soroushSent[soroushSent.length - 1].text;
}

{
  const env = {
    BOT_STATE: new MemoryKV(),
    SPLUS_BOT_TOKEN: SOROUSH_TOKEN,
    SPLUS_WEBHOOK_SECRET: SOROUSH_SECRET,
    SPLUS_SETUP_ORIGIN: ORIGIN,
  };
  const health = await (await worker.fetch(new Request(`${ORIGIN}/health`), env, ctx)).json();
  assert.equal(health.bale, false);
  assert.equal(health.soroush, true);
  assert.equal(health.rubika, false);

  const bad = await sendWebhook(
    env,
    msg("/start"),
    "wrong-sorus-secret",
    "soroush",
  );
  assert.equal(bad.status, 403);
  assert.equal(soroushSent.length, 0);

  let reply = await sendSoroushText(env, "/start");
  assert.match(reply, /ربات راه‌اندازی Xray Panel/);

  const before = soroushSent.length;
  await sendWebhook(env, msg("/start", 555, "group"), SOROUSH_SECRET, "soroush");
  assert.equal(soroushSent.length, before, "Soroush group chats must be ignored");

  reply = await sendSoroushText(env, "/vps");
  assert.match(reply, /راه‌اندازی پنل پایتونی روی VPS/);
  reply = await sendSoroushText(env, "panel.example.com");
  assert.match(reply, /رمز عبور مدیر پنل/);
  const passMsgId = messageId;
  reply = await sendSoroushText(env, "SoroushPass123!");
  assert.match(reply, /دستور نصب پنل پایتونی روی VPS آماده است/);
  assert.ok(
    soroushDeleted.some((item) => item.message_id === passMsgId && item.chat_id === "777"),
    "Soroush password message should be deleted",
  );
  const tokenMatch = reply.match(/\/bale\/bootstrap\.sh[^\n]*--token ([a-f0-9]{48})/);
  assert.ok(tokenMatch, "Soroush VPS command should carry a one-time token");
  const soroushVpsToken = tokenMatch[1];
  assert.ok(env.BOT_STATE.map.has("vps:" + soroushVpsToken));
  assert.ok(
    !String(env.BOT_STATE.map.get("vps:" + soroushVpsToken)).includes("SoroushPass123!"),
    "Soroush VPS config must be encrypted",
  );
  assert.ok(!env.BOT_STATE.map.has("soroush:state:777"));
  const cfgRes = await worker.fetch(
    new Request(`${ORIGIN}/soroush/vps-config/${soroushVpsToken}`),
    env,
    ctx,
  );
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.config.domain, "panel.example.com");
  assert.equal(cfg.config.adminPassword, "SoroushPass123!");
  console.log("[OK] Soroush+ flow, Soroush webhook secret, private guard and VPS config");
}

// --- Soroush+ polling ------------------------------------------------------
{
  const env = {
    BOT_STATE: new MemoryKV(),
    SPLUS_BOT_TOKEN: SOROUSH_TOKEN,
    SPLUS_WEBHOOK_SECRET: SOROUSH_SECRET,
    SPLUS_SETUP_ORIGIN: ORIGIN,
    SPLUS_TRANSPORT: "polling",
  };
  soroushGetUpdatesBodies.length = 0;
  soroushPollQueue = [
    {
      update_id: 91,
      message: { message_id: 5, chat: { id: 333, type: "private" }, text: "/start" },
    },
  ];
  const beforeSent = soroushSent.length;
  await worker.scheduled({}, env);
  soroushPollQueue = [];
  assert.equal(soroushSent.length, beforeSent + 1);
  assert.equal(soroushGetUpdatesBodies[0].offset, undefined);
  assert.equal(await env.BOT_STATE.get("soroush:offset"), "92");
  await worker.scheduled({}, env);
  assert.equal(soroushGetUpdatesBodies[1].offset, 92);
  console.log("[OK] Soroush+ scheduled polling uses persistent offset");
}

// --- Rubika ----------------------------------------------------------------
function rubikaUpdate(text, chatId = "rchat777", messageId = "rm1") {
  return {
    update: {
      type: "NewMessage",
      chat_id: chatId,
      new_message: {
        message_id: messageId,
        text,
        sender_type: "User",
        sender_id: "ruser1",
      },
    },
  };
}

async function sendRubikaText(env, text, chatId = "rchat777", expectedReplies = 1, messageId = "rm1") {
  const before = rubikaSent.length;
  const res = await sendWebhook(
    env,
    rubikaUpdate(text, chatId, messageId),
    RUBIKA_SECRET,
    "rubika",
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "OK");
  assert.equal(
    rubikaSent.length,
    before + expectedReplies,
    `expected ${expectedReplies} Rubika bot replies for: ${text}`,
  );
  return rubikaSent[rubikaSent.length - 1].text;
}

{
  const env = {
    BOT_STATE: new MemoryKV(),
    RUBIKA_BOT_TOKEN: RUBIKA_TOKEN,
    RUBIKA_WEBHOOK_SECRET: RUBIKA_SECRET,
    RUBIKA_SETUP_ORIGIN: ORIGIN,
  };
  rubikaChats.clear();
  rubikaChats.set("rchat777", "User");
  rubikaChats.set("rgroup1", "Group");
  rubikaCalls.length = 0;
  rubikaSent.length = 0;
  rubikaDeleted.length = 0;

  const health = await (await worker.fetch(new Request(`${ORIGIN}/health`), env, ctx)).json();
  assert.equal(health.bale, false);
  assert.equal(health.soroush, false);
  assert.equal(health.rubika, true);

  const bad = await sendWebhook(env, rubikaUpdate("/start"), "wrong-rubika", "rubika");
  assert.equal(bad.status, 403);
  assert.equal(rubikaSent.length, 0);

  let reply = await sendRubikaText(env, "/start");
  assert.match(reply, /ربات راه‌اندازی Xray Panel/);
  assert.ok(
    rubikaCalls.some((call) => call.method === "getChat" && call.payload.chat_id === "rchat777"),
    "Rubika should verify the chat is private",
  );

  const before = rubikaSent.length;
  await sendRubikaText(env, "/start", "rgroup1", 0);
  assert.equal(rubikaSent.length, before, "Rubika group chats must be ignored");

  // Browser-started bots get a StartedBot update without a text message.
  const startRes = await sendWebhook(
    env,
    { update: { type: "StartedBot", chat_id: "rchat777", started_bot: { chat_id: "rchat777" } } },
    RUBIKA_SECRET,
    "rubika",
  );
  assert.equal(startRes.status, 200);
  assert.equal(rubikaSent.length, before + 1);
  assert.match(rubikaSent[rubikaSent.length - 1].text, /ربات راه‌اندازی Xray Panel/);

  reply = await sendRubikaText(env, "/vps");
  assert.match(reply, /راه‌اندازی پنل پایتونی روی VPS/);
  reply = await sendRubikaText(env, "panel.example.com");
  assert.match(reply, /رمز عبور مدیر پنل/);
  const passMsgId = "rm-pass";
  reply = await sendRubikaText(env, "RubikaPass123!", "rchat777", 1, passMsgId);
  assert.match(reply, /دستور نصب پنل پایتونی روی VPS آماده است/);
  assert.ok(
    rubikaDeleted.some((item) => item.message_id === passMsgId && item.chat_id === "rchat777"),
    "Rubika password message should be deleted",
  );
  const tokenMatch = reply.match(/\/bale\/bootstrap\.sh[^\n]*--token ([a-f0-9]{48})/);
  assert.ok(tokenMatch, "Rubika VPS command should carry a one-time token");
  const rubikaVpsToken = tokenMatch[1];
  assert.ok(env.BOT_STATE.map.has("vps:" + rubikaVpsToken));
  assert.ok(
    !String(env.BOT_STATE.map.get("vps:" + rubikaVpsToken)).includes("RubikaPass123!"),
    "Rubika VPS config must be encrypted",
  );
  assert.ok(!env.BOT_STATE.map.has("rubika:state:rchat777"));
  const cfgRes = await worker.fetch(
    new Request(`${ORIGIN}/bale/vps-config/${rubikaVpsToken}`),
    env,
    ctx,
  );
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.config.domain, "panel.example.com");
  assert.equal(cfg.config.adminPassword, "RubikaPass123!");
  console.log("[OK] Rubika flow, private-chat getChat guard, StartedBot and encrypted VPS config");
}

// --- Rubika polling --------------------------------------------------------
{
  const env = {
    BOT_STATE: new MemoryKV(),
    RUBIKA_BOT_TOKEN: RUBIKA_TOKEN,
    RUBIKA_WEBHOOK_SECRET: RUBIKA_SECRET,
    RUBIKA_SETUP_ORIGIN: ORIGIN,
    RUBIKA_TRANSPORT: "polling",
  };
  rubikaChats.set("rchat777", "User");
  rubikaSent.length = 0;
  rubikaGetUpdatesBodies.length = 0;
  rubikaPoll = {
    updates: [
      {
        type: "NewMessage",
        chat_id: "rchat777",
        new_message: { message_id: "rm2", text: "/help", sender_type: "User" },
      },
    ],
    next_offset_id: "offset-2",
  };
  await worker.scheduled({}, env);
  rubikaPoll = { updates: [], next_offset_id: "offset-3" };
  assert.equal(rubikaSent.length, 1);
  assert.match(rubikaSent[0].text, /ربات راه‌اندازی Xray Panel/);
  assert.equal(rubikaGetUpdatesBodies[0].offset_id, undefined);
  assert.equal(await env.BOT_STATE.get("rubika:offset"), "offset-2");
  await worker.scheduled({}, env);
  assert.equal(rubikaGetUpdatesBodies[1].offset_id, "offset-2");
  assert.equal(await env.BOT_STATE.get("rubika:offset"), "offset-3");

  // A webhook-configured platform must not be polled by the shared cron.
  const webhookEnv = { ...env, RUBIKA_TRANSPORT: "webhook" };
  const callsBefore = rubikaGetUpdatesBodies.length;
  await worker.scheduled({}, webhookEnv);
  assert.equal(rubikaGetUpdatesBodies.length, callsBefore);
  console.log("[OK] Rubika scheduled polling uses next_offset_id and webhook transport is skipped");
}

fs.rmSync(tempModule, { force: true });
console.log("ALL SETUP BOT TESTS PASSED");
