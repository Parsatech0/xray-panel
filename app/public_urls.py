"""Absolute public URLs for share links and subscriptions.

The panel can sit behind a reverse proxy, a tunnel or a Cloudflare Worker,
so `request.headers["host"]` is not always the address a client should dial.
Administrators can pin the values on the Settings page:

* `public_host`     -> host part of vless://…@host:port share links
* `public_base_url` -> origin used to build /sub/<token> URLs (and the
                       panel's own absolute links)

When unset we fall back to the request's scheme/host, honouring
`X-Forwarded-Proto` / `X-Forwarded-Host` set by proxies.
"""

from typing import Optional
from urllib.parse import urlsplit

from fastapi import Request
from sqlalchemy.orm import Session

from app.config import settings
import app.panel_settings as panel_settings


def panel_prefix() -> str:
    """Normalised PANEL_PATH prefix ('' for the root install)."""
    return (settings.PANEL_PATH or "/").rstrip("/")


def _forwarded_first(value: Optional[str]) -> str:
    """First entry of a comma separated forwarded header value."""
    if not value:
        return ""
    return value.split(",")[0].strip()


def request_scheme(request: Request) -> str:
    """Scheme the browser used, proxy-aware."""
    return (
        _forwarded_first(request.headers.get("x-forwarded-proto"))
        or request.url.scheme
        or "http"
    )


def request_host(request: Request) -> str:
    """Host (optionally host:port) the browser used, proxy-aware."""
    return (
        _forwarded_first(request.headers.get("x-forwarded-host"))
        or _forwarded_first(request.headers.get("host"))
        or request.url.netloc
    )


def normalize_host(value: str) -> str:
    """Accept `example.com`, `https://example.com/`, `example.com:8443`."""
    value = (value or "").strip().rstrip("/")
    if "://" in value:
        parts = urlsplit(value)
        return parts.netloc
    return value


def public_base(request: Request, db: Optional[Session] = None) -> str:
    """Origin (scheme://host + PANEL_PATH) for absolute panel URLs.

    `public_base_url` wins when configured; otherwise the request's own
    scheme/host is used so the panel works out of the box.
    """
    configured = panel_settings.get_setting(db, "public_base_url", "").strip().rstrip("/")
    if configured:
        return configured
    return f"{request_scheme(request)}://{request_host(request)}{panel_prefix()}"


def share_host(request: Request, db: Optional[Session] = None) -> str:
    """Host to dial in client share links (no scheme, no trailing slash)."""
    configured = normalize_host(panel_settings.get_setting(db, "public_host", ""))
    return configured or request_host(request)


def subscription_url(
    request: Request, db: Optional[Session], token: str, sub_route: str = "/sub"
) -> str:
    """Absolute subscription URL, including PANEL_PATH when configured."""
    return f"{public_base(request, db)}{sub_route}/{token}"
