# PropertySphere – Property Listings, Rental Lifecycle & Facility Management Platform

PropertySphere is a full-stack, multi-service real estate management platform built with **Next.js App Router**, **Express.js + TypeScript + Prisma**, **PostgreSQL**, **Redis + BullMQ**, and a **Python FastAPI** analytics & geospatial microservice.

## Quick Start

### 1. Environment
```bash
cp .env.example .env
```

### 2. Docker Compose (Full Stack)
```bash
docker compose up -d --build
docker compose exec backend npx prisma db push --schema=prisma/schema.prisma
docker compose exec backend npx tsx prisma/seed.ts
```
Open `http://localhost` (Nginx) or `http://localhost:3000` (Frontend), `http://localhost:4000/api/v1/docs` (Swagger), and `http://localhost:8000/analytics/v1/docs` (FastAPI Swagger).

### 3. Synthetic Demo Accounts
All seeded users share the synthetic development password: `PropertySphere@2026!`
- **Admin:** `admin@propertysphere.local`
- **Property Owner:** `owner@propertysphere.local`
- **Broker:** `broker@propertysphere.local`
- **Active Tenant:** `tenant@propertysphere.local`
- **Prospective Tenant:** `prospect@propertysphere.local`
- **Facility Manager:** `facility@propertysphere.local`

## Documentation Index
- [CODEBASE.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/CODEBASE.md)
- [SYSTEM_DESIGN.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/SYSTEM_DESIGN.md)
- [DATABASE_DESIGN.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/DATABASE_DESIGN.md)
- [API_DOCUMENTATION.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/API_DOCUMENTATION.md)
- [DEPLOYMENT_GUIDE.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/DEPLOYMENT_GUIDE.md)
- [SECURITY.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/SECURITY.md)
- [TESTING_GUIDE.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/TESTING_GUIDE.md)
- [INCIDENT_REPORTS.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/INCIDENT_REPORTS.md)
- [ASSESSMENT_TRACKER.md](file:///c:/Users/chinn/Downloads/propertysphere/docs/ASSESSMENT_TRACKER.md)
