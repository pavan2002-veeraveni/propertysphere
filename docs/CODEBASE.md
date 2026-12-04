# PropertySphere – Codebase Analysis & Architecture Overview

## 1. Existing Workspace Inspection

**Repository State (Initial Inspection – 2026-12-04):**
- Workspace path: `c:\Users\chinn\Downloads\propertysphere`
- Initial files present: `.vscode/settings.json` only (excluding VCS/OS metadata).
- Existing frontend, backend, database schemas, migrations, API endpoints, and tests: **None** (greenfield repository).
- Local toolchain detected:
  - Node.js `v24.13.0`, npm `11.6.2`, pnpm
  - Python `3.13.15`, `uv`
  - Git `git.exe`
  - PostgreSQL installation directory present at `C:\Program Files\PostgreSQL` (versions 18, 19).

### Assessment Gap Summary (Initial)
Because the repository started greenfield, all 15 assessments (`Assessment 01` through `Assessment 15`) are initially `NOT_STARTED` and require full end-to-end architecture, implementation, containerization, documentation, CI/CD, and verification.

---

## 2. Target Monorepo Folder Structure

```text
PropertySphere/
├── apps/
│   ├── frontend/                 # Next.js App Router + TypeScript + Tailwind + Shadcn UI
│   ├── backend/                  # Express.js + TypeScript + Prisma ORM + BullMQ
│   └── analytics-service/        # Python 3 + FastAPI + Pydantic + SQLAlchemy
├── database/
│   ├── schemas/                  # Raw SQL DDL / exclusion constraints / PostGIS helpers
│   ├── seeds/                    # Synthetic seed SQL / documentation
│   ├── documentation/            # Schema notes & ER exports
│   └── backups/                  # Backup/restore scripts
├── infrastructure/
│   ├── docker/                   # Dockerfiles & service configs
│   ├── nginx/                    # Reverse proxy & TLS configs
│   └── scripts/                  # Local dev, migration, and backup scripts
├── docs/                         # Architecture, DB, API, Security, Testing, Tracker docs
├── postman/                      # PropertySphere.postman_collection.json
├── .github/workflows/            # CI and Deploy GitHub Actions workflows
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

---

## 3. Service Responsibilities

### 3.1 Frontend (`apps/frontend`)
- **Framework:** Next.js App Router (React 19 / TypeScript), Tailwind CSS, Shadcn-style accessible UI primitives, Lucide React icons.
- **Data & Forms:** TanStack Query for server-state caching & mutations, React Hook Form + Zod for client-side validation (mirrored by server-side Zod schemas), Recharts for analytics charts, Leaflet (`react-leaflet`) for interactive property maps.
- **Portals & Routes:**
  - `(public)`: Home, Property Search & Map, Listing Details (`/listings`, `/properties/[id]`)
  - `(auth)`: Login, Register, Forgot/Reset Password
  - `/owner`: Owner Dashboard, Properties, Units, Listings, Inquiries, Visits, Applications, Leases, Rent, Deposits, Maintenance, Documents, Analytics
  - `/broker`: Broker CRM, Assigned Properties, Leads/Inquiries, Visits, Applications, Commissions
  - `/tenant`: Tenant Dashboard, Saved Properties, Visits, Applications, Leases, Rent Schedule, Payments, Deposits, Maintenance, Documents, Notifications
  - `/facility`: Facility Manager Dashboard, Work Assignment, Priority & Status Updates, Maintenance Costs
  - `/admin`: Platform Overview, Users & Roles, Property/Listing Moderation, Lease/Payment/Maintenance Monitoring, Audit Logs, Incident/System Analytics

### 3.2 Core Backend (`apps/backend`)
- **Framework:** Express.js + TypeScript, layered architecture: `routes -> controllers -> services -> repositories -> Prisma / PostgreSQL`.
- **API Prefix:** `/api/v1` with Swagger/OpenAPI spec served at `/api/v1/docs`.
- **Auth & Security:** JWT access tokens (short-lived) + rotating opaque/hashed refresh tokens stored in `refresh_tokens`, Argon2id/bcrypt password hashing, RBAC + resource-level ownership/lease/assignment checks, Helmet, CORS allowlist, express-rate-limit, request IDs (`X-Request-Id`), structured Pino/JSON logging with sensitive field redaction, and audit logging.
- **Background Processing (`src/jobs`):** Redis + BullMQ queues for reminders, notifications, document processing, and analytics sync with exponential backoff, idempotency keys, and Dead-Letter Queue (DLQ) tracking in `background_job_logs`.
- **Integrations (`src/integrations`):** Adapter interfaces with sandbox/mock implementations for Maps/Geolocation, Object Storage, E-Signature Sandbox, Payment Sandbox (with HMAC webhook signature verification), Email, and SMS.

### 3.3 Python Analytics & Geospatial Service (`apps/analytics-service`)
- **Framework:** FastAPI + Pydantic v2 + SQLAlchemy (read-only / controlled analytics queries against PostgreSQL) + Pytest + HTTPX.
- **API Prefix:** `/analytics/v1`.
- **Responsibilities:**
  - Occupancy rate, rental yield, monthly/annual income, outstanding rent, arrears aging, maintenance cost ratio, estimated property valuation indicators (hedonic/cap-rate models with documented assumptions).
  - Geospatial search: lat/lng validation, Haversine distance & radius filtering, bounding-box/PostGIS-compatible queries, nearby properties, and area/neighborhood analytics.
  - Strict privacy boundary: never exposes raw tenant PII, payment credentials, or private documents.

---

## 4. Configuration & Execution Flow

1. **Request Flow:** Client -> Nginx (HTTPS/Reverse Proxy) -> Next.js Frontend (`3000`) or Express API (`4000`) -> Express calls PostgreSQL (`5432`) via Prisma, Redis (`6379`) via BullMQ/ioredis, and FastAPI Analytics (`8000`) via internal HTTPX/fetch.
2. **Environment Management:** `.env.example` documents all secrets and sandbox/mock flags; zero credentials committed.
