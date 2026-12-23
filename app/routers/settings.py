"""Panel settings page (public URLs, Telegram owner, info).

GET  /settings  -> form with the editable runtime settings
POST /settings  -> validate + persist, then flash a Persian message

Only runtime settings live here; secrets such as SECRET_KEY, the Telegram
bot token and Xray paths stay in `.env` and are shown read-only for
reference.
"""

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Form, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy.orm import Session

import app.panel_settings as panel_settings
from app.config import settings
from app.database import get_db
from app.dependencies import get_current_admin
from app.routers.helpers import check_csrf, csrf_from_session, flash, panel_url, pop_flash

router = APIRouter()

templates = Jinja2Templates(directory="templates")


@router.get("/settings", response_class=HTMLResponse)
def settings_page(
    request: Request,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    values = panel_settings.all_settings(db)
    flash_kind, flash_message = pop_flash(request)
    return templates.TemplateResponse(
        "settings.html",
        {
            "request": request,
            "admin": admin,
            "values": values,
            "flash_kind": flash_kind,
            "flash_message": flash_message,
            "csrf_token": csrf_from_session(request),
            "panel_path": settings.PANEL_PATH,
            "database_url": settings.DATABASE_URL,
            "config_path": str(settings.XRAY_CONFIG_PATH),
            "xray_service": settings.XRAY_SERVICE_NAME,
            "stats_enabled": settings.XRAY_STATS_ENABLED,
            "api_address": f"{settings.XRAY_API_HOST}:{settings.XRAY_API_PORT}",
            "monitor_interval": settings.MONITOR_INTERVAL_SECONDS,
        },
    )


def _clean_public_base_url(raw: str) -> tuple[str, str]:
    """Validate the subscription base URL; returns (value, error)."""
    value = (raw or "").strip().rstrip("/")
    if not value:
        return "", ""
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return value, "آدرس پایه باید با http:// یا https:// شروع شود (مثلاً https://panel.example.com)."
    if parts.query or parts.fragment:
        return value, "آدرس پایه نباید query یا # داشته باشد."
    return value, ""


def _clean_public_host(raw: str) -> tuple[str, str]:
    """Validate the share-link host; accepts host or host:port."""
    value = (raw or "").strip().rstrip("/")
    if not value:
        return "", ""
    if "://" in value or "/" in value:
        return value, "دامنه اشتراک فقط host است؛ بدون http:// و بدون / (مثلاً cdn.example.com)."
    if " " in value:
        return value, "دامنه اشتراک نباید فاصله داشته باشد."
    return value, ""


@router.post("/settings")
def settings_save(
    request: Request,
    db: Session = Depends(get_db),
    admin=Depends(get_current_admin),
    public_base_url: str = Form(""),
    public_host: str = Form(""),
    telegram_chat_id: str = Form(""),
    panel_note: str = Form(""),
    csrf_token: str = Form(None),
):
    if not check_csrf(request, csrf_token):
        flash(request, "error", "خطای CSRF — درخواست غیرمجاز است.")
        return RedirectResponse(url=panel_url("/settings"), status_code=status.HTTP_302_FOUND)

    base_url, base_error = _clean_public_base_url(public_base_url)
    host, host_error = _clean_public_host(public_host)
    chat = (telegram_chat_id or "").strip()
    note = (panel_note or "").strip()[:500]

    errors = [e for e in (base_error, host_error) if e]
    if chat and not chat.lstrip("-").isdigit():
        errors.append("شناسه چت تلگرام باید عددی باشد (مثلاً 123456789 یا -1001234567890).")

    if errors:
        flash(request, "error", " ".join(errors))
        return RedirectResponse(url=panel_url("/settings"), status_code=status.HTTP_302_FOUND)

    panel_settings.set_setting(db, "public_base_url", base_url)
    panel_settings.set_setting(db, "public_host", host)
    panel_settings.set_setting(db, "telegram_chat_id", chat)
    panel_settings.set_setting(db, "panel_note", note)

    flash(request, "success", "تنظیمات ذخیره شد. لینک‌های اشتراک و کانفیگ از این به بعد با مقادیر جدید ساخته می‌شوند.")
    return RedirectResponse(url=panel_url("/settings"), status_code=status.HTTP_302_FOUND)
