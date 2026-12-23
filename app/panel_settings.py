"""Runtime panel settings persisted in the `panel_settings` table.

These are editable from the web UI (GET/POST /settings) and take effect
without a restart. Values are small strings; empty means "automatic".

Keys
----
public_base_url : full origin used in subscription links, e.g.
                  "https://panel.example.com" (empty = derive from request)
public_host     : host used in share links (vless://...@host:port), e.g.
                  "cdn.example.com" or the Cloudflare Worker domain
                  (empty = the Host header of the current request)
telegram_chat_id: owner chat persisted by the Telegram bot (informational)
panel_note      : free-text note shown on the settings page (optional)
"""

from typing import Optional

from sqlalchemy.orm import Session

import app.models as models

#: Known keys and their defaults.
DEFAULTS: dict[str, str] = {
    "public_base_url": "",
    "public_host": "",
    "telegram_chat_id": "",
    "panel_note": "",
    # clean-IP list (one "ip:port | label" per line); empty = shipped defaults
    "clean_ips": "",
}


def get_setting(db: Optional[Session], key: str, default: str = "") -> str:
    """Return a stored setting or `default` when missing/unavailable."""
    if db is None:
        return default
    row = db.get(models.PanelSetting, key)
    if row is None or row.value is None:
        return default
    return row.value


def set_setting(db: Session, key: str, value: str) -> str:
    """Create or update a setting and commit; returns the stored value."""
    value = (value or "").strip()
    row = db.get(models.PanelSetting, key)
    if row is None:
        db.add(models.PanelSetting(key=key, value=value))
    else:
        row.value = value
    db.commit()
    return value


def all_settings(db: Optional[Session]) -> dict[str, str]:
    """All known settings merged over the defaults."""
    data = dict(DEFAULTS)
    if db is None:
        return data
    for row in db.query(models.PanelSetting).all():
        data[row.key] = row.value or ""
    return data
