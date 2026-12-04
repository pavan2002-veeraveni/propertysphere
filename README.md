# PropertySphere – Property Listings, Rental Lifecycle & Facility Management Platform

PropertySphere is a full-stack, multi-service real estate management platform built with **Next.js App Router (TypeScript + Tailwind CSS + TanStack Query + React Hook Form + Zod + Recharts + Leaflet)**, **Express.js + TypeScript + Prisma ORM**, **PostgreSQL**, **Redis + BullMQ**, and an independent **Python 3 + FastAPI** analytics & geospatial microservice.

---

## Prerequisites
- **Node.js** `22+` and **npm** `10+`
- **Python** `3.13+`
- **PostgreSQL** `16+` (with `btree_gist` extension)
- **Redis** `7+` (optional for local dev; required for live BullMQ background worker queues)
- **Docker & Docker Compose v2** (for containerized execution)

---

## Environment Setup
```bash
cp .env.example .env
```
Update `DATABASE_URL`, `REDIS_URL`, and JWT/webhook secrets in `.env` as needed. Never commit `.env` or real credentials.

---

## Database Migrations & Synthetic Seed
```bash
npm install
npm run prisma:generate
npx prisma migrate deploy --schema=apps/backend/prisma/schema.prisma
npm run prisma:seed
```
PostgreSQL migrations automatically install `btree_gist`, create the `no_overlapping_active_leases` exclusion constraint, create `uniq_active_application_per_unit_applicant`, and install `haversine_km`.

### Synthetic Seed Accounts
All seeded users share the synthetic development password: `PropertySphere@2026!`
- **Admin:** `admin@propertysphere.local`
- **Property Owner:** `owner@propertysphere.local`
- **Broker:** `broker@propertysphere.local`
- **Active Tenant:** `tenant@propertysphere.local`
- **Prospective Tenant:** `prospect@propertysphere.local`
- **Facility Manager:** `facility@propertysphere.local`

---

## Local Run Commands
Start each service in separate terminals (or use Docker Compose below):
```bash
# 1. Python FastAPI Analytics Service (:8000)
cd apps/analytics-service
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 2. Express Core API (:4000) & BullMQ Worker
npm run dev:backend
npm run dev:worker

# 3. Next.js App Router Frontend (:3000)
npm run dev:frontend
```
Open:
- Frontend UI: `http://localhost:3000`
- Backend Swagger Docs: `http://localhost:4000/api/v1/docs`
- FastAPI Analytics Docs: `http://localhost:8000/analytics/v1/docs`

---

## Docker Compose Deployment
```bash
docker compose up -d --build
docker compose exec backend npx prisma migrate deploy --schema=prisma/schema.prisma
docker compose exec backend npx tsx prisma/seed.ts
```
Reverse proxy runs at `http://localhost` (port `80`, TLS `443` configurable in `infrastructure/nginx/nginx.conf`).

---

## Automated Tests & Quality Checks
```bash
# Lint & Typecheck
npm run lint
npm run typecheck

# Backend Unit, API & Live DB Tests (set RUN_LIVE_DB_TESTS=true with PostgreSQL running)
npm run test:backend

# Frontend Component Tests & Playwright Chrome E2E
npm run test:frontend
npm --workspace=apps/frontend run test:e2e

# Python FastAPI Analytics & Geospatial Tests
cd apps/analytics-service && pytest -v
```

---

## Sandbox / Mock Integrations & Known Limitations
- **Sandbox/Mock Adapters (Non-Production):** Payment gateway (`PAYMENT_PROVIDER=sandbox`), E-Signature (`ESIGN_PROVIDER=sandbox`), Maps geocoding (`MAPS_PROVIDER=mock`), Email (`EMAIL_PROVIDER=mock`), SMS (`SMS_PROVIDER=mock`), and local disk storage (`STORAGE_PROVIDER=local`) are explicitly sandbox/mock implementations for safe development and testing. No real payments or legally binding signatures are executed.
- **Known Infrastructure Limitations:** On environments without a local Redis daemon, BullMQ gracefully degrades to inline notification persistence and `background_job_logs` tracking. Cloud VM/DNS/HTTPS production hosting is documented in `docs/DEPLOYMENT_GUIDE.md` and `infrastructure/nginx/nginx.conf`.

---

## Documentation Index
- [CODEBASE.md](docs/CODEBASE.md)
- [SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md)
- [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)
- [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md)
- [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)
- [SECURITY.md](docs/SECURITY.md)
- [TESTING_GUIDE.md](docs/TESTING_GUIDE.md)
- [INCIDENT_REPORTS.md](docs/INCIDENT_REPORTS.md)
- [INTEGRATION_TEST_REPORT.md](docs/INTEGRATION_TEST_REPORT.md)
- [FINAL_ASSESSMENT_REPORT.md](docs/FINAL_ASSESSMENT_REPORT.md)
- [ASSESSMENT_TRACKER.md](docs/ASSESSMENT_TRACKER.md)
- [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
- [Analytics Service README](apps/analytics-service/README.md)
