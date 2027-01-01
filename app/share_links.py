"""Client config share links and QR codes (Phase 3).

Supported schemes:
  * vless://uuid@host:port?params#fragment
  * vmess://base64(json)                          (V2Ray N format)
  * trojan://password@host:port?params#fragment
  * ss://base64(method:password)@host:port#fragment  (SIP002)

The host is supplied by the caller (usually the HTTP request's Host header),
so links always point to the address the admin is browsing the panel on.
QR codes are embedded as SVG data URIs (no PIL/PNG dependency).
"""

import base64
import io
import json
import uuid as uuid_lib
from typing import Optional
from urllib.parse import quote

import app.models as models
from app.config import settings


def generate_uuid() -> str:
    """Random client UUID (also used as trojan password)."""
    return str(uuid_lib.uuid4())


def _display_name(inbound: models.Inbound, client: models.Client) -> str:
    """URL fragment text shown in clients, e.g. 'my-inbound - alice'."""
    return f"{inbound.remark} - {client.email}"


def _http_params(
    inbound: models.Inbound,
    *,
    sni: Optional[str] = None,
    host_header: Optional[str] = None,
) -> list[str]:
    """Common query-string parameters reflecting transport/security.

    ``sni`` / ``host_header`` are only used for clean-IP links, where the
    dialled address is an IP but TLS must still see the public domain.
    """
    s = inbound.settings or {}
    params: list[str] = [f"type={inbound.transport}"]

    if inbound.transport == "ws":
        params.append(f"path={quote(s.get('ws_path', '/'), safe='/')}")
    elif inbound.transport == "grpc":
        sn = s.get("grpc_service_name", "")
        if sn:
            params.append(f"serviceName={quote(sn, safe='')}")

    if inbound.security == "tls":
        params.append("security=tls&fp=chrome")
        if sni:
            params.append(f"sni={quote(sni, safe='')}")
        if host_header:
            params.append(f"host={quote(host_header, safe='')}")
    elif inbound.security == "reality":
        params.append("security=reality&fp=chrome")
        names = s.get("reality_server_names") or []
        if names:
            params.append(f"sni={quote(names[0], safe='')}")
        pk = s.get("reality_public_key", "")
        if pk:
            params.append(f"pbk={quote(pk, safe='')}")
        ids = s.get("reality_short_ids") or []
        if ids:
            params.append(f"sid={ids[0]}")
    else:
        if settings.PUBLIC_TLS:
            params.append("security=tls&fp=chrome")
            if sni:
                params.append(f"sni={quote(sni, safe='')}")
            if host_header:
                params.append(f"host={quote(host_header, safe='')}")
        else:
            params.append("security=none")

    return params


def _sni_host(inbound: models.Inbound, host: str) -> str:
    """Host to dial for the connection (sni override when Reality)."""
    s = inbound.settings or {}
    if inbound.security == "reality":
        names = s.get("reality_server_names") or []
        return names[0] if names else host
    return host


def build_share_link(
    inbound: models.Inbound,
    client: models.Client,
    host: str,
    *,
    address: Optional[str] = None,
    address_port: Optional[int] = None,
) -> Optional[str]:
    """Build a client share link for the inbound's protocol.

    ``host`` is the public domain; ``address``/``address_port`` optionally
    override the dialled host (clean-IP links): the TLS SNI and WebSocket
    ``Host`` header keep pointing at the public domain.

    Returns None for protocols without per-client credentials.
    """
    if not host:
        return None
    dial_host = (address or "").strip() or _sni_host(inbound, host)
    public_port = settings.PUBLIC_PORT if settings.PUBLIC_TLS and settings.PUBLIC_PORT else 0
    port = address_port or public_port or inbound.port
    proxy_tls = settings.PUBLIC_TLS and inbound.security == "none"
    sni = _sni_host(inbound, host) if (address or proxy_tls) else None
    host_header = (
        host
        if (address or (proxy_tls and inbound.transport == "ws"))
        else None
    )
    params = "&".join(
        _http_params(
            inbound,
            sni=sni,
            host_header=host_header,
        )
    )
    frag = quote(_display_name(inbound, client), safe="")

    if inbound.protocol == "vless":
        flow = f"&flow={client.flow}" if client.flow else ""
        return f"vless://{client.uuid}@{dial_host}:{port}?{params}{flow}#{frag}"

    if inbound.protocol == "vmess":
        s = inbound.settings or {}
        payload = {
            "v": "2",
            "ps": _display_name(inbound, client),
            "add": dial_host,
            "port": str(port),
            "id": client.uuid,
            "aid": "0",
            "net": inbound.transport,
            "type": "none",
            "tls": "",
        }
        if inbound.transport == "ws":
            payload["path"] = s.get("ws_path", "/")
        if inbound.transport == "grpc":
            payload["path"] = s.get("grpc_service_name", "")
        if inbound.security == "tls":
            payload["tls"] = "tls"
            payload["sni"] = sni or host
            if address and inbound.transport == "ws":
                payload["host"] = host
        elif inbound.security == "reality":
            payload["tls"] = "reality"
            payload["sni"] = sni or host
            pk = s.get("reality_public_key", "")
            if pk:
                payload["pbk"] = pk
            ids = s.get("reality_short_ids") or []
            if ids:
                payload["sid"] = ids[0]
        elif settings.PUBLIC_TLS:
            payload["tls"] = "tls"
            payload["sni"] = sni or host
            if inbound.transport == "ws":
                payload["host"] = host
        b64 = base64.b64encode(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        ).decode("ascii")
        return f"vmess://{b64}"

    if inbound.protocol == "trojan":
        return f"trojan://{quote(client.uuid, safe='')}@{dial_host}:{port}?{params}#{frag}"

    # shadowsocks handled by build_inbound_ss_link (no per-client credential)
    return None


def build_inbound_ss_link(
    inbound: models.Inbound, host: str, port: Optional[int] = None
) -> Optional[str]:
    """Single-user ss:// link for shadowsocks inbounds."""
    if inbound.protocol != "shadowsocks" or not host:
        return None
    s = inbound.settings or {}
    method = s.get("ss_method", "")
    password = s.get("ss_password", "")
    userinfo = (
        base64.urlsafe_b64encode(f"{method}:{password}".encode("utf-8"))
        .rstrip(b"=")
        .decode("ascii")
    )
    frag = quote(inbound.remark, safe="")
    public_port = settings.PUBLIC_PORT if settings.PUBLIC_TLS and settings.PUBLIC_PORT else 0
    return f"ss://{userinfo}@{_sni_host(inbound, host)}:{port or public_port or inbound.port}#{frag}"


# ---------------------------------------------------------------------------
# QR codes (SVG, no PIL required)
# ---------------------------------------------------------------------------

def make_qr_svg_data_uri(text: str) -> str:
    """Render `text` as an SVG QR code encoded into a data: URI."""
    import qrcode
    import qrcode.image.svg

    factory = qrcode.image.svg.SvgPathImage
    img = qrcode.make(text, image_factory=factory, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{b64}"
