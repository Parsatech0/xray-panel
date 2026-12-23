"""Run the panel with uvicorn."""

import uvicorn

from app.config import settings


def main():
    uvicorn.run(
        "app.main:app",
        host=settings.PANEL_HOST,
        port=settings.PANEL_PORT,
        reload=settings.PANEL_RELOAD,
    )


if __name__ == "__main__":
    main()
