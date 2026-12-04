# PropertySphere – Implementation Plan

## Execution Phases

| Phase | Scope | Deliverables |
|---|---|---|
| **Phase 1: Analysis & Architecture** | Inspect repo, design architecture & DB, create tracker | `CODEBASE.md`, `SYSTEM_DESIGN.md`, `DATABASE_DESIGN.md`, `IMPLEMENTATION_PLAN.md`, `ASSESSMENT_TRACKER.md` |
| **Phase 2: Infrastructure & Database** | Monorepo root, `.env.example`, `.gitignore`, Prisma schema, PostgreSQL constraints, seed data, Docker Compose | `apps/backend/prisma/schema.prisma`, `database/schemas/`, `prisma/seed.ts`, `docker-compose.yml` |
| **Phase 3: Backend Foundation** | Express app, config, Zod validation, JWT + rotating refresh tokens, RBAC + resource authorization, error handler, logger, Swagger | `apps/backend/src/app.ts`, `middleware/`, `modules/auth/`, `modules/users/`, `modules/audit/` |
| **Phase 4: Core Business Modules** | Full CRUD + state transitions for Properties, Units, Listings, Inquiries, Visits, Applications, Leases, Rent, Deposits, Payments, Maintenance, Documents, Notifications | `apps/backend/src/modules/*` |
| **Phase 5: Python Analytics & Geospatial** | FastAPI `/analytics/v1` service: occupancy, yield, arrears, maintenance cost, valuation indicators, Haversine geospatial search, area analytics | `apps/analytics-service/app/*` |
| **Phase 6: Integrations & Background Jobs** | Maps, Object Storage, E-Sign Sandbox, Payment Sandbox + Webhook HMAC, Email/SMS adapters, Redis + BullMQ worker + DLQ | `apps/backend/src/integrations/`, `apps/backend/src/jobs/` |
| **Phase 7: Next.js Frontend** | App Router UI, Tailwind + Shadcn primitives, Auth context, TanStack Query, RHF + Zod, Leaflet map, Recharts, Public + 5 Role Portals | `apps/frontend/app/*`, `components/`, `services/` |
| **Phase 8: Testing & Incident Drills** | Backend Vitest/Supertest suite (all 15 critical business tests), FastAPI Pytest suite, Frontend Vitest/RTL + Playwright config, 5 incident reproductions & fixes | `apps/backend/tests/`, `apps/analytics-service/tests/`, `apps/frontend/tests/`, `docs/INCIDENT_REPORTS.md` |
| **Phase 9: CI/CD, Docs & Deployment** | GitHub Actions CI & Deploy workflows, Nginx TLS proxy, backup/restore scripts, Postman collection, API/Deployment/Security/Testing guides | `.github/workflows/`, `infrastructure/`, `postman/`, `docs/*` |
| **Phase 10: Final Verification** | Run all linters, typechecks, unit/integration tests, verify constraints & docs, update `ASSESSMENT_TRACKER.md` | Verified test logs and updated tracker |

## Technical Trade-Offs & Assumptions
1. **Local Execution vs Docker:** Because Docker daemon may or may not be running on the host environment, all services support both containerized execution (`docker-compose.yml`) and direct local execution, with automated test suites runnable against PostgreSQL/Prisma and isolated/transactional test harnesses.
2. **Geospatial Search:** Implemented using validated WGS84 lat/lng coordinates with Haversine distance SQL + Python math (compatible with standard PostgreSQL without requiring a custom PostGIS OS binary, while also including PostGIS-ready DDL in `database/schemas/`).
3. **External Integrations:** All payment, e-signature, email, SMS, and object storage services use clean adapter interfaces with local sandbox/mock implementations clearly tagged as sandbox-only.
