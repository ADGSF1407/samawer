# syntax=docker/dockerfile:1

FROM node:22-alpine AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS api
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SAMAWER_DIST=/app/frontend/dist \
    SAMAWER_DATABASE=/data/samawer.db
WORKDIR /app
COPY backend/pyproject.toml backend/README.md ./
COPY backend/samawer ./samawer
RUN pip install --no-cache-dir ".[server]"
COPY --from=web /app/frontend/dist ./frontend/dist
RUN mkdir -p /data
EXPOSE 8000
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "4", "samawer:create_app()"]
