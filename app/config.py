"""Application configuration loaded from environment variables."""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Security
    SECRET_KEY: str = "dev-secret-change-me"

    # Panel
    PANEL_HOST: str = "127.0.0.1"
    PANEL_PORT: int = 8080
    PANEL_PATH: str = "/"
    # Auto-reload is handy for development; keep it off in production.
    PANEL_RELOAD: bool = False

    # Default admin (only used on first bootstrap if no admin exists)
    DEFAULT_ADMIN_USERNAME: str = "admin"
    DEFAULT_ADMIN_PASSWORD: str | None = None

    # Database
    DATABASE_URL: str = "sqlite:///./xray_panel.db"

    # Xray
    XRAY_BIN_PATH: str = "/usr/local/bin/xray"   # used to validate configs
    XRAY_CONFIG_PATH: str = "/usr/local/etc/xray/config.json"
    # systemd unit driving xray on the server (Phase 5: start/stop/restart)
    XRAY_SERVICE_NAME: str = "xray"
    # When the panel service runs as an unprivileged user (deploy/bootstrap.sh),
    # call systemctl through a narrowly-scoped passwordless sudo rule.
    XRAY_SYSTEMCTL_SUDO: bool = False

    # Xray stats API (Phase 4): clients traffic counters + auto-disable.
    XRAY_STATS_ENABLED: bool = True
    XRAY_API_HOST: str = "127.0.0.1"
    XRAY_API_PORT: int = 23231

    # Reverse-proxy deployments (Render, containers behind nginx): the public
    # entry point terminates TLS and forwards plain HTTP/WebSocket to Xray.
    # When enabled, share links advertise TLS for inbounds whose Xray security
    # is "none" so clients connect through the HTTPS proxy.
    PUBLIC_TLS: bool = False
    # Optional public port advertised in share links when a TLS proxy (nginx
    # on 443) forwards /ws to Xray on a different loopback port. 0 = use the
    # inbound's own port.
    PUBLIC_PORT: int = 0

    # Hide the Cloudflare-anycast clean-IP alternatives on non-Cloudflare hosts
    # (they would not route to this deployment).
    DISABLE_CLEAN_IPS: bool = False

    # Optional background traffic sweep; 0 disables the loop (manual refresh only).
    MONITOR_INTERVAL_SECONDS: int = 0

    # Telegram bot (Phase 6, optional): CLI-run via `python -m app.telegram_bot`.
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_CHAT_ID: str = ""

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


settings = Settings()
