# PropertySphere – Incident Simulation & Regression Report (Assessment 15)

This document records the 5 mandatory simulated production incidents, root-cause investigations, implemented fixes, and regression test evidence.

---

## Incident 01 – Incorrect Property / Listing Availability
- **Symptom:** A unit (`OCCUPIED` with an `ACTIVE` lease) appeared as `PUBLISHED` on public property search, allowing prospects to submit inquiries/applications for an unavailable residence.
- **Investigation:**
  - Application logs showed `POST /api/v1/listings/:id/publish` transitioned `UNPUBLISHED -> PUBLISHED` without checking `units.status` or `leases` (`status = 'ACTIVE'`).
  - Database inspection confirmed `units.status = 'OCCUPIED'` while `listings.status = 'PUBLISHED'`.
- **Root Cause:** Missing unit-occupancy and active-lease guard during listing publication and lease activation synchronization.
- **Fix Implemented:**
  - `listings.routes.ts` (`POST /listings/:id/publish`): Queries `leases` for `status = 'ACTIVE'` and checks `unit.status === 'OCCUPIED'`, returning `409 Conflict` if occupied.
  - `leases.service.ts` (`activateLease`): Atomically updates published listings for the leased unit to `LEASED`.
- **Regression Test:** `apps/backend/tests/api-integration.test.ts` — Test 7 (`Prevents publishing a listing for an already occupied unit`).
- **Prevention:** Unit status and active leases remain coupled inside the same Prisma `$transaction` on lease activation and termination.

---

## Incident 02 – Duplicate Rental Application
- **Symptom:** Double-clicking "Submit Application" or retrying a network request created two active applications for the same applicant on the same unit.
- **Investigation:**
  - Logs showed two rapid `POST /api/v1/applications` requests within 120 ms.
  - Database had multiple rows in `applications` with identical `(unit_id, applicant_id)` and `status = 'SUBMITTED'`.
- **Root Cause:** Lack of idempotency key handling and absence of a partial unique constraint for active applications.
- **Fix Implemented:**
  - `database/schemas/001_constraints_and_indexes.sql`: Added `uniq_active_application_per_unit_applicant` partial unique index on `(unit_id, applicant_id) WHERE status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED')`.
  - `applications.routes.ts`: Added `Idempotency-Key` deduplication and transactional duplicate check returning `409 Conflict`.
- **Regression Test:** `apps/backend/tests/api-integration.test.ts` — Test 4 (`Prevents duplicate rental applications for the same unit & applicant`).
- **Prevention:** Both database-level partial unique index and API-level idempotency keys are enforced.

---

## Incident 03 – Rent Payment Mismatch & Webhook Replay
- **Symptom:** A payment webhook reported a partial/altered amount (`$100`) against a `$2,850` payment intent, and duplicate webhook retries threatened to double-credit `rent_schedules.amount_paid`.
- **Investigation:**
  - `payment_webhook_events` lacked amount reconciliation against `payments.amount`.
- **Root Cause:** Webhook handler trusted the event type without reconciling `webhook.amount` against `payment.amount`, and lacked unique `(provider, provider_event_id)` deduplication.
- **Fix Implemented:**
  - `prisma/schema.prisma`: Unique constraint `@@unique([provider, providerEventId])` on `payment_webhook_events`.
  - `payments.routes.ts`: Verifies HMAC-SHA256 signature (`timingSafeEqual`), deduplicates by `(provider, providerEventId)`, and rejects amount mismatches (`abs(payment.amount - webhook.amount) > 0.01`) with `409 Conflict` while recording a `.mismatch` audit event.
- **Regression Test:** `apps/backend/tests/api-integration.test.ts` — Test 9 (`Deduplicates payment webhooks and blocks payment amount mismatch`).
- **Prevention:** Signature verification, idempotent event ledger, and amount reconciliation run prior to `settleSucceededPayment`.

---

## Incident 04 – Private Document Exposure (IDOR)
- **Symptom:** An authenticated tenant could attempt to enumerate `/api/v1/documents/:id` UUIDs belonging to another tenant's lease or income proof.
- **Investigation:**
  - Checked document retrieval path for missing ownership/relationship validation.
- **Root Cause:** Relying solely on `authenticate` without verifying document ownership, explicit `document_permissions`, or lease/application association.
- **Fix Implemented:**
  - `src/utils/authorization.ts` (`assertDocumentAccess`): Enforces strict ReBAC checking `ownerId`, `document_permissions`, `property_owners`, `leaseLinks`, `applicationLinks`, and active `maintenance_assignments`, returning `403 Forbidden` otherwise.
- **Regression Test:** `apps/backend/tests/api-integration.test.ts` — Test 3 (`Prevents unauthorized access to private tenant documents`).
- **Prevention:** All metadata and binary download routes (`/documents/:id` and `/documents/:id/download`) route through `assertDocumentAccess`.

---

## Incident 05 – Failed / Overlapping Lease Workflow
- **Symptom:** Two concurrent lease activation requests for the same unit threatened to create two `ACTIVE` leases, or a `DRAFT` lease attempted premature activation prior to signature.
- **Investigation:**
  - State transitions and row-level locking must guard against both premature activation and concurrent overlap.
- **Root Cause:** Non-atomic read-then-write without `FOR UPDATE` locking or database exclusion constraint.
- **Fix Implemented:**
  - `database/schemas/001_constraints_and_indexes.sql`: Added PostgreSQL GiST exclusion constraint `no_overlapping_active_leases`.
  - `leases.service.ts` (`activateLease`): Enforces `PENDING_SIGNATURE -> ACTIVE` via `StateMachine`, acquires `SELECT ... FOR UPDATE` on the unit row inside a `Serializable` transaction, and verifies zero overlapping active leases.
- **Regression Test:** `apps/backend/tests/business-rules.test.ts` (`prevents lease activation before PENDING_SIGNATURE`) & `apps/backend/tests/api-integration.test.ts` — Test 6 (`Prevents overlapping active lease activation on the same unit`).
- **Prevention:** Defense-in-depth combining explicit state machine, row locking, and PostgreSQL GiST exclusion constraint.
