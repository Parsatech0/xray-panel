"""Client management routes (Phase 3): list / create / edit / delete /
toggle / reset-traffic under a single inbound. Includes share links and
QR codes rendered in the list page.

All state-changing POSTs require a CSRF token; all routes require login.
"""

from fastapi import APIRouter, Depends, Form, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy.orm import Session

import app.validators as validators
from app.clean_ips import load as load_clean_ips
from app.database import get_db
from app.dependencies import get_current_admin
from app.public_urls import share_host
from app.routers import subscription as subscription_router
from app.routers.helpers import check_csrf, csrf_from_session, flash, panel_url, pop_flash
from app.share_links import build_inbound_ss_link, build_share_link, make_qr_svg_data_uri

router = APIRouter()

templates = Jinja2Templates(directory="templates")

#: Bytes in one gibibyte (matches the dashboard/Xray counter convention).
_GIB = 1024 ** 3


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _host_for_links(request: Request, db: Session) -> str:
    """Public-facing host for share links (Settings override, else request)."""
    return share_host(request, db)


def _client_links(request: Request, db: Session, inbound, client) -> dict:
    """Share link, QR and subscription URL for one client."""
    host = _host_for_links(request, db)
    link = build_share_link(inbound, client, host)
    sub_url = subscription_router.subscription_url(request, db, client) if link else None
    return {
        "link": link,
        "qr": make_qr_svg_data_uri(link) if link else None,
        "sub_url": sub_url,
        "sub_qr": make_qr_svg_data_uri(sub_url) if sub_url else None,
    }


def _ip_variant_links(inbound, client, host: str, db: Session, limit: int = 0) -> list[dict]:
    """Links that dial a clean IP but keep the public domain as SNI/Host.

    `limit=0` means every configured clean IP.
    """
    entries = load_clean_ips(db)
    if limit:
        entries = entries[:limit]
    variants: list[dict] = []
    for entry in entries:
        if inbound.protocol == "shadowsocks":
            link = build_inbound_ss_link(inbound, entry["address"], port=entry["port"])
        else:
            link = build_share_link(
                inbound,
                client,
                host,
                address=entry["address"],
                address_port=entry["port"],
            )
        if link:
            variants.append({"ip": entry, "link": link})
    return variants


def _client_defaults(client=None) -> dict:
    s = client if client else None
    return {
        "email": s.email if s else "",
        "uuid": s.uuid if s else "",
        "flow": (s.flow if s else "") or "",
        "total_gb": (s.total_gb if s else 0),
        "expire_at": (s.expire_at.isoformat() if s and s.expire_at else ""),
        "ip_limit": (s.ip_limit if s else 0),
        "enable": bool(s.enable) if s else True,
    }


def _form_to_fields(**kwargs) -> dict:
    """Collect raw form kwargs into the dict shape validators expect."""
    return {
        "email": kwargs.get("email", ""),
        "uuid": kwargs.get("uuid", ""),
        "flow": kwargs.get("flow", ""),
        "total_gb": kwargs.get("total_gb", ""),
        "ip_limit": kwargs.get("ip_limit", ""),
        "expire_at": kwargs.get("expire_at", ""),
        "enable": kwargs.get("enable", ""),
    }


def _client_error_redirect(
    request: Request, inbound_id: int, message: str, *, to_inbounds: bool = False
) -> RedirectResponse:
    """Flash an error and redirect somewhere that will not loop.

    When the inbound itself is missing, going back to its client list would
    redirect again forever, so those callers pass ``to_inbounds=True``.
    """
    flash(request, "error", message)
    target = "/inbounds" if to_inbounds else f"/inbounds/{inbound_id}/clients"
    return RedirectResponse(url=panel_url(target), status_code=status.HTTP_302_FOUND)


def _context(request: Request, admin, inbound, extra: dict, db: Session | None = None) -> dict:
    flash_kind, flash_message = pop_flash(request)
    host = _host_for_links(request, db) if db is not None else request.headers.get("host", "")
    ctx = {
        "request": request,
        "admin": admin,
        "inbound": inbound,
        "flash_kind": flash_kind,
        "flash_message": flash_message,
        "csrf_token": csrf_from_session(request),
        "ss_link": build_inbound_ss_link(inbound, host),
        "supported_protocols": validators.SUPPORTED_PROTOCOLS,
        "vless_flows": ["", "xtls-rprx-vision"],
    }
    ctx.update(extra)
    return ctx


# ---------------------------------------------------------------------------
# List (with share links + QR)
# ---------------------------------------------------------------------------

