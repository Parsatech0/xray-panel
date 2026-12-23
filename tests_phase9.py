"""Phase 9 smoke tests: clean-IP list, per-IP share links, latency probe,
theme/motion assets.

Run from the project root:
    python tests_phase9.py
"""

import json
import os
import pathlib
import re
import sys
import tempfile

BASE = pathlib.Path(__file__).parent
TMP = pathlib.Path(tempfile.mkdtemp(prefix="xray_panel_phase9_"))

os.environ["DATABASE_URL"] = f"sqlite:///{(TMP / 'test.db').as_posix()}"
os.environ.setdefault("SECRET_KEY", "phase9-test-secret-not-for-production")
os.environ.setdefault("DEFAULT_ADMIN_USERNAME", "admin9")
os.environ.setdefault("DEFAULT_ADMIN_PASSWORD", "Phase9Pass123")
os.environ["XRAY_CONFIG_PATH"] = str(TMP / "config.json")
os.environ["XRAY_BIN_PATH"] = ""

sys.path.insert(0, str(BASE))

from fastapi.testclient import TestClient  # noqa: E402

import app.clean_ips as clean_ips  # noqa: E402
import app.crud as crud  # noqa: E402
import app.panel_settings as panel_settings  # noqa: E402
import app.share_links as share_links  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Client, Inbound  # noqa: E402


def login(client: "TestClient") -> None:
    r = client.get("/login")
    tok = re.search(r'name="csrf_token" value="([^"]+)"', r.text).group(1)
    resp = client.post(
        "/login",
        data={"username": "admin9", "password": "Phase9Pass123", "csrf_token": tok},
        follow_redirects=False,
    )
    assert resp.status_code == 302, "login failed"


def csrf(client: "TestClient", path: str = "/ips") -> str:
    html = client.get(path).text
    match = re.search(r'name="csrf_token" value="([^"]+)"', html)
    assert match, f"csrf token not found on {path}"
    return match.group(1)


def test_parsing() -> None:
    entry, error = clean_ips.parse_entry("104.16.132.229")
    assert not error and entry["port"] == 443 and entry["key"] == "104.16.132.229:443"

    entry, error = clean_ips.parse_entry("[2606:4700:3030::1]:8443 | آلمان")
    assert not error and entry["ipv6"] is True
    assert entry["key"] == "[2606:4700:3030::1]:8443"
    assert entry["label"] == "آلمان"

    assert clean_ips.parse_entry("example.com")[1], "hostnames must be rejected"
    assert clean_ips.parse_entry("1.2.3.4:70000")[1], "port out of range must fail"
    assert clean_ips.parse_entry("1.2.3.4:abc")[1], "non-numeric port must fail"
    assert clean_ips.parse_entry("")[1], "empty input must fail"
    print("[OK] clean-IP parsing + validation")


def test_links() -> None:
    inbound = Inbound(
        remark="ws-in", listen="0.0.0.0", port=443, protocol="vless",
        transport="ws", security="tls",
        settings={"ws_path": "/ws", "tls_cert_file": "/tmp/c.pem", "tls_key_file": "/tmp/k.pem"},
    )
    client = Client(email="alice", uuid="11111111-2222-3333-4444-555555555555")
    link = share_links.build_share_link(
        inbound, client, "cdn.example.com",
        address="104.16.132.229", address_port=2053,
    )
    assert "@104.16.132.229:2053" in link, link
    assert "sni=cdn.example.com" in link, link
    assert "host=cdn.example.com" in link, link
    assert "security=tls" in link and "path=/ws" in link

    plain = share_links.build_share_link(inbound, client, "cdn.example.com")
    assert "sni=" not in plain, "normal links must not need an explicit sni"

    vmess_in = Inbound(
        remark="vm", listen="0.0.0.0", port=443, protocol="vmess",
        transport="ws", security="tls", settings={"ws_path": "/vm"},
    )
    vmess = share_links.build_share_link(
        vmess_in, client, "cdn.example.com", address="104.17.3.81", address_port=2053
    )
    payload = json.loads(share_links.base64.b64decode(vmess.split("://", 1)[1]))
    assert payload["add"] == "104.17.3.81" and payload["port"] == "2053"
    assert payload["sni"] == "cdn.example.com" and payload["host"] == "cdn.example.com"
    print("[OK] per-IP share links keep SNI/Host on the public domain")


