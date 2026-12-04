# PropertySphere – Testing Guide

## 1. Test Frameworks
- **Backend (`apps/backend`):** Vitest + Supertest (`tests/business-rules.test.ts`, `tests/api-integration.test.ts`)
- **Frontend (`apps/frontend`):** Vitest + React Testing Library + jsdom (`tests/components.test.tsx`), plus Playwright E2E (`tests/e2e/smoke.spec.ts`)
- **Python Analytics (`apps/analytics-service`):** Pytest + FastAPI TestClient / HTTPX (`tests/test_analytics_and_geo.py`)

## 2. Critical Business Scenarios Covered
1. Overlapping active lease prevention (DB GiST exclusion + transactional check + API integration test).
2. Duplicate rental application prevention (DB partial unique index + API integration test).
3. Unauthorized property modification (`403 FORBIDDEN`).
4. Unauthorized private document access (`403 FORBIDDEN`).
5. Monthly rent schedule calculation with month-end clamping.
6. Overdue rent arrears calculation.
7. Lease renewal & termination transitions.
8. Security deposit settlement & over-refund rejection (`422`).
9. Payment webhook HMAC verification, deduplication & amount mismatch rejection (`409`).
10. Maintenance status transitions & completion expense logging.
11. Application approval never auto-activating a lease.
12. External integration timeout handling (`502 BAD_GATEWAY`) & sandbox adapters.
13. Invalid state transitions across Application, Lease, Maintenance, Visit, and Listing.
14. Geospatial Haversine distance, radius filtering, and invalid coordinate rejection (`422`).

## 3. Execution Commands
```bash
# Backend unit & API tests
npm --workspace=apps/backend test

# Frontend component tests
npm --workspace=apps/frontend test

# Python FastAPI analytics & geospatial tests
cd apps/analytics-service && pytest -v

# Linting & TypeScript checks
npm run lint
npm run typecheck
```
