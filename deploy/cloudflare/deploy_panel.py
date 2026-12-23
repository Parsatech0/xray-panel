#!/usr/bin/env python3
"""Deploy the Workers-native panel (`worker-panel.js`) via the REST API.

Creates (or reuses) the KV namespace, generates the panel password and the
cookie-signing secret if needed, uploads the script with its bindings and
enables the `*.workers.dev` hostname.

    python deploy/cloudflare/deploy_panel.py
    python deploy/cloudflare/deploy_panel.py --name xray-panel --password 'MyPass123'

Generated credentials are stored in `.env.cloudflare` (gitignored) so a second
run does not rotate them by accident.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import secrets
import sys
from typing import Any

import httpx

API = "https://api.cloudflare.com/client/v4"
ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKER_JS = ROOT / "worker-panel.js"
ENV_FILE = ROOT / ".env.cloudflare"
KV_TITLE = "xray-panel"
COMPATIBILITY_DATE = "2026-01-01"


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
    lines = [
        "# Cloudflare credentials for the panel (gitignored — never commit).",
        f"CLOUDFLARE_API_TOKEN={values['CLOUDFLARE_API_TOKEN']}",
    ]
    for key in ("CLOUDFLARE_ACCOUNT_ID", "PANEL_PASSWORD", "PANEL_SECRET"):
        if values.get(key):
            lines.append(f"{key}={values[key]}")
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
        response = self.client.request(method, path, **kwargs)
        try:
            payload = response.json()
        except ValueError:
            raise SystemExit(f"HTTP {response.status_code}: {response.text[:300]}")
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
        return result.get("subdomain", "")

    def kv_namespace(self, account: str, title: str) -> str:
        namespaces = self.call("GET", f"/accounts/{account}/storage/kv/namespaces").get("result") or []
        for namespace in namespaces:
            if namespace.get("title") == title:
                return namespace["id"]
        created = self.call(
            "POST", f"/accounts/{account}/storage/kv/namespaces", json={"title": title}
        )
        return created["result"]["id"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Deploy the Workers panel.")
    parser.add_argument("--name", default="xray-panel", help="Worker script name.")
    parser.add_argument("--account", default="", help="Cloudflare account id.")
    parser.add_argument("--token", default="", help="API token (env/.env.cloudflare).")
    parser.add_argument("--password", default="", help="Panel password (generated if absent).")
    parser.add_argument("--secret", default="", help="Cookie signing secret (generated if absent).")
    parser.add_argument("--no-subdomain", action="store_true")
    args = parser.parse_args(argv)

    if not WORKER_JS.exists():
        raise SystemExit(f"{WORKER_JS.name} not found")

    env = read_env()
    token = (args.token or os.environ.get("CLOUDFLARE_API_TOKEN") or env.get(
        "CLOUDFLARE_API_TOKEN", ""
    )).strip()
    if not token:
        raise SystemExit("No API token: set CLOUDFLARE_API_TOKEN or create .env.cloudflare.")

    panel_password = args.password or env.get("PANEL_PASSWORD") or f"xr-{secrets.token_urlsafe(9)}"
    panel_secret = args.secret or env.get("PANEL_SECRET") or secrets.token_hex(32)
    env.update(
        CLOUDFLARE_API_TOKEN=token,
        PANEL_PASSWORD=panel_password,
        PANEL_SECRET=panel_secret,
    )

    cf = Cloudflare(token)
    try:
        account = args.account or env.get("CLOUDFLARE_ACCOUNT_ID") or cf.account_id()
        env["CLOUDFLARE_ACCOUNT_ID"] = account
        namespace = cf.kv_namespace(account, KV_TITLE)
        print(f"account:   {account}")
        print(f"kv:        {KV_TITLE} ({namespace})")

        metadata = {
            "main_module": "worker-panel.js",
            "compatibility_date": COMPATIBILITY_DATE,
            "bindings": [
                {"type": "kv_namespace", "name": "PANEL", "namespace_id": namespace},
                {"type": "secret_text", "name": "PANEL_PASSWORD", "text": panel_password},
                {"type": "secret_text", "name": "PANEL_SECRET", "text": panel_secret},
            ],
        }
        cf.call(
            "PUT",
            f"/accounts/{account}/workers/scripts/{args.name}",
            files={
                "metadata": (None, json.dumps(metadata), "application/json"),
                "worker-panel.js": (
                    "worker-panel.js",
                    WORKER_JS.read_bytes(),
                    "application/javascript+module",
                ),
            },
        )
        print(f"uploaded:  {args.name} ({WORKER_JS.stat().st_size} bytes)")

        subdomain = cf.subdomain(account)
        if not args.no_subdomain and subdomain:
            cf.call(
                "POST",
                f"/accounts/{account}/workers/scripts/{args.name}/subdomain",
                json={"enabled": True},
            )
            print("workers.dev hostname enabled")

        write_env(env)
        print(f"saved:     {ENV_FILE.name} (gitignored)")

        if subdomain:
            base = f"https://{args.name}.{subdomain}.workers.dev"
            print(f"\npanel:     {base}")
            print(f"health:    {base}/health")
            print(f"sub:       {base}/sub/<token>")
            print(f"password:  {panel_password}")
        else:
            print("No workers.dev subdomain; add a custom domain in the dashboard.")
    finally:
        cf.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
