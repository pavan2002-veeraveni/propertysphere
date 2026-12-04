# PropertySphere – System Design

## 1. High-Level Architecture

PropertySphere is designed as a modular multi-service platform with strict boundaries between presentation, transactional core business logic, analytical/geospatial computation, and asynchronous background processing.

```mermaid
flowchart TB
    Client["Web Browser / API Client"] --> Nginx["Nginx Reverse Proxy (HTTPS / TLS)"]
    Nginx -->|"/"| Frontend["Next.js App Router (Frontend :3000)"]
    Nginx -->|"/api/v1/*"| Backend["Express.js Core API (:4000)"]
    Nginx -->|"/analytics/v1/*"| Analytics["FastAPI Analytics Service (:8000)"]

    Frontend -->|"REST + Cookies/Bearer JWT"| Backend
    Backend -->|"Internal Service HTTP"| Analytics
    Backend -->|"Prisma ORM (Read/Write + Transactions)"| Postgres[("PostgreSQL 16+ (System of Record)")]
    Analytics -->|"SQLAlchemy (Read-Only Analytics Views/Tables)"| Postgres
    Backend -->|"Enqueue Jobs / Cache"| Redis[("Redis 7")]
    Worker["BullMQ Worker Process"] -->|"Consume Jobs"| Redis
    Worker -->|"Prisma / Integrations"| Postgres
    Backend -->|"Adapters"| Integrations["Maps / Storage / E-Sign / Payment / Email / SMS Sandboxes"]
```

---

## 2. Microservice Boundaries & Data Authority

| Service | Authority | Database Access | Key Rule |
|---|---|---|---|
| **Next.js Frontend** | UI rendering, form UX, client caching | None directly | Never holds authoritative role/permission state or business rules |
| **Express Backend** | Auth, RBAC/ReBAC, Rental Lifecycle, Payments, Leases, Maintenance, Documents | Full transactional R/W via Prisma | Single source of truth for state mutations |
| **FastAPI Analytics** | Financial metrics, valuation indicators, geospatial search & area analytics | Controlled Read-Only SQLAlchemy | Never mutates core records; strips all PII |
| **BullMQ Worker** | Reminders, notifications, DLQ recovery, async analytics/doc jobs | Read/Write job logs & notification records | Idempotent job keys; never auto-retries non-idempotent payment charges |

---

## 3. Authentication & Token Rotation Flow

```mermaid
sequenceDiagram
    participant U as User
    participant API as Express Auth API
    participant DB as PostgreSQL

    U->>API: POST /api/v1/auth/login (email, password)
    API->>DB: Lookup user + roles + verify Argon2/bcrypt hash
    API->>DB: Insert hashed refresh_token (family_id, expires_at)
    API-->>U: 200 OK { accessToken (15m JWT), refreshToken (7d), user }

    U->>API: POST /api/v1/auth/refresh (refreshToken)
    API->>DB: Transaction: find token hash
    alt Token already revoked (reuse detected)
        API->>DB: Revoke entire token family!
        API-->>U: 401 Token Reuse Detected
    else Valid token
        API->>DB: Mark old token revoked, issue rotated token in same family
        API-->>U: 200 OK { newAccessToken, newRefreshToken }
    end
```

---

## 4. Permission Matrix (RBAC + Resource-Level Authorization)

