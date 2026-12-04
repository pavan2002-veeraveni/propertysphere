# PropertySphere – Deployment Guide

## 1. Prerequisites
- Node.js 22+ & npm 10+
- Python 3.13+
- PostgreSQL 16+ (with `btree_gist` extension)
- Redis 7+
- Docker & Docker Compose v2 (for containerized deployment)

---

## 2. Local Development Setup

1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Install Node workspace dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client, apply schema & constraints, and seed synthetic data:
   ```bash
   npm run prisma:generate
   npx prisma db push --schema=apps/backend/prisma/schema.prisma
   psql "$DATABASE_URL" -f database/schemas/001_constraints_and_indexes.sql
   npm run prisma:seed
   ```
4. Setup Python FastAPI service:
   ```bash
   cd apps/analytics-service
   python -m venv .venv
   source .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
5. Start Express Backend, BullMQ Worker, and Next.js Frontend:
   ```bash
   npm run dev:backend
   npm run dev:worker
   npm run dev:frontend
   ```

---

## 3. Docker Compose Stack

### Start all services
```bash
docker compose up -d --build
```
### Apply Prisma schema & seed inside container
```bash
docker compose exec backend npx prisma db push --schema=prisma/schema.prisma
docker compose exec backend npx tsx prisma/seed.ts
```
### Inspect logs & health
```bash
docker compose ps
docker compose logs -f backend worker analytics-service
```
### Stop or rebuild
```bash
docker compose down
docker compose up -d --build --force-recreate
```

---

## 4. Production Hardening & HTTPS
- **Private Database & Redis:** Only `nginx` publishes ports `80`/`443`; `postgres`, `redis`, `backend`, `worker`, `analytics-service`, and `frontend` communicate solely on the internal `ps_internal` Docker network.
- **TLS / HTTPS:** Mount Let's Encrypt or enterprise certificates (`fullchain.pem`, `privkey.pem`) under `infrastructure/nginx/certs/` and enable the HTTPS `443` server block in `infrastructure/nginx/nginx.conf`.
- **Backups:** Schedule `infrastructure/scripts/backup-db.sh` via cron/GitHub Runner and verify restoration periodically using `infrastructure/scripts/restore-db.sh`.
- **Environment Separation:** GitHub Actions `deploy.yml` separates `staging` and `production` environments, runs migration checks before traffic cutover, and tags releases (`v*`) for rapid rollback.

---

## 5. Vercel Services Deployment (Live Cloud Hosting)

PropertySphere is configured in [vercel.json](../vercel.json) using **Vercel Services (Beta)** so all three services deploy together behind one origin:

- `frontend`: Next.js App Router (`apps/frontend`), handling `/(.*)`
- `backend`: Express + Prisma API (`apps/backend`), handling `/api/v1` and `/api/v1/(.*)` with a private Vercel service binding (`ANALYTICS_SERVICE_URL`) to `analytics`
- `analytics`: Python 3.12 FastAPI service (`apps/analytics-service`), handling `/analytics/v1` and `/analytics/v1/(.*)`
- **Database:** Managed Neon Postgres (`propertysphere-db`, `free_v3`) provisioned via Vercel Marketplace (`DATABASE_URL` / `DATABASE_URL_UNPOOLED`), migrated with `prisma migrate deploy` and seeded via `prisma/seed.ts`.
- **Serverless Runtime Notes:** Local file storage falls back to `/tmp/propertysphere-storage` when `VERCEL=1`, and Redis/BullMQ gracefully degrades (`"redis": "degraded"`) unless a managed `REDIS_URL` is provided.
- **Live Production URL:** `https://propertysphere-nine.vercel.app`
