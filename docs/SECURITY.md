# PropertySphere – Security Architecture

## 1. Authentication & Token Security
- **Password Hashing:** `bcryptjs` with configurable work factor (`BCRYPT_ROUNDS`). Plaintext passwords and hashes are never returned in responses or written to logs.
- **JWT + Refresh Token Rotation:**
  - Short-lived signed JWT access tokens (`15m`).
  - Cryptographically random refresh tokens stored as SHA-256 hashes in `refresh_tokens` with `family_id`.
  - **Reuse Detection:** Presenting an already-revoked refresh token immediately revokes all active tokens in that `family_id`.
- **Password Reset:** Single-use expiring SHA-256 hashed tokens in `password_reset_tokens`; resetting a password revokes all active refresh tokens.

## 2. Authorization (RBAC + Resource-Level Checks)
- Backend middleware `requireRoles(...)` enforces role membership from verified JWT claims (`ADMIN` has platform override).
- Every sensitive endpoint additionally executes resource-level authorization (`src/utils/authorization.ts`):
  - `assertPropertyOwnerOrAdmin`: Verifies `property_owners` membership.
  - `assertPropertyManagerAccess`: Verifies `property_owners` or active `property_brokers` assignment.
  - `assertLeaseReadAccess`: Verifies `primaryTenantId`, `ownerId`, or active broker assignment.
  - `assertDocumentAccess`: Enforces owner, explicit `document_permissions`, lease party, applicant, or assigned facility manager access for `isPrivate = true` documents.
- **Registration Guard:** Self-registration restricts roles to `PROSPECTIVE_TENANT`, `PROPERTY_OWNER`, or `BROKER` (never `ADMIN` or `FACILITY_MANAGER`).

## 3. Transport, Input, File & Webhook Security
- **Helmet & Nginx Headers:** Sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `HSTS` in TLS mode.
- **CORS & Rate Limiting:** Strict origin allowlist via `CORS_ORIGINS`; tighter rate limit (`50 req / 15m`) on `/api/v1/auth/*`.
- **Validation & SQL Injection Prevention:** All request payloads/params validated with Zod before reaching controllers; Prisma parameterized queries and typed SQLAlchemy bindings prevent SQL injection.
- **File Uploads:** `multer` restricts size (`10 MB`) and MIME allowlist (`PDF`, `PNG`, `JPEG`, `WEBP`, `TXT`) and sanitizes storage keys against path traversal.
- **Webhook Verification:** `POST /api/v1/payments/webhooks/:provider` verifies `X-Webhook-Signature` HMAC-SHA256 using `crypto.timingSafeEqual`.
- **Log Redaction:** Pino redacts `authorization`, `cookie`, `password`, `token`, and `secret` fields.
