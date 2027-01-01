"""Idempotent seed for container and VPS deployments.

Creates:
  * admin (default admin / 123456; overridable through PANEL_ADMIN_USERNAME
    and PANEL_ADMIN_PASSWORD; PANEL_ADMIN_PASSWORD_FORCE=1 updates an
    existing admin's password)
  * inbound "Xray Edge": VLESS + WebSocket, plain inside the container or
    behind nginx (TLS is terminated by the HTTPS proxy; PUBLIC_TLS=true and
    PUBLIC_PORT make share links advertise the public TLS endpoint)
  * client "parsa" (UUID overridable through PANEL_CLIENT_UUID)
  * public_host / public_base_url settings when PUBLIC_HOST or
    RENDER_EXTERNAL_URL is available (PANEL_PUBLIC_SETTINGS_FORCE=1 also
    updates existing values)
  * /usr/local/etc/xray/config.json generated from the active inbounds
"""

import os
from urllib.parse import urlsplit

import app.crud as crud
import app.models as models
import app.panel_settings as panel_settings
import app.security as security
import app.xray_gen as xray_gen
from app.config import settings
from app.database import SessionLocal, init_db

ADMIN_USERNAME = os.environ.get("PANEL_ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.environ.get("PANEL_ADMIN_PASSWORD", "123456")
INBOUND_REMARK = os.environ.get("PANEL_INBOUND_REMARK", "Xray Edge")
CLIENT_EMAIL = os.environ.get("PANEL_CLIENT_EMAIL", "parsa")
CLIENT_UUID = os.environ.get(
    "PANEL_CLIENT_UUID", "b1d8cf9f-eed7-4fb8-b913-643cccf1534d"
)
XRAY_LISTEN_PORT = int(os.environ.get("XRAY_LISTEN_PORT", "443"))
WS_PATH = os.environ.get("XRAY_WS_PATH", "/ws")


def _normalize_host(value: str) -> str:
    value = (value or "").strip().rstrip("/")
    if not value:
        return ""
    if value.startswith("http://") or value.startswith("https://"):
        return urlsplit(value).netloc
    return value


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        # --- admin --------------------------------------------------------
        admin = crud.get_admin_by_username(db, ADMIN_USERNAME)
        force_admin_password = (
            os.environ.get("PANEL_ADMIN_PASSWORD_FORCE") == "1"
        )
        if admin is None:
            admin = models.Admin(
                username=ADMIN_USERNAME,
                password_hash=security.hash_password(ADMIN_PASSWORD),
                is_active=True,
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)
            print(f"seeded admin {ADMIN_USERNAME!r}")
        elif force_admin_password:
            admin.password_hash = security.hash_password(ADMIN_PASSWORD)
            admin.is_active = True
            db.add(admin)
            db.commit()
            print(f"updated admin password for {ADMIN_USERNAME!r}")

        # --- inbound ------------------------------------------------------
        inbound = (
            db.query(models.Inbound)
            .filter(models.Inbound.remark == INBOUND_REMARK)
            .first()
        )
        if inbound is None:
            inbound = models.Inbound(
                remark=INBOUND_REMARK,
                listen="127.0.0.1",
                port=XRAY_LISTEN_PORT,
                protocol="vless",
                transport="ws",
                security="none",
                settings={"ws_path": WS_PATH},
                sniffing=True,
                enable=True,
            )
            db.add(inbound)
            db.commit()
            db.refresh(inbound)
            print(f"seeded inbound {INBOUND_REMARK!r} on 127.0.0.1:{XRAY_LISTEN_PORT}")

        # --- client -------------------------------------------------------
        client = crud.get_client_by_email(db, CLIENT_EMAIL)
        if client is None:
            client = models.Client(
                inbound_id=inbound.id,
                email=CLIENT_EMAIL,
                uuid=CLIENT_UUID,
                flow="",
                total_gb=0,
                expire_at=None,
                ip_limit=0,
                enable=True,
            )
            db.add(client)
            db.commit()
            db.refresh(client)
            print(f"seeded client {CLIENT_EMAIL!r}")
        if not client.sub_token:
            client.sub_token = security.generate_api_token()
            db.add(client)
            db.commit()

        # --- panel settings ----------------------------------------------
        host = _normalize_host(
            os.environ.get("PUBLIC_HOST")
            or os.environ.get("RENDER_EXTERNAL_URL")
            or ""
        )
        if host:
            force_public = os.environ.get("PANEL_PUBLIC_SETTINGS_FORCE") == "1"
            if force_public or not panel_settings.get_setting(db, "public_host", "").strip():
                panel_settings.set_setting(db, "public_host", host)
            if force_public or not panel_settings.get_setting(db, "public_base_url", "").strip():
                panel_settings.set_setting(
                    db, "public_base_url", f"https://{host}"
                )

        # --- generate + validate + write Xray config ---------------------
        active_inbounds = crud.list_active_inbounds(db)
        ok, detail = xray_gen.generate_and_apply(active_inbounds)
        if not ok:
            raise SystemExit(f"xray config generation failed: {detail}")
        print(f"xray config written to {settings.XRAY_CONFIG_PATH}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
