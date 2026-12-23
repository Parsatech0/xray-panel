"""Clean-IP management: list, add, delete, reset, latency check.

The panel keeps a small list of Cloudflare anycast (or custom) IPs and uses
them to build alternative share links, so clients can dial the same Worker
through an address that is reachable on their network.
"""

import asyncio
import contextlib
import time

from fastapi import APIRouter, Depends, Form, Request, status
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy.orm import Session

import app.clean_ips as clean_ips
from app.database import get_db
from app.dependencies import get_current_admin
from app.routers.helpers import check_csrf, csrf_from_session, flash, panel_url, pop_flash

router = APIRouter()

templates = Jinja2Templates(directory="templates")

#: TCP connect timeout for the latency button (seconds).
PING_TIMEOUT = 2.5


@router.get("/ips", response_class=HTMLResponse)
def ips_page(
    request: Request,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    entries = clean_ips.load(db)
    flash_kind, flash_message = pop_flash(request)
    return templates.TemplateResponse(
        "ips.html",
        {
            "request": request,
            "admin": admin,
            "entries": entries,
            "max_entries": clean_ips.MAX_ENTRIES,
            "default_port": clean_ips.DEFAULT_PORT,
            "flash_kind": flash_kind,
            "flash_message": flash_message,
            "csrf_token": csrf_from_session(request),
        },
    )


@router.post("/ips/add")
def ips_add(
    request: Request,
    db: Session = Depends(get_db),
    admin=Depends(get_current_admin),
    address: str = Form(""),
    port: str = Form(str(clean_ips.DEFAULT_PORT)),
    label: str = Form(""),
    csrf_token: str = Form(None),
):
    if not check_csrf(request, csrf_token):
        flash(request, "error", "خطای CSRF — درخواست غیرمجاز است.")
        return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)

    entry, error = clean_ips.add(db, address, port, label)
    if error:
        flash(request, "error", error)
    else:
        flash(
            request,
            "success",
            f"آی‌پی {entry['key']} به فهرست اتصال اضافه شد.",
        )
    return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)


@router.post("/ips/delete")
def ips_delete(
    request: Request,
    db: Session = Depends(get_db),
    admin=Depends(get_current_admin),
    key: str = Form(""),
    csrf_token: str = Form(None),
):
    if not check_csrf(request, csrf_token):
        flash(request, "error", "خطای CSRF — درخواست غیرمجاز است.")
        return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)

    if clean_ips.remove(db, key):
        flash(request, "success", "آی‌پی از فهرست حذف شد.")
    else:
        flash(request, "error", "چنین آی‌پی‌ای در فهرست نیست.")
    return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)


@router.post("/ips/reset")
def ips_reset(
    request: Request,
    db: Session = Depends(get_db),
    admin=Depends(get_current_admin),
    csrf_token: str = Form(None),
):
    if not check_csrf(request, csrf_token):
        flash(request, "error", "خطای CSRF — درخواست غیرمجاز است.")
        return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)

    clean_ips.reset(db)
    flash(request, "success", "فهرست به آی‌پی‌های پیش‌فرض برگشت.")
    return RedirectResponse(url=panel_url("/ips"), status_code=status.HTTP_302_FOUND)


async def _probe(address: str, port: int) -> dict:
    """TCP connect timing (ms) — good enough to rank clean IPs."""
    started = time.perf_counter()
    try:
        _reader, writer = await asyncio.wait_for(
            asyncio.open_connection(address, port), timeout=PING_TIMEOUT
        )
    except (OSError, asyncio.TimeoutError):
        return {"ok": False, "ms": None}
    elapsed = int((time.perf_counter() - started) * 1000)
    writer.close()
    with contextlib.suppress(Exception):
        await writer.wait_closed()
    return {"ok": True, "ms": elapsed}


@router.get("/ips/ping")
async def ips_ping(
    request: Request,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    entries = clean_ips.load(db)
    results = await asyncio.gather(
        *(_probe(entry["address"], entry["port"]) for entry in entries)
    )
    return JSONResponse(
        {"results": {entry["key"]: result for entry, result in zip(entries, results)}},
        headers={"cache-control": "no-store"},
    )
