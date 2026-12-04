# PropertySphere – End-to-End Integration Audit & Regression Report

**Audit Date:** 2026-12-05
**Target Workspace:** `c:\Users\chinn\Downloads\propertysphere`
**Auditor Role:** Principal Integration & Security Auditor

---

## 1. Executive Summary

An end-to-end integration audit was conducted across all 10 required integration domains of **PropertySphere** (the active workspace equivalent of the multi-service architecture). Several real integration defects and idempotency gaps were discovered during live testing, fixed in source/migrations, and re-verified with automated regression tests against **PostgreSQL 18.7**, **Express.js (`:4000`)**, **Python FastAPI (`:8000`)**, and **Next.js (`:3000`)**.

- **Verified Live:** 9 of 10 domains verified end-to-end against live running services & PostgreSQL 18.7.
- **Unverified / Degraded (Host Constraint):** **Domain 3 (Backend-to-Redis)** could not be verified live because no Redis daemon is installed/running on port `6379` on this Windows host (`10061 Connection refused`).

---

## 2. Integration Domain Verification Matrix

| # | Audit Domain (PropertySphere Mapping) | Status | Findings & Fixes Applied | Verification Evidence |
|---|---|---|---|---|
| 1 | **Frontend-to-Backend Connectivity** | **PASS (SSR + CORS Verified; Browser E2E Not Run)** | Added `http://127.0.0.1:3000` to dev CORS allowlist; verified CORS preflight `OPTIONS` allows `http://localhost:3000` and rejects `https://evil.example.com`; verified HTTP 200 SSR HTML across all 10 primary routes (`next build` compiled 14 routes). *Gap:* Playwright browser DOM tests (`smoke.spec.ts`) were not executed. | `infrastructure/scripts/verify-live-stack.mjs`, `npm --workspace=apps/frontend run build` |
| 2 | **Backend-to-PostgreSQL Connectivity** | **PASS** | Fixed UTF-8 BOM in initial migration SQL; applied `20261204000001_init` and `20261205000001_refund_idempotency` on PostgreSQL 18.7; upgraded `/api/v1/health` to probe `SELECT 1` (`postgres: connected`). | `prisma migrate deploy`, `prisma:seed`, `tests/db-persistence.test.ts` |
| 3 | **Backend-to-Redis Connectivity** | **UNVERIFIED / DEGRADED** | Redis is not running on `127.0.0.1:6379` (`10061`). `/api/v1/health` honestly reports `redis: degraded`. BullMQ queues fall back safely to inline `notification` + `background_job_logs` persistence, but live BullMQ worker retries/DLQ were **not** runtime-verified. | `verify-live-stack.mjs` (`/api/v1/health` output), `apps/backend/src/jobs/queue.ts` |
| 4 | **Express-to-FastAPI Communication** | **PASS (Fixed 2 Live Defects)** | **Defect 1:** SQLAlchemy rejected Prisma's `?schema=public` DSN param — fixed via `_normalize_sqlalchemy_url` in `app/core/config.py`. **Defect 2:** PostgreSQL rejected `p.id = ANY(:property_ids)` (`uuid = text`) — fixed by casting `::text` in `app/services/repository.py`. **Defect 3:** Default URL `localhost:8000` mismatched IPv4 bind — fixed to `127.0.0.1:8000`. | `verify-live-stack.mjs` confirmed `analyticsEngine: fastapi-live` and `geospatial source: fastapi`; `pytest -v` **7/7 passed** |
| 5 | **Authentication & Authorization** | **PASS** | Verified bcrypt password hashing, JWT access tokens, refresh-token rotation + reuse family revocation (`401`), `401` on missing auth, and `403` on unauthorized property/document access against live PostgreSQL. | `tests/db-persistence.test.ts`, `tests/api-integration.test.ts` |
| 6 | **Unit / Lease Reservation Transactions** | **PASS (Concurrency Fixed)** | Verified `PENDING_SIGNATURE -> ACTIVE` transition lock, `FOR UPDATE` unit lock + `Serializable` isolation + PostgreSQL GiST exclusion `no_overlapping_active_leases`. **Fix:** Mapped Prisma `P2034` / SQLSTATE `40001` serialization conflict in `errorHandler.ts` from `500` to `409 Conflict`. Parallel `Promise.all` lease activation returned `[200, 409]`. | `tests/db-persistence.test.ts` (Sections 5, 6, 9) |
| 7 | **Payment Webhook Idempotency** | **PASS** | Verified HMAC-SHA256 `X-Webhook-Signature` (`timingSafeEqual`), replay deduplication (`duplicate: true` via unique `(provider, provider_event_id)`), and amount mismatch rejection (`409`). | `tests/db-persistence.test.ts` (Section 7), `tests/api-integration.test.ts` (Test 9) |
| 8 | **Deposit & Payment Refund Idempotency** | **PASS (Implemented & Fixed)** | **Audit Gap Found:** `POST /deposits/:id/refund` lacked `Idempotency-Key` deduplication, and `POST /payments/:id/refund` was missing. **Fix:** Added `idempotency_key` unique columns in migration `20261205000001_refund_idempotency`, implemented idempotent `POST /deposits/:id/refund` & `POST /payments/:id/refund`, and added over-refund `422` guards. | `tests/db-persistence.test.ts` (Sections 7b, 7c) |
| 9 | **Owner / Tenant Data Isolation** | **PASS** | Verified Owner B receives `403 Forbidden` reading Owner A's property or refunding Owner A's deposit; Tenant B receives `403 Forbidden` accessing Tenant A's private document. | `tests/db-persistence.test.ts` (Section 8), `tests/api-integration.test.ts` (Tests 2, 3) |
| 10 | **Tenant Rental Lifecycle & Tracking** | **PASS** | Verified full PostgreSQL persistence flow: Property -> Unit -> Listing Publish -> Application (with duplicate `409` block) -> Approval (no auto-lease) -> Draft Lease -> Approval -> E-Sign -> Activation -> 3 Rent Schedules -> Sandbox Payment + Webhook settlement -> `PAID` status. | `tests/db-persistence.test.ts` (Sections 2–7) |

---

## 3. Regression Test Execution Summary (Post-Final-Fix)

| Suite | Command | Scope | Result |
|---|---|---|---|
| **Backend Typecheck & Lint** | `npm --workspace=apps/backend run typecheck && npm --workspace=apps/backend run lint` | All `src/` and `tests/` | **PASS (0 errors)** |
| **Backend Unit, API & Live DB Suite** | `RUN_LIVE_DB_TESTS=true npm --workspace=apps/backend test` | `business-rules.test.ts` (6), `api-integration.test.ts` (10), `db-persistence.test.ts` (1 full E2E live PostgreSQL lifecycle) | **17 / 17 PASSED** |
| **Backend Build** | `npm --workspace=apps/backend run build` | `tsc -p tsconfig.json` | **PASS** |
| **Python Analytics & Live DB Suite** | `RUN_LIVE_DB_TESTS=true pytest -v` | `test_analytics_and_geo.py` (6), `test_db_live.py` (1 live PostgreSQL suite incl. `property_ids` filter) | **7 / 7 PASSED** |
| **Frontend Checks & Component Suite** | `npm --workspace=apps/frontend run typecheck && lint && test && build` | `components.test.tsx` (3), Next.js 14-route build | **3 / 3 PASSED, 0 lint/TS errors** |
| **Live Multi-Service Stack Probe** | `node infrastructure/scripts/verify-live-stack.mjs` | FastAPI `:8000` + Express `:4000` + Next.js `:3000` + PostgreSQL `:55432` | **PASS** (Redis reported `degraded`) |
