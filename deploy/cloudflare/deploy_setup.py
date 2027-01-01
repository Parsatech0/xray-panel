#!/usr/bin/env python3
"""Deploy the hosted setup Worker (`xray-panel-setup`) and its setup bots.

Supported Iranian messengers:
    Bale     (BALE_BOT_TOKEN,    API tapi.bale.ai)
    Soroush+ (SPLUS_BOT_TOKEN,   API api.splus.ir)
    Rubika   (RUBIKA_BOT_TOKEN,  API botapi.rubika.ir)

Examples:
    # Deploy only the setup website/API (no bot token configured yet):
    python deploy/cloudflare/deploy_setup.py

    # Configure a Soroush+ bot and deploy the setup Worker with its bindings:
    SPLUS_BOT_TOKEN='123456789:...' python deploy/cloudflare/deploy_setup.py
    python deploy/cloudflare/deploy_setup.py --soroush-token '123456789:...'

    # If Iranian messenger servers cannot reach workers.dev, use Cloudflare
    # cron polling (per-platform flags override --transport):
    python deploy/cloudflare/deploy_setup.py --transport polling
    python deploy/cloudflare/deploy_setup.py --soroush-transport polling --rubika-transport webhook

    # Legacy Bale flags keep working:
    BALE_BOT_TOKEN='123456789:...' python deploy/cloudflare/deploy_setup.py --bale-token '...' --transport webhook

The Cloudflare API token, account id and bot credentials are read from
`.env.cloudflare` (gitignored) and updated there. Tokens, webhook secrets and
the webhook URL are never printed.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import secrets
import sys
import time
from typing import Any

import httpx

API = "https://api.cloudflare.com/client/v4"
ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKER_JS = ROOT / "deploy" / "cloudflare" / "setup-worker.js"
ENV_FILE = ROOT / ".env.cloudflare"
COMPATIBILITY_DATE = "2026-01-01"
DEFAULT_NAME = "xray-panel-setup"
BOT_KV_TITLE = "xray-panel-bot-state"
LEGACY_BALE_KV_TITLE = "xray-panel-bale-state"
CRON_EVERY_MINUTE = [{"cron": "* * * * *"}]

PLATFORMS: dict[str, dict[str, str]] = {
    "bale": {
        "label": "Bale",
        "route": "bale",
        "kind": "telegram",
        "api_base": "https://tapi.bale.ai/bot",
        "cli": "bale",
        "token_env": "BALE_BOT_TOKEN",
        "secret_env": "BALE_WEBHOOK_SECRET",
        "origin_env": "BALE_SETUP_ORIGIN",
        "allowed_env": "BALE_ALLOWED_CHATS",
        "transport_env": "BALE_TRANSPORT",
    },
    "soroush": {
        "label": "Soroush+",
        "route": "soroush",
        "kind": "telegram",
        "api_base": "https://api.splus.ir/bot",
        "cli": "soroush",
        "token_env": "SPLUS_BOT_TOKEN",
        "secret_env": "SPLUS_WEBHOOK_SECRET",
        "origin_env": "SPLUS_SETUP_ORIGIN",
        "allowed_env": "SPLUS_ALLOWED_CHATS",
        "transport_env": "SPLUS_TRANSPORT",
    },
    "rubika": {
        "label": "Rubika",
        "route": "rubika",
        "kind": "rubika",
        "api_base": "https://botapi.rubika.ir/v3/",
        "cli": "rubika",
        "token_env": "RUBIKA_BOT_TOKEN",
        "secret_env": "RUBIKA_WEBHOOK_SECRET",
        "origin_env": "RUBIKA_SETUP_ORIGIN",
        "allowed_env": "RUBIKA_ALLOWED_CHATS",
        "transport_env": "RUBIKA_TRANSPORT",
    },
}

BOT_COMMANDS = [
    {"command": "cloudflare", "description": "راه‌اندازی پنل Cloudflare Workers"},
    {"command": "vps", "description": "راه‌اندازی پنل پایتونی روی VPS"},
    {"command": "status", "description": "وضعیت عملیات جاری"},
    {"command": "retry", "description": "تلاش دوباره پس از خطا"},
    {"command": "cancel", "description": "لغو عملیات"},
    {"command": "help", "description": "راهنما"},
]

ENV_ORDER = (
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "PANEL_PASSWORD",
    "PANEL_SECRET",
    "BOT_STATE_KEY",
    "BOT_STATE_KV_ID",
    "BALE_BOT_TOKEN",
    "BALE_WEBHOOK_SECRET",
    "BALE_TRANSPORT",
    "BALE_ALLOWED_CHATS",
    "SPLUS_BOT_TOKEN",
    "SPLUS_WEBHOOK_SECRET",
    "SPLUS_TRANSPORT",
    "SPLUS_ALLOWED_CHATS",
    "RUBIKA_BOT_TOKEN",
    "RUBIKA_WEBHOOK_SECRET",
    "RUBIKA_TRANSPORT",
    "RUBIKA_ALLOWED_CHATS",
)


def read_env() -> dict[str, str]:
    values: dict[str, str] = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def write_env(values: dict[str, str]) -> None:
    lines = ["# Cloudflare credentials for the panel (gitignored - never commit)."]
    written: set[str] = set()
    for key in ENV_ORDER:
        value = values.get(key, "")
        if value:
            lines.append(f"{key}={value}")
            written.add(key)
    for key in sorted(values):
        if key in written or key in ENV_ORDER:
            continue
        value = values.get(key, "")
        if value:
            lines.append(f"{key}={value}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


class Cloudflare:
    def __init__(self, token: str) -> None:
        self.client = httpx.Client(
            base_url=API,
            headers={"Authorization": f"Bearer {token}"},
            timeout=60.0,
        )

    def close(self) -> None:
        self.client.close()

    def call(self, method: str, path: str, **kwargs: Any) -> dict:
        try:
            response = self.client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise SystemExit(
                f"Cloudflare API network error on {method} {path} ({type(exc).__name__})"
            ) from None
        try:
            payload = response.json()
        except ValueError:
            raise SystemExit(
                f"HTTP {response.status_code} from Cloudflare on {method} {path}: "
                + response.text[:300]
            )
        if not payload.get("success", False):
            errors = payload.get("errors") or [{"message": response.text[:300]}]
            raise SystemExit(
                f"Cloudflare API error on {method} {path} (HTTP {response.status_code}): "
                + json.dumps(errors, ensure_ascii=False)
            )
        return payload

    def account_id(self) -> str:
        accounts = self.call("GET", "/accounts").get("result") or []
        if not accounts:
            raise SystemExit("Token cannot list accounts; pass --account.")
        return accounts[0]["id"]

    def subdomain(self, account: str) -> str:
        result = self.call("GET", f"/accounts/{account}/workers/subdomain").get("result") or {}
        return str(result.get("subdomain") or "")

    def kv_namespace_id(
        self,
        account: str,
        title: str,
        aliases: tuple[str, ...] = (),
    ) -> tuple[str, str]:
        wanted = {title, *aliases}
        page = 1
        while page <= 20:
            result = self.call(
                "GET",
                f"/accounts/{account}/storage/kv/namespaces",
                params={"per_page": 100, "page": page},
            )
            items = result.get("result") or []
            for namespace in items:
                if namespace.get("title") in wanted:
                    return str(namespace["id"]), str(namespace.get("title") or title)
            info = result.get("result_info") or {}
            total_pages = int(info.get("total_pages") or 1)
            if page >= total_pages:
                break
            page += 1
        created = self.call(
            "POST",
            f"/accounts/{account}/storage/kv/namespaces",
            json={"title": title},
        )
        return str(created["result"]["id"]), title


def _safe_detail(value: Any, token: str) -> str:
    text = str(value or "")[:200]
    if token:
        text = text.replace(token, "[redacted]")
    return text


def bot_call(platform: str, token: str, method: str, payload: dict | None = None) -> Any:
    """Call a messenger Bot API method without ever logging the token."""
    cfg = PLATFORMS[platform]
    label = cfg["label"]
    url = f"{cfg['api_base']}{token}/{method}"
    try:
        response = httpx.post(url, json=payload or {}, timeout=30.0)
    except httpx.HTTPError as exc:
        # Never include exception text/URL here: the URL contains the token.
        raise SystemExit(
            f"{label} API network error on {method} ({type(exc).__name__})"
        ) from None
    try:
        data = response.json()
    except ValueError:
        raise SystemExit(f"{label} API HTTP {response.status_code} on {method}") from None
    if not isinstance(data, dict):
        raise SystemExit(f"{label} API returned an invalid response on {method}")

    if cfg["kind"] == "telegram":
        ok = data.get("ok") is True or data.get("OK") is True
        if not response.is_success or not ok:
            description = _safe_detail(data.get("description"), token)
            raise SystemExit(
                f"{label} API error on {method} (HTTP {response.status_code}): "
                f"{description or 'failed'}"
            )
        return data.get("result")

    status = data.get("status")
    if not response.is_success or status != "OK":
        detail = _safe_detail(data.get("dev_message") or status, token)
        raise SystemExit(
            f"{label} API error on {method} (HTTP {response.status_code}): "
            f"{detail or 'failed'}"
        )
    return data.get("data")


def validate_bot_token(platform: str, token: str) -> str:
    cfg = PLATFORMS[platform]
    token = token.strip()
    if len(token) < 10 or any(ch.isspace() for ch in token):
        raise SystemExit(
            f"{cfg['token_env']} does not look like a bot token (length/whitespace)"
        )
    if cfg["kind"] == "telegram" and ":" not in token:
        raise SystemExit(
            f"{cfg['token_env']} does not look like a bot token (expected 123456789:...)"
        )
    result = bot_call(platform, token, "getMe")
    if isinstance(result, dict):
        bot = result.get("bot")
        if isinstance(bot, dict):
            result = bot
        return str(result.get("username") or "")
    return ""


def set_webhook(platform: str, token: str, url: str) -> None:
    cfg = PLATFORMS[platform]
    if cfg["kind"] == "telegram":
        bot_call(platform, token, "setWebhook", {"url": url})
    else:
        bot_call(
            platform,
            token,
            "updateBotEndpoints",
            {"url": url, "type": "ReceiveUpdate"},
        )


def clear_webhook(platform: str, token: str) -> None:
    cfg = PLATFORMS[platform]
    if cfg["kind"] == "telegram":
        bot_call(platform, token, "deleteWebhook", {})
        return
    # Rubika has no documented deleteWebhook method. An empty URL is the
    # conventional way to clear an endpoint; ignore failures (for example if
    # no endpoint was registered in the first place).
    try:
        bot_call(
            platform,
            token,
            "updateBotEndpoints",
            {"url": "", "type": "ReceiveUpdate"},
        )
    except SystemExit:
        pass


def set_bot_commands(platform: str, token: str) -> None:
    cfg = PLATFORMS[platform]
    if cfg["kind"] == "telegram":
        bot_call(platform, token, "setMyCommands", {"commands": BOT_COMMANDS})
    else:
        bot_call(platform, token, "setCommands", {"bot_commands": BOT_COMMANDS})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Deploy the setup Worker + Iranian messenger setup bots."
    )
    parser.add_argument("--name", default=DEFAULT_NAME, help="Setup Worker name.")
    parser.add_argument("--account", default="", help="Cloudflare account id.")
    parser.add_argument("--token", default="", help="Cloudflare API token.")
    parser.add_argument("--bale-token", default="", help="Bale bot token from BotFather.")
    parser.add_argument(
        "--bale-allowed-chats",
        default="",
        help="Comma-separated Bale chat ids allowed to use the bot (optional).",
    )
    parser.add_argument(
        "--bale-transport",
        choices=("webhook", "polling"),
        default="",
        help="Bale update transport: webhook (default) or Cloudflare cron polling.",
    )
    parser.add_argument(
        "--soroush-token",
        "--splus-token",
        dest="soroush_token",
        default="",
        help="Soroush+ bot token from splus.ir/botfather.",
    )
    parser.add_argument(
        "--soroush-allowed-chats",
        "--splus-allowed-chats",
        dest="soroush_allowed_chats",
        default="",
        help="Comma-separated Soroush+ chat ids allowed to use the bot (optional).",
    )
    parser.add_argument(
        "--soroush-transport",
        "--splus-transport",
        dest="soroush_transport",
        choices=("webhook", "polling"),
        default="",
        help="Soroush+ update transport: webhook (default) or Cloudflare cron polling.",
    )
    parser.add_argument(
        "--rubika-token",
        default="",
        help="Rubika bot token from rubika.ir/botfather.",
    )
    parser.add_argument(
        "--rubika-allowed-chats",
        default="",
        help="Comma-separated Rubika chat ids allowed to use the bot (optional).",
    )
    parser.add_argument(
        "--rubika-transport",
        choices=("webhook", "polling"),
        default="",
        help="Rubika update transport: webhook (default) or Cloudflare cron polling.",
    )
    parser.add_argument(
        "--transport",
        choices=("webhook", "polling"),
        default="",
        help="Default transport for configured bots without a platform-specific flag.",
    )
    parser.add_argument(
        "--clear",
        action="append",
        choices=tuple(PLATFORMS),
        default=[],
        metavar="PLATFORM",
        help="Remove stored config for a platform before deploying "
        "(bale, soroush, rubika; may be repeated).",
    )
    args = parser.parse_args(argv)

    if not WORKER_JS.exists():
        raise SystemExit(f"{WORKER_JS} not found")

    env = read_env()
    clear_set = set(args.clear)
    cf_token = (
        args.token
        or os.environ.get("CLOUDFLARE_API_TOKEN")
        or env.get("CLOUDFLARE_API_TOKEN", "")
    ).strip()
    if not cf_token:
        raise SystemExit(
            "No Cloudflare API token: set CLOUDFLARE_API_TOKEN or create .env.cloudflare."
        )

    # Resolve per-platform config. CLI args and process env override the
    # gitignored .env.cloudflare file; --clear removes stored values first.
    bots: dict[str, dict[str, Any]] = {}
    for platform, cfg in PLATFORMS.items():
        prefix = cfg["cli"]
        cleared = platform in clear_set
        stored_token = "" if cleared else env.get(cfg["token_env"], "").strip()
        stored_secret = "" if cleared else env.get(cfg["secret_env"], "").strip()
        stored_allowed = "" if cleared else env.get(cfg["allowed_env"], "").strip()
        stored_transport = "" if cleared else env.get(cfg["transport_env"], "").strip()

        cli_token = str(getattr(args, f"{prefix}_token", "") or "").strip()
        os_token = os.environ.get(cfg["token_env"], "").strip()
        token = cli_token or os_token or stored_token

        cli_allowed = str(getattr(args, f"{prefix}_allowed_chats", "") or "").strip()
        allowed = cli_allowed or os.environ.get(cfg["allowed_env"], "").strip() or stored_allowed

        specific_transport = str(
            getattr(args, f"{prefix}_transport", "") or ""
        ).strip()
        transport = (
            specific_transport
            or args.transport
            or os.environ.get(cfg["transport_env"], "").strip()
            or stored_transport
            or "webhook"
        ).lower()
        if transport not in ("webhook", "polling"):
            transport = "webhook"

        secret = stored_secret
        if not secret or len(secret) < 32:
            secret = secrets.token_hex(24) if token else ""

        bots[platform] = {
            "active": bool(token),
            "token": token,
            "secret": secret,
            "allowed": allowed,
            "transport": transport,
        }

    active_platforms = [p for p in PLATFORMS if bots[p]["active"]]
    usernames: dict[str, str] = {}
    for platform in active_platforms:
        usernames[platform] = validate_bot_token(platform, bots[platform]["token"])

    cf = Cloudflare(cf_token)
    exit_code = 0
    try:
        account = (
            args.account
            or os.environ.get("CLOUDFLARE_ACCOUNT_ID")
            or env.get("CLOUDFLARE_ACCOUNT_ID")
            or cf.account_id()
        ).strip()
        subdomain = cf.subdomain(account)
        if not subdomain:
            raise SystemExit(
                "This Cloudflare account has no workers.dev subdomain yet. "
                "Create one first (the setup wizard does this automatically)."
            )
        origin = f"https://{args.name}.{subdomain}.workers.dev"

        bindings: list[dict[str, str]] = []
        env_updates: dict[str, str] = {
            "CLOUDFLARE_API_TOKEN": cf_token,
            "CLOUDFLARE_ACCOUNT_ID": account,
        }

        kv_id = ""
        bot_state_key = ""
        if active_platforms:
            bot_state_key = (
                os.environ.get("BOT_STATE_KEY") or env.get("BOT_STATE_KEY") or ""
            ).strip()
            if len(bot_state_key) < 32 or any(ch.isspace() for ch in bot_state_key):
                bot_state_key = secrets.token_hex(24)

            stored_kv_id = (
                env.get("BOT_STATE_KV_ID") or env.get("BALE_SETUP_KV_ID") or ""
            ).strip()
            try:
                kv_id, _kv_title = cf.kv_namespace_id(
                    account,
                    BOT_KV_TITLE,
                    aliases=(LEGACY_BALE_KV_TITLE,),
                )
            except SystemExit:
                # The token may be unable to list KV namespaces even though
                # it can edit them; accept a previously verified id.
                if re.fullmatch(r"[0-9a-f]{32}", stored_kv_id):
                    kv_id = stored_kv_id
                else:
                    raise

            bindings.append(
                {"type": "kv_namespace", "name": "BOT_STATE", "namespace_id": kv_id}
            )
            bindings.append(
                {"type": "secret_text", "name": "BOT_STATE_KEY", "text": bot_state_key}
            )
            env_updates["BOT_STATE_KEY"] = bot_state_key
            env_updates["BOT_STATE_KV_ID"] = kv_id

        for platform in PLATFORMS:
            cfg = PLATFORMS[platform]
            state = bots[platform]
            if state["active"]:
                bindings.extend(
                    [
                        {
                            "type": "secret_text",
                            "name": cfg["token_env"],
                            "text": state["token"],
                        },
                        {
                            "type": "secret_text",
                            "name": cfg["secret_env"],
                            "text": state["secret"],
                        },
                        {
                            "type": "plain_text",
                            "name": cfg["origin_env"],
                            "text": origin,
                        },
                        {
                            "type": "plain_text",
                            "name": cfg["transport_env"],
                            "text": state["transport"],
                        },
                    ]
                )
                if state["allowed"]:
                    bindings.append(
                        {
                            "type": "plain_text",
                            "name": cfg["allowed_env"],
                            "text": state["allowed"],
                        }
                    )
                env_updates[cfg["token_env"]] = state["token"]
                env_updates[cfg["secret_env"]] = state["secret"]
                env_updates[cfg["transport_env"]] = state["transport"]
                env_updates[cfg["allowed_env"]] = state["allowed"]
            elif platform in clear_set:
                for key in (
                    cfg["token_env"],
                    cfg["secret_env"],
                    cfg["origin_env"],
                    cfg["allowed_env"],
                    cfg["transport_env"],
                ):
                    env.pop(key, None)

        metadata = {
            "main_module": "setup-worker.js",
            "compatibility_date": COMPATIBILITY_DATE,
            "bindings": bindings,
        }
        cf.call(
            "PUT",
            f"/accounts/{account}/workers/scripts/{args.name}",
            files={
                "metadata": (None, json.dumps(metadata), "application/json"),
                "setup-worker.js": (
                    "setup-worker.js",
                    WORKER_JS.read_bytes(),
                    "application/javascript+module",
                ),
            },
        )
        cf.call(
            "POST",
            f"/accounts/{account}/workers/scripts/{args.name}/subdomain",
            json={"enabled": True},
        )

        env.update({k: v for k, v in env_updates.items() if v})
        for key, value in env_updates.items():
            if not value:
                env.pop(key, None)
        if env.get("BOT_STATE_KV_ID"):
            env.pop("BALE_SETUP_KV_ID", None)
        write_env(env)

        print(f"worker:    {origin} ({WORKER_JS.stat().st_size} bytes)")
        print(f"health:    {origin}/health")

        any_polling = any(
            bots[p]["active"] and bots[p]["transport"] == "polling"
            for p in PLATFORMS
        )
        try:
            cf.call(
                "PUT",
                f"/accounts/{account}/workers/scripts/{args.name}/schedules",
                json=CRON_EVERY_MINUTE if any_polling else [],
            )
        except SystemExit as exc:
            print(f"scheduler: warning: {exc}", file=sys.stderr)
            exit_code = 2
        else:
            if any_polling:
                print("scheduler: cron polling every minute")
            elif active_platforms:
                print("scheduler: disabled (webhook mode)")
            else:
                print("scheduler: disabled (no bots configured)")

        for platform in PLATFORMS:
            cfg = PLATFORMS[platform]
            state = bots[platform]
            if not state["active"]:
                print(
                    f"{platform}: not configured (pass --{cfg['cli']}-token or set "
                    f"{cfg['token_env']})"
                )
                continue

            transport = state["transport"]
            token = state["token"]
            webhook_url = f"{origin}/{cfg['route']}/webhook/{state['secret']}"
            if transport == "webhook":
                try:
                    set_webhook(platform, token, webhook_url)
                    print(
                        f"{platform}: configured (transport=webhook); webhook registered"
                    )
                except SystemExit as exc:
                    # Credentials and Worker are already saved/deployed; report
                    # only the safe method/status message (no token or secret).
                    print(
                        f"{platform}: configured (transport=webhook); "
                        f"registration warning: {exc}",
                        file=sys.stderr,
                    )
                    exit_code = 2
            else:
                try:
                    clear_webhook(platform, token)
                    print(
                        f"{platform}: configured (transport=polling); "
                        "webhook cleared, cron polling every minute"
                    )
                except SystemExit as exc:
                    print(
                        f"{platform}: configured (transport=polling); "
                        f"cleanup warning: {exc}",
                        file=sys.stderr,
                    )
                    exit_code = 2

            if usernames.get(platform):
                print(f"{platform} bot: @{usernames[platform]}")

            try:
                set_bot_commands(platform, token)
            except SystemExit as exc:
                print(
                    f"{platform}: command menu warning: {exc}",
                    file=sys.stderr,
                )
                exit_code = 2

        # Best-effort readiness check (workers.dev can briefly return 404 after deploy).
        try:
            ok = False
            with httpx.Client(timeout=10.0) as probe:
                for attempt in range(6):
                    try:
                        response = probe.get(f"{origin}/health")
                        if response.status_code == 200:
                            ok = True
                            break
                    except httpx.HTTPError:
                        pass
                    if attempt < 5:
                        time.sleep(2)
            print("probe:     " + ("ok" if ok else "not ready yet (try again shortly)"))
        except Exception:  # noqa: BLE001
            print("probe:     skipped")
    finally:
        cf.close()
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
