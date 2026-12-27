FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# nginx terminates the container hop, curling is used for readiness checks.
RUN apt-get update \
 && apt-get install -y --no-install-recommends nginx curl ca-certificates unzip \
 && rm -rf /var/lib/apt/lists/*

# Xray-core (Linux 64-bit). Keep this version in sync with the panel config generator.
ARG XRAY_VERSION=v26.12.22
RUN curl -fsSL -o /tmp/xray.zip \
      "https://github.com/XTLS/Xray-core/releases/download/${XRAY_VERSION}/Xray-linux-64.zip" \
 && unzip -o /tmp/xray.zip xray -d /usr/local/bin/ \
 && chmod +x /usr/local/bin/xray \
 && rm -f /tmp/xray.zip

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY templates ./templates
COPY static ./static
COPY run.py ./
COPY deploy/render ./deploy/render

RUN cp /app/deploy/render/systemctl /usr/local/bin/systemctl \
 && chmod +x /usr/local/bin/systemctl /app/deploy/render/entrypoint.sh \
 && mkdir -p /data /usr/local/etc/xray /var/log/xray /run \
 && rm -f /etc/nginx/sites-enabled/default

ENV PYTHONPATH=/app \
    DATABASE_URL=sqlite:////data/xray_panel.db \
    XRAY_BIN_PATH=/usr/local/bin/xray \
    XRAY_CONFIG_PATH=/usr/local/etc/xray/config.json \
    XRAY_STATS_ENABLED=true \
    XRAY_API_HOST=127.0.0.1 \
    XRAY_API_PORT=23231 \
    PANEL_HOST=127.0.0.1 \
    PANEL_PORT=8000 \
    PUBLIC_TLS=true \
    DISABLE_CLEAN_IPS=true

EXPOSE 10000
CMD ["/app/deploy/render/entrypoint.sh"]