def main() -> None:
    test_parsing()
    test_links()

    with TestClient(app) as client:
        r = client.get("/ips", follow_redirects=False)
        assert r.status_code in (302, 303, 401, 403), r.status_code
        print("[OK] /ips requires authentication")

        login(client)
        tok = csrf(client)

        html = client.get("/ips").text
        assert "آی‌پی‌های اتصال" in html
        assert "104.16.132.229" in html, "default clean IPs must be listed"
        print("[OK] /ips renders the shipped default IPs")

        for asset in ("/static/css/polish.css", "/static/js/app.js"):
            assert client.get(asset).status_code == 200, asset
        print("[OK] polish.css + app.js are served")

        # add a custom IP
        r = client.post(
            "/ips/add",
            data={"address": "10.20.30.40", "port": "8443", "label": "تست", "csrf_token": tok},
            follow_redirects=True,
        )
        assert r.status_code == 200
        assert "10.20.30.40:8443" in r.text and "تست" in r.text
        print("[OK] custom IP added and rendered")

        # duplicate replaces instead of duplicating
        client.post(
            "/ips/add",
            data={"address": "10.20.30.40", "port": "8443", "label": "تست ۲", "csrf_token": tok},
        )
        assert client.get("/ips").text.count('data-key="10.20.30.40:8443"') == 1
        print("[OK] duplicate IP replaced")

        # invalid values flash a Persian error
        r = client.post(
            "/ips/add",
            data={"address": "example.com", "port": "443", "csrf_token": tok},
            follow_redirects=True,
        )
        assert "آدرس معتبر نیست" in r.text
        r = client.post(
            "/ips/add",
            data={"address": "1.2.3.4", "port": "70000", "csrf_token": tok},
            follow_redirects=True,
        )
        assert "پورت باید بین" in r.text
        print("[OK] invalid IP / port rejected with a flash message")

        # IPv6 support
        client.post(
            "/ips/add",
            data={"address": "2606:4700:3030::1", "port": "443", "csrf_token": tok},
        )
        assert "2606:4700:3030::1" in client.get("/ips").text
        print("[OK] IPv6 address accepted")

        # delete one entry
        client.post("/ips/delete", data={"key": "10.20.30.40:8443", "csrf_token": tok})
        assert "10.20.30.40:8443" not in client.get("/ips").text
        print("[OK] IP deleted")

        # reset restores defaults
        client.post("/ips/reset", data={"csrf_token": tok})
        html = client.get("/ips").text
        assert "104.16.132.229" in html and "2606:4700:3030::1" in html
        print("[OK] reset restores defaults")

        # per-client view shows clean-IP links
        inbound = Inbound(
            remark="view-in", listen="0.0.0.0", port=41009, protocol="vless",
            transport="ws", security="none",
            settings={"ws_path": "/ws"}, enable=True,
        )
        with SessionLocal() as db:
            db.add(inbound)
            db.commit()
            inbound_id = inbound.id
            db.add(Client(
                inbound_id=inbound_id, email="viewer",
                uuid="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", enable=True,
            ))
            db.commit()
            client_id = crud.get_client_by_email(db, "viewer").id

        html = client.get(f"/inbounds/{inbound_id}/clients/{client_id}").text
        assert "اتصال از طریق آی‌پی" in html
        assert "104.16.132.229:443" in html
        print("[OK] client page renders per-IP links")

        # latency probe (loopback port nobody listens on -> fast failure)
        with SessionLocal() as db:
            panel_settings.set_setting(db, "clean_ips", "127.0.0.1:1 | local")
        r = client.get("/ips/ping")
        assert r.status_code == 200
        data = r.json()
        assert data["results"]["127.0.0.1:1"]["ok"] is False
        print("[OK] /ips/ping reports latency results")

        # settings page links to the new screen
        assert url_for_present(client, "/ips")
        print("[OK] settings page links to /ips")

    print("\nALL PHASE 9 TESTS PASSED")


def url_for_present(client: "TestClient", href: str) -> bool:
    return href in client.get("/settings").text


if __name__ == "__main__":
    main()