| Resource / Action | PROPERTY_OWNER | BROKER | PROSPECTIVE_TENANT | ACTIVE_TENANT | FACILITY_MANAGER | ADMIN |
|---|---|---|---|---|---|---|
| Public Listings Read | Yes | Yes | Yes | Yes | Yes | Yes |
| Create/Edit Property & Units | Own Properties | No (Read Assigned) | No | No | No | All |
| Publish/Unpublish Listing | Own Properties | Assigned Properties | No | No | No | All |
| Submit Inquiry / Site Visit | Read Own Properties | Read/Manage Assigned | Create/Read Own | Create/Read Own | No | All |
| Submit Rental Application | Read Own Properties | Read Assigned | Create/Withdraw Own | Create/Withdraw Own | No | All |
| Approve/Reject Application | Own Properties | Assigned (if permitted) | No | No | No | All |
| Create/Activate/Renew/Terminate Lease | Own Properties | Prepare Draft Only | No | Read Own Lease | No | All |
| Rent Schedules & Arrears | Own Properties | Read Assigned | No | Read Own | No | All |
| Deposits & Refunds | Own Properties | No | No | Read Own | No | All |
| Maintenance Requests | Read/Approve Own | No | No | Create/Read Own Unit | Assigned/Manage Status & Cost | All |
| Private Documents | Own Property/Lease Docs | Assigned Listing Docs | Own App Docs | Own Lease/App Docs | Assigned Maint Docs | All |
| Users, Roles, Audit Logs | No | No | No | No | No | Full |

---

## 5. Rental Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> INQUIRY
    INQUIRY --> SITE_VISIT: Schedule / Confirm Visit
    SITE_VISIT --> APPLICATION_DRAFT: Start Application
    APPLICATION_DRAFT --> SUBMITTED: Submit Application
    SUBMITTED --> UNDER_REVIEW: Owner/Broker Reviews
    UNDER_REVIEW --> APPROVED: Approve Application
    UNDER_REVIEW --> REJECTED: Reject Application
    SUBMITTED --> WITHDRAWN: Tenant Withdraws
    APPROVED --> LEASE_DRAFT: Prepare Lease
    LEASE_DRAFT --> PENDING_APPROVAL: Submit Lease Terms
    PENDING_APPROVAL --> PENDING_SIGNATURE: Owner Approves
    PENDING_SIGNATURE --> ACTIVE: E-Sign Complete + No Overlapping Active Lease
    ACTIVE --> RENEWED: Renewal Contract Activated
    ACTIVE --> EXPIRED: End Date Reached
    ACTIVE --> TERMINATED: Early Termination
```

**Critical Invariants:**
1. Approving an application **never** automatically creates or activates a lease.
2. Lease activation requires `PENDING_SIGNATURE` (contract completion) and checks inside a `SERIALIZABLE` / locked DB transaction plus PostgreSQL `EXCLUDE USING gist` constraint that no overlapping `ACTIVE` lease exists for the same `unit_id`.
3. Upon activation, `rent_schedules` are generated atomically for the lease term and unit status updates to `OCCUPIED`.

---

## 6. Payment & Webhook Idempotency Flow

```mermaid
sequenceDiagram
    participant T as Tenant
    participant API as Express Payments API
    participant GW as Payment Sandbox
    participant DB as PostgreSQL

    T->>API: POST /api/v1/payments (Idempotency-Key, scheduleId, amount)
    API->>DB: Check idempotency_key; create PENDING payment
    API->>GW: Create sandbox payment intent
    API-->>T: 201 Created (paymentId, sandboxClientSecret)

    GW->>API: POST /api/v1/payments/webhooks/sandbox (HMAC-SHA256 signature)
    API->>API: Verify HMAC signature & timestamp
    API->>DB: Transaction: Insert payment_webhook_events (unique provider_event_id)
    alt Duplicate event
        API-->>GW: 200 OK (Already Processed)
    else New SUCCEEDED event
        API->>DB: Update payment -> SUCCEEDED, insert rent_transaction, update rent_schedule PAID/PARTIAL
        API-->>GW: 200 OK
    end
```

---

## 7. Security & Deployment Architecture

- **Defense in Depth:** TLS termination at Nginx -> Helmet security headers -> strict CORS -> Rate limiting (auth endpoints stricter) -> Zod validation -> Prisma parameterized queries -> RBAC + Resource-level checks -> Audit logging.
- **Secrets:** Provided via environment variables only; never logged or returned in API payloads.
- **Containers:** Separate Dockerfiles for `frontend`, `backend`, `worker`, and `analytics-service`, running as non-root users on an internal Docker bridge network where PostgreSQL and Redis are not exposed publicly in production.
