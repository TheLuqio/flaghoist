# Builds the SDK and the dashboard
FROM node:22-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY sdk/package.json sdk/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY sdk sdk
COPY web web
RUN npm run build

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 STATIC_DIR=/app/static
WORKDIR /app
COPY server/pyproject.toml server/alembic.ini ./
COPY server/flaghoist flaghoist
COPY server/migrations migrations
RUN pip install --no-cache-dir -e .
COPY --from=web /app/web/dist static
RUN useradd --no-create-home flaghoist
USER flaghoist
EXPOSE 8000
# One process on purpose: live updates are passed on in memory.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn flaghoist.main:app --host 0.0.0.0 --port ${PORT:-8000} --timeout-graceful-shutdown 5"]
