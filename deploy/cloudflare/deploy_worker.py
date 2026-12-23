#!/usr/bin/env python3
"""Deploy `worker.js` to Cloudflare with the REST API (no wrangler needed).

The repository ships two ways to publish the WebSocket relay:

* `npx wrangler deploy` — the normal path on a workstation;
* this script — for machines without Node.js/wrangler, or for CI, where a
  scoped API token is already available.

Examples
--------
    # token from .env.cloudflare (CLOUDFLARE_API_TOKEN=...) or the environment
    python deploy/cloudflare/deploy_worker.py --remote xray.example.com:443

    # multiple paths -> different origins
    python deploy/cloudflare/deploy_worker.py \
        --remote xray.example.com:443 \
        --routes '{"vless":"xray.example.com:443","vmess":"xray.example.com:8443"}'

    # only print what would be sent
    python deploy/cloudflare/deploy_worker.py --remote host:443 --dry-run

Required token permissions (Account scope): *Workers Scripts: Edit*
(plus *Account Settings: Read* if the account id has to be discovered).
Adding the binding to an existing Worker needs the same permission only.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys
from typing import Any

import httpx

API = "https://api.cloudflare.com/client/v4"
ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKER_JS = ROOT / "worker.js"
DEFAULT_ENV_FILE = ROOT / ".env.cloudflare"

#: Workers only accept these for outbound `connect()` from the runtime.
COMPATIBILITY_DATE = "2026-01-01"


def load_token(explicit: str | None) -> str:
    if explicit:
        return explicit.strip()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if token:
        return token
    if DEFAULT_ENV_FILE.exists():
        for line in DEFAULT_ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            if key.strip() == "CLOUDFLARE_API_TOKEN":
                return value.strip().strip('"').strip("'")
    raise SystemExit(
        "No API token found. Set CLOUDFLARE_API_TOKEN or create .env.cloudflare."
    )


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
        response = self.client.request(method, path, **kwargs)
        try:
            payload = response.json()
        except ValueError:
            raise SystemExit(f"HTTP {response.status_code}: {response.text[:400]}")
        if not payload.get("success", False):
            errors = payload.get("errors") or [{"message": response.text[:300]}]
            raise SystemExit(
                f"Cloudflare API error on {method} {path} "
                f"(HTTP {response.status_code}): "
                + json.dumps(errors, ensure_ascii=False)
            )
        return payload

    def account_id(self, explicit: str | None) -> str:
        if explicit:
            return explicit
        env_account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
        if env_account:
            return env_account
        accounts = self.call("GET", "/accounts").get("result") or []
        if not accounts:
            raise SystemExit(
                "The token cannot list accounts; pass --account <account_id>."
            )
        if len(accounts) > 1:
            names = ", ".join(f"{a['name']} ({a['id']})" for a in accounts)
            print(f"Multiple accounts: {names}\nUsing the first one; override with --account.")
        return accounts[0]["id"]

    def subdomain(self, account: str) -> str:
        result = self.call("GET", f"/accounts/{account}/workers/subdomain").get("result") or {}
        return result.get("subdomain", "")

    def deploy(
        self,
        account: str,
        name: str,
        remote: str | None,
        routes: str | None,
        extra_vars: dict[str, str],
    ) -> dict:
        script = WORKER_JS.read_bytes()
        bindings = [
            {"type": "plain_text", "name": key, "text": value}
            for key, value in extra_vars.items()
        ]
        if remote:
            bindings.append({"type": "plain_text", "name": "REMOTE", "text": remote})
        if routes:
            # Validate early: a broken ROUTES JSON would break every connection.
            try:
                json.loads(routes)
            except ValueError:
                raise SystemExit("--routes is not valid JSON.")

        metadata = {
            "main_module": "worker.js",
            "compatibility_date": COMPATIBILITY_DATE,
            "bindings": bindings,
        }
        files = {
            "metadata": (None, json.dumps(metadata), "application/json"),
            "worker.js": (
                "worker.js",
                script,
                "application/javascript+module",
            ),
        }
        payload = self.call(
            "PUT",
            f"/accounts/{account}/workers/scripts/{name}",
            files=files,
        )
        return payload.get("result") or {}

    def enable_workers_dev(self, account: str, name: str) -> None:
        self.call(
            "POST",
            f"/accounts/{account}/workers/scripts/{name}/subdomain",
            json={"enabled": True},
        )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Deploy worker.js to Cloudflare via the REST API."
    )
    parser.add_argument("--name", default="xray-panel-relay", help="Worker script name.")
    parser.add_argument(
        "--remote",
        default="",
        help="Default Xray origin, e.g. xray.example.com:443 (wss://, port 443).",
    )
    parser.add_argument(
        "--routes",
        default="",
        help='Optional JSON map of public path -> origin, e.g. \'{"vless":"host:443"}\'.',
    )
    parser.add_argument("--path", dest="ws_path", default="", help=argparse.SUPPRESS)
    parser.add_argument("--account", default="", help="Cloudflare account id.")
    parser.add_argument("--token", default="", help="API token (defaults to env/file).")
    parser.add_argument(
        "--origin-host",
        default="",
        help="Optional ORIGIN_HOST override sent to Xray.",
    )
    parser.add_argument(
        "--no-subdomain",
        action="store_true",
        help="Do not enable the <name>.<account>.workers.dev hostname.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Print, upload nothing.")
    parser.add_argument(
        "--wait",
        action="store_true",
        help="After deploying, poll https://<name>.<subdomain>.workers.dev/health.",
    )
    args = parser.parse_args(argv)

    if not WORKER_JS.exists():
        raise SystemExit(f"worker.js not found at {WORKER_JS}")

    if args.dry_run:
        print(json.dumps({
            "name": args.name,
            "main_module": "worker.js",
            "compatibility_date": COMPATIBILITY_DATE,
            "bindings": {
                "REMOTE": args.remote,
                "ROUTES": args.routes,
                "ORIGIN_HOST": args.origin_host,
            },
            "worker.js": f"{WORKER_JS.stat().st_size} bytes",
            "workers_dev": not args.no_subdomain,
        }, indent=2))
        return 0

    token = load_token(args.token)
    cf = Cloudflare(token)
    try:
        account = cf.account_id(args.account or None)
        print(f"account: {account}")
        cf.deploy(
            account,
            args.name,
            args.remote or None,
            args.routes or None,
            {"ORIGIN_HOST": args.origin_host} if args.origin_host else {},
        )
        print(f"uploaded: {args.name} ({WORKER_JS.stat().st_size} bytes)")

        subdomain = cf.subdomain(account)
        if not args.no_subdomain:
            cf.enable_workers_dev(account, args.name)
            print("workers.dev hostname enabled")
        if subdomain:
            url = f"https://{args.name}.{subdomain}.workers.dev"
            print(f"url: {url}")
            if args.wait:
                _poll(url + "/health")
        else:
            print("no workers.dev subdomain on this account; add a custom domain.")
    finally:
        cf.close()
    return 0


def _poll(url: str, attempts: int = 8) -> None:
    import time

    for attempt in range(attempts):
        try:
            response = httpx.get(url, timeout=10)
            if response.status_code < 500:
                print(f"health: HTTP {response.status_code} — {response.text.strip()[:120]}")
                return
        except httpx.HTTPError as exc:
            print(f"health: {exc.__class__.__name__} (attempt {attempt + 1})")
        time.sleep(2)
    print("health: no answer yet; Workers can take a few seconds on first hit.")


if __name__ == "__main__":
    sys.exit(main())
