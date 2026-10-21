FROM python:3.12-slim AS python-base
WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

FROM python-base AS catalog
COPY backend/app ./backend/app
COPY scripts/export_game_modes.py ./scripts/export_game_modes.py
RUN python scripts/export_game_modes.py > /catalog.json

FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY --from=catalog /catalog.json /catalog.json
ARG PUBLIC_SITE_URL
ARG SEO_BUILD_MODE=production
ENV PIKSY_CATALOG_FILE=/catalog.json
RUN if [ "$SEO_BUILD_MODE" = "local" ]; then npm run build:local; \
    elif [ "$SEO_BUILD_MODE" = "production" ]; then npm run build; \
    else echo "Invalid SEO_BUILD_MODE" >&2; exit 1; fi

FROM python-base
WORKDIR /app
COPY backend/app ./backend/app
COPY --from=frontend /build/dist ./frontend/dist
ENV PYTHONPATH=/app/backend
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