@router.get("/inbounds/{inbound_id}/clients", response_class=HTMLResponse)
def clients_list(
    request: Request,
    inbound_id: int,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    import app.crud as crud

    inbound = crud.get_inbound(db, inbound_id)
    if not inbound:
        return _client_error_redirect(request, inbound_id, "اینباند یافت نشد.", to_inbounds=True)

    rows = []
    for client in crud.list_clients(db, inbound_id):
        rows.append({"client": client, **_client_links(request, db, inbound, client)})

    return templates.TemplateResponse(
        "clients/list.html",
        _context(request, admin, inbound, {"rows": rows}, db=db),
    )


# ---------------------------------------------------------------------------
# Create
# ---------------------------------------------------------------------------

@router.get("/inbounds/{inbound_id}/clients/new", response_class=HTMLResponse)
def client_form_new(
    request: Request,
    inbound_id: int,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    import app.crud as crud

    inbound = crud.get_inbound(db, inbound_id)
    if not inbound:
        return _client_error_redirect(request, inbound_id, "اینباند یافت نشد.", to_inbounds=True)
    return templates.TemplateResponse(
        "clients/form.html",
        _context(request, admin, inbound, {
            "mode": "new", "client": None, "fields": _client_defaults(None), "errors": [],
        }, db=db),
    )


@router.post("/inbounds/{inbound_id}/clients")
def client_create(
    request: Request,
    inbound_id: int,
    db: Session = Depends(get_db),
    email: str = Form(""),
    uuid: str = Form(""),
    flow: str = Form(""),
    total_gb: str = Form("0"),
    ip_limit: str = Form("0"),
    expire_at: str = Form(""),
    enable: str = Form(""),
    csrf_token: str = Form(None),
):
    return _client_write(
        request, db, inbound_id, None,
        email=email, uuid=uuid, flow=flow, total_gb=total_gb,
        ip_limit=ip_limit, expire_at=expire_at, enable=enable, csrf_token=csrf_token,
    )


# ---------------------------------------------------------------------------
# Detail / view page (share link, QR, usage, limits)
# ---------------------------------------------------------------------------

@router.get("/inbounds/{inbound_id}/clients/{client_id}", response_class=HTMLResponse)
def client_view(
    request: Request,
    inbound_id: int,
    client_id: int,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    import app.crud as crud

    inbound = crud.get_inbound(db, inbound_id)
    if not inbound:
        return _client_error_redirect(request, inbound_id, "اینباند یافت نشد.", to_inbounds=True)
    client = crud.get_client(db, inbound_id, client_id)
    if not client:
        return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")

    used_gb = (client.used_download_bytes + client.used_upload_bytes) / _GIB
    used_percent = 0
    if client.total_gb and client.total_gb > 0:
        used_percent = min(100, round(used_gb / client.total_gb * 100, 1))

    extra = _client_links(request, db, inbound, client)
    extra.update({
        "client": client,
        "used_gb": round(used_gb, 2),
        "used_percent": used_percent,
        "ip_links": _ip_variant_links(
            inbound, client, _host_for_links(request, db), db
        ),
    })
    return templates.TemplateResponse(
        "clients/view.html",
        _context(request, admin, inbound, extra, db=db),
    )


# ---------------------------------------------------------------------------
# Edit / update
# ---------------------------------------------------------------------------

@router.get("/inbounds/{inbound_id}/clients/{client_id}/edit", response_class=HTMLResponse)
def client_form_edit(
    request: Request,
    inbound_id: int,
    client_id: int,
    admin=Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    import app.crud as crud

    inbound = crud.get_inbound(db, inbound_id)
    if not inbound:
        return _client_error_redirect(request, inbound_id, "اینباند یافت نشد.", to_inbounds=True)
    client = crud.get_client(db, inbound_id, client_id)
    if not client:
        return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")
    return templates.TemplateResponse(
        "clients/form.html",
        _context(request, admin, inbound, {
            "mode": "edit", "client": client, "fields": _client_defaults(client), "errors": [],
        }, db=db),
    )


@router.post("/inbounds/{inbound_id}/clients/{client_id}")
def client_update(
    request: Request,
    inbound_id: int,
    client_id: int,
    db: Session = Depends(get_db),
    email: str = Form(""),
    uuid: str = Form(""),
    flow: str = Form(""),
    total_gb: str = Form("0"),
    ip_limit: str = Form("0"),
    expire_at: str = Form(""),
    enable: str = Form(""),
    csrf_token: str = Form(None),
):
    return _client_write(
        request, db, inbound_id, client_id,
        email=email, uuid=uuid, flow=flow, total_gb=total_gb,
        ip_limit=ip_limit, expire_at=expire_at, enable=enable, csrf_token=csrf_token,
    )


def _client_write(request: Request, db: Session, inbound_id: int, client_id, **kwargs):
    """Shared create/update logic (kwargs are raw form fields)."""
    import app.crud as crud

    if not check_csrf(request, kwargs.get("csrf_token")):
        return _client_error_redirect(request, inbound_id, "خطای CSRF — درخواست غیرمجاز است.")

    inbound = crud.get_inbound(db, inbound_id)
    if not inbound:
        return _client_error_redirect(request, inbound_id, "اینباند یافت نشد.", to_inbounds=True)

    form = _form_to_fields(**kwargs)
    clean, codes = validators.validate_client(form, inbound.protocol)

    # Unique email panel-wide (only when the rest of the form is sane).
    # Xray stats counters key on email alone, so duplicates across inbounds
    # would mix two users' traffic into one counter.
    if clean and "ERR_EMAIL" not in codes:
        existing = crud.get_client_by_email(db, clean["email"])
        dup_here = existing and (client_id is None or existing.id != client_id)
        if dup_here:
            codes.append("ERR_EMAIL_DUP")

    if codes:
        errors = [validators.error_message(c) for c in codes]
        client = crud.get_client(db, inbound_id, client_id) if client_id else None
        fields = _client_defaults(client)
        fields.update({k: v for k, v in form.items() if k in fields})
        if fields.get("expire_at") and hasattr(fields["expire_at"], "isoformat"):
            fields["expire_at"] = fields["expire_at"].isoformat()
        return templates.TemplateResponse(
            "clients/form.html",
            _context(request, None, inbound, {
                "mode": "edit" if client else "new",
                "client": client, "fields": fields, "errors": errors,
            }, db=db),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    clean["enable"] = bool(kwargs.get("enable"))
    if kwargs.get("total_gb") in (None, ""):
        clean["total_gb"] = 0.0

    if client_id is None:
        crud.create_client(db, inbound, clean)
        flash(request, "success", "کاربر جدید ایجاد شد. برای اعمال تغییرات، «اعمال کانفیگ» را در صفحه اینباند‌ها بزنید.")
    else:
        client = crud.get_client(db, inbound_id, client_id)
        if not client:
            return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")
        crud.update_client(db, client, clean)
        flash(request, "success", "کاربر ویرایش شد. برای اعمال تغییرات، «اعمال کانفیگ» را در صفحه اینباند‌ها بزنید.")

    return RedirectResponse(
        url=panel_url(f"/inbounds/{inbound_id}/clients"), status_code=status.HTTP_302_FOUND
    )


# ---------------------------------------------------------------------------
# Toggle / reset traffic / delete
# ---------------------------------------------------------------------------

@router.post("/inbounds/{inbound_id}/clients/{client_id}/toggle")
def client_toggle(
    request: Request,
    inbound_id: int,
    client_id: int,
    db: Session = Depends(get_db),
    csrf_token: str = Form(None),
):
    import app.crud as crud

    if not check_csrf(request, csrf_token):
        return _client_error_redirect(request, inbound_id, "خطای CSRF — درخواست غیرمجاز است.")
    client = crud.get_client(db, inbound_id, client_id)
    if not client:
        return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")
    crud.toggle_client(db, client)
    state = "فعال" if client.enable else "غیرفعال"
    flash(request, "success", f"کاربر «{client.email}» {state} شد.")
    return RedirectResponse(
        url=panel_url(f"/inbounds/{inbound_id}/clients"), status_code=status.HTTP_302_FOUND
    )


@router.post("/inbounds/{inbound_id}/clients/{client_id}/reset-traffic")
def client_reset_traffic(
    request: Request,
    inbound_id: int,
    client_id: int,
    db: Session = Depends(get_db),
    csrf_token: str = Form(None),
):
    import app.crud as crud

    if not check_csrf(request, csrf_token):
        return _client_error_redirect(request, inbound_id, "خطای CSRF — درخواست غیرمجاز است.")
    client = crud.get_client(db, inbound_id, client_id)
    if not client:
        return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")
    crud.reset_client_traffic(db, client)
    flash(request, "success", f"ترافیک کاربر «{client.email}» صفر شد.")
    return RedirectResponse(
        url=panel_url(f"/inbounds/{inbound_id}/clients"), status_code=status.HTTP_302_FOUND
    )


@router.post("/inbounds/{inbound_id}/clients/{client_id}/delete")
def client_delete(
    request: Request,
    inbound_id: int,
    client_id: int,
    db: Session = Depends(get_db),
    csrf_token: str = Form(None),
):
    import app.crud as crud

    if not check_csrf(request, csrf_token):
        return _client_error_redirect(request, inbound_id, "خطای CSRF — درخواست غیرمجاز است.")
    client = crud.get_client(db, inbound_id, client_id)
    if not client:
        return _client_error_redirect(request, inbound_id, "کاربر یافت نشد.")
    crud.delete_client(db, client)
    flash(request, "success", f"کاربر «{client.email}» حذف شد.")
    return RedirectResponse(
        url=panel_url(f"/inbounds/{inbound_id}/clients"), status_code=status.HTTP_302_FOUND
    )
