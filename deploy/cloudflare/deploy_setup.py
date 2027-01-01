#!/usr/bin/env python3
"""Deploy the hosted setup Worker (`xray-panel-setup`) and the Bale bot webhook.

Examples:
    # Deploy only the setup website/API (no Bale token configured yet):
    python deploy/cloudflare/deploy_setup.py

    # Configure the Bale bot and deploy the setup Worker with its bindings:
    BALE_BOT_TOKEN='123456789:...' python deploy/cloudflare/deploy_setup.py
    python deploy/cloudflare/deploy_setup.py --bale-token '123456789:...' --transport webhook

    # If Bale's servers cannot reach workers.dev, use Cloudflare cron polling:
    python deploy/cloudflare/deploy_setup.py --transport polling

The Cloudflare API token, account id and Bale credentials are read from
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
BALE_API = "https://tapi.bale.ai/bot"
ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKER_JS = ROOT / "deploy" / "cloudflare" / "setup-worker.js"
ENV_FILE = ROOT / ".env.cloudflare"
COMPATIBILITY_DATE = "2026-01-01"
DEFAULT_NAME = "xray-panel-setup"
BALE_KV_TITLE = "xray-panel-bale-state"
ENV_ORDER = (
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "PANEL_PASSWORD",
    "PANEL_SECRET",
    "BALE_BOT_TOKEN",
    "BALE_WEBHOOK_SECRET",
    "BALE_SETUP_KV_ID",
    "BALE_TRANSPORT",
    "BALE_ALLOWED_CHATS",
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

    def kv_namespace_id(self, account: str, title: str) -> tuple[str, str]:
        page = 1
        while page <= 20:
            result = self.call(
                "GET",
                f"/accounts/{account}/storage/kv/namespaces",
                params={"per_page": 100, "page": page},
            )
            items = result.get("result") or []
            for namespace in items:
                if namespace.get("title") == title:
                    return str(namespace["id"]), title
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


def bale_call(token: str, method: str, payload: dict | None = None) -> Any:
    try:
        response = httpx.post(
            f"{BALE_API}{token}/{method}",
            json=payload or {},
            timeout=30.0,
        )
    except httpx.HTTPError as exc:
        # Never include exception text/URL here: the URL contains the token.
        raise SystemExit(
            f"Bale API network error on {method} ({type(exc).__name__})"
        ) from None
    try:
        data = response.json()
    except ValueError:
        raise SystemExit(f"Bale API HTTP {response.status_code} on {method}") from None
    if not response.is_success or not isinstance(data, dict) or data.get("ok") is not True:
        description = ""
        if isinstance(data, dict):
            description = str(data.get("description") or "")[:200]
        raise SystemExit(
            f"Bale API error on {method} (HTTP {response.status_code}): {description or 'failed'}"
        )
    return data.get("result")


def validate_bale_token(token: str) -> str:
    token = token.strip()
    if len(token) < 10 or ":" not in token or any(ch.isspace() for ch in token):
        raise SystemExit("BALE_BOT_TOKEN does not look like a bot token (expected 123456789:...)")
    result = bale_call(token, "getMe")
    if isinstance(result, dict):
        return str(result.get("username") or "")
    return ""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Deploy the setup Worker + Bale bot.")
    parser.add_argument("--name", default=DEFAULT_NAME, help="Setup Worker name.")
    parser.add_argument("--account", default="", help="Cloudflare account id.")
    parser.add_argument("--token", default="", help="Cloudflare API token.")
    parser.add_argument("--bale-token", default="", help="Bale bot token from @botfather.")
    parser.add_argument("--bale-allowed-chats", default="", help="Comma-separated chat ids (optional).")
    parser.add_argument(
        "--transport",
        choices=("webhook", "polling"),
        default="",
        help="Bale update transport: webhook (default) or Cloudflare cron polling.",
    )
    args = parser.parse_args(argv)

    if not WORKER_JS.exists():
        raise SystemExit(f"{WORKER_JS} not found")

    env = read_env()
    cf_token = (
        args.token
        or os.environ.get("CLOUDFLARE_API_TOKEN")
        or env.get("CLOUDFLARE_API_TOKEN", "")
    ).strip()
    if not cf_token:
        raise SystemExit("No Cloudflare API token: set CLOUDFLARE_API_TOKEN or create .env.cloudflare.")

    bale_token = (
        args.bale_token
        or os.environ.get("BALE_BOT_TOKEN")
        or env.get("BALE_BOT_TOKEN", "")
    ).strip()
    transport = (args.transport or env.get("BALE_TRANSPORT") or "webhook").strip().lower()
    if transport not in ("webhook", "polling"):
        transport = "webhook"
    allowed_chats = (args.bale_allowed_chats or env.get("BALE_ALLOWED_CHATS") or "").strip()

    cf = Cloudflare(cf_token)
    try:
        account = (args.account or env.get("CLOUDFLARE_ACCOUNT_ID") or cf.account_id()).strip()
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
        bot_username = ""
        if bale_token:
            bot_username = validate_bale_token(bale_token)
            webhook_secret = (env.get("BALE_WEBHOOK_SECRET") or "").strip()
            if not webhook_secret or len(webhook_secret) < 32:
                webhook_secret = secrets.token_hex(24)
            stored_kv_id = env.get("BALE_SETUP_KV_ID", "").strip()
            try:
                kv_id, _kv_title = cf.kv_namespace_id(account, BALE_KV_TITLE)
            except SystemExit:
                # The token may be unable to list KV namespaces even though
                # it can edit them; accept a previously verified id.
                if re.fullmatch(r"[0-9a-f]{32}", stored_kv_id):
                    kv_id = stored_kv_id
                else:
                    raise
            bindings = [
                {"type": "kv_namespace", "name": "BALE_STATE", "namespace_id": kv_id},
                {"type": "secret_text", "name": "BALE_BOT_TOKEN", "text": bale_token},
                {"type": "secret_text", "name": "BALE_WEBHOOK_SECRET", "text": webhook_secret},
                {"type": "plain_text", "name": "BALE_SETUP_ORIGIN", "text": origin},
            ]
            if allowed_chats:
                bindings.append(
                    {"type": "plain_text", "name": "BALE_ALLOWED_CHATS", "text": allowed_chats}
                )
            env_updates.update(
                BALE_BOT_TOKEN=bale_token,
                BALE_WEBHOOK_SECRET=webhook_secret,
                BALE_SETUP_KV_ID=kv_id,
                BALE_TRANSPORT=transport,
                BALE_ALLOWED_CHATS=allowed_chats,
            )
        else:
            env_updates["BALE_TRANSPORT"] = ""
            env_updates["BALE_ALLOWED_CHATS"] = ""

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
        for key in ("BALE_TRANSPORT", "BALE_ALLOWED_CHATS"):
            if not env_updates.get(key):
                env.pop(key, None)
        write_env(env)

        print(f"worker:    {origin} ({WORKER_JS.stat().st_size} bytes)")
        print(f"health:    {origin}/health")

        status = "not configured"
        if bale_token:
            status = f"configured (transport={transport})"
            try:
                if transport == "webhook":
                    bale_call(
                        bale_token,
                        "setWebhook",
                        {"url": f"{origin}/bale/webhook/{env['BALE_WEBHOOK_SECRET']}"},
                    )
                    # Polling and webhook are mutually exclusive; remove cron.
                    cf.call(
                        "PUT",
                        f"/accounts/{account}/workers/scripts/{args.name}/schedules",
                        json=[],
                    )
                    webhook_mode = "webhook registered"
                else:
                    bale_call(bale_token, "deleteWebhook", {})
                    cf.call(
                        "PUT",
                        f"/accounts/{account}/workers/scripts/{args.name}/schedules",
                        json=[{"cron": "* * * * *"}],
                    )
                    webhook_mode = "webhook deleted, cron polling every minute"
                print(f"bale:      {status}; {webhook_mode}")
            except SystemExit as exc:
                # Credentials and Worker are already saved/deployed; report
                # only the safe method/status message (no token or secret).
                print(f"bale:      {status}; registration warning: {exc}", file=sys.stderr)
                return 2

            if bot_username:
                print(f"bot:       @{bot_username}")
            try:
                bale_call(
                    bale_token,
                    "setMyCommands",
                    {
                        "commands": [
                            {"command": "cloudflare", "description": "راه‌اندازی پنل Cloudflare Workers"},
                            {"command": "vps", "description": "راه‌اندازی پنل پایتونی روی VPS"},
                            {"command": "status", "description": "وضعیت عملیات جاری"},
                            {"command": "retry", "description": "تلاش دوباره پس از خطا"},
                            {"command": "cancel", "description": "لغو عملیات"},
                            {"command": "help", "description": "راهنما"},
                        ]
                    },
                )
            except SystemExit as exc:
                print(f"bale:      command menu warning: {exc}", file=sys.stderr)
        else:
            print("bale:      not configured (pass --bale-token or set BALE_BOT_TOKEN)")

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
    return 0


if __name__ == "__main__":
    sys.exit(main())
