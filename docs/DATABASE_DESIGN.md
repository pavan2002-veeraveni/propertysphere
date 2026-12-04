# PropertySphere – Database Design

## 1. Design Principles

- **Authoritative System of Record:** PostgreSQL 16+ (with `btree_gist` extension for lease date-range exclusion constraints; PostGIS optional with Haversine SQL fallback).
- **Primary Keys:** UUID (`@id @default(uuid())`) on all core entities.
- **Financial Precision:** `DECIMAL(12, 2)` / `NUMERIC(12, 2)` for all monetary fields (`rent`, `deposit`, `amount`, `expense`, `valuation`).
- **Timestamps & Soft Deletion:** Consistent `created_at` / `updated_at` (`TIMESTAMPTZ`) and `deleted_at` on deletable domain assets (`properties`, `units`, `listings`, `documents`).
- **Concurrency & Data Integrity:**
  - PostgreSQL `EXCLUDE USING gist (unit_id WITH =, daterange(start_date, end_date, '[]') WITH &&) WHERE (status = 'ACTIVE' AND deleted_at IS NULL)` guarantees at the database level that **a unit cannot have overlapping active leases**.
  - Row-level locking (`SELECT ... FOR UPDATE` on `units` / `leases`) inside Prisma `$transaction` during lease activation, payment reconciliation, and deposit refunds.
  - Unique idempotency keys on payments, webhook events (`provider`, `provider_event_id`), and background jobs.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : mapped
    users ||--o{ refresh_tokens : owns
    users ||--o{ password_reset_tokens : requests
    users ||--o| tenant_profiles : extends

    users ||--o{ property_owners : owns
    properties ||--o{ property_owners : owned_by
    users ||--o{ property_brokers : manages
    properties ||--o{ property_brokers : assigned_to

    properties ||--o{ units : contains
    properties ||--o{ property_amenities : has
    amenities ||--o{ property_amenities : linked
    properties ||--o{ property_images : has

    units ||--o{ listings : listed_as
    listings ||--o{ listing_history : tracks
    listings ||--o{ listing_images : displays
    listings ||--o{ saved_properties : bookmarked_by

    listings ||--o{ inquiries : receives
    listings ||--o{ site_visits : schedules
    listings ||--o{ applications : receives
    applications ||--o{ application_documents : attaches

    units ||--o{ leases : leased_via
    applications ||--o| leases : originates
    leases ||--o{ lease_occupants : includes
    leases ||--o{ lease_documents : attaches
    leases ||--o{ lease_renewals : renews
    leases ||--o{ lease_events : logs

    leases ||--o{ rent_schedules : schedules
    rent_schedules ||--o{ rent_transactions : settled_by
    leases ||--o{ rent_adjustments : adjusts
    leases ||--o{ deposits : secures
    deposits ||--o{ deposit_transactions : tracks

    rent_schedules ||--o{ payments : paid_through
    users ||--o{ payment_methods : saves
    payments ||--o{ payment_webhook_events : triggers
    payments ||--o{ refunds : refunded_by

    units ||--o{ maintenance_requests : requires
    maintenance_requests ||--o{ maintenance_assignments : assigned_to
    maintenance_requests ||--o{ maintenance_updates : logs
    maintenance_requests ||--o{ maintenance_expenses : incurs

    users ||--o{ documents : uploads
    documents ||--o{ document_permissions : restricts
    users ||--o{ notifications : receives
    users ||--o| notification_preferences : configures

    users ||--o{ audit_logs : triggers
```

---

## 3. Core Tables & Constraints

### 3.1 Identity & Access
- `users` (`id`, `email` UNIQUE, `password_hash`, `first_name`, `last_name`, `phone`, `is_active`, `email_verified`, `created_at`, `updated_at`, `deleted_at`)
- `roles` (`id`, `name` UNIQUE: `PROPERTY_OWNER`, `BROKER`, `PROSPECTIVE_TENANT`, `ACTIVE_TENANT`, `FACILITY_MANAGER`, `ADMIN`, `description`)
- `permissions` (`id`, `code` UNIQUE, `description`)
- `user_roles` (`id`, `user_id` FK, `role_id` FK, UNIQUE(`user_id`, `role_id`))
- `role_permissions` (`id`, `role_id` FK, `permission_id` FK, UNIQUE(`role_id`, `permission_id`))
- `refresh_tokens` (`id`, `user_id` FK, `token_hash` UNIQUE, `family_id`, `expires_at`, `revoked_at`, `replaced_by_token_id`)
- `password_reset_tokens` (`id`, `user_id` FK, `token_hash` UNIQUE, `expires_at`, `used_at`)

### 3.2 Property, Units & Listings
- `properties` (`id`, `name`, `property_type`, `description`, `address_line1`, `address_line2`, `city`, `state`, `postal_code`, `country`, `latitude`, `longitude`, `year_built`, `total_units`, `estimated_value`, `status`, `created_at`, `updated_at`, `deleted_at`). Indexed on `(city, state)`, `(latitude, longitude)`, `property_type`.
- `property_owners` (`id`, `property_id` FK, `owner_id` FK, `ownership_percentage`, `is_primary`, UNIQUE(`property_id`, `owner_id`))
- `property_brokers` (`id`, `property_id` FK, `broker_id` FK, `commission_rate`, `status`, UNIQUE(`property_id`, `broker_id`))
- `units` (`id`, `property_id` FK, `unit_number`, `floor`, `bedrooms`, `bathrooms`, `area_sqft`, `base_rent`, `security_deposit_amount`, `status` [`AVAILABLE`, `RESERVED`, `OCCUPIED`, `MAINTENANCE`], UNIQUE(`property_id`, `unit_number`))
- `amenities`, `property_amenities`, `property_images`
- `listings` (`id`, `unit_id` FK, `property_id` FK, `broker_id` FK?, `title`, `description`, `monthly_rent`, `security_deposit`, `available_from`, `status` [`DRAFT`, `PUBLISHED`, `UNPUBLISHED`, `LEASED`, `ARCHIVED`], `published_at`)
- `listing_history` (`id`, `listing_id` FK, `previous_status`, `new_status`, `previous_rent`, `new_rent`, `changed_by`, `reason`, `created_at`)
- `listing_images`, `saved_properties` (UNIQUE(`user_id`, `listing_id`))

### 3.3 Tenant Workflow & Leases
- `tenant_profiles` (`id`, `user_id` FK UNIQUE, `employment_status`, `employer_name`, `annual_income`, `credit_score_band`, `emergency_contact_name`, `emergency_contact_phone`)
- `inquiries` (`id`, `listing_id` FK, `tenant_id` FK, `assigned_broker_id` FK?, `subject`, `message`, `status` [`OPEN`, `CONTACTED`, `VISIT_SCHEDULED`, `CLOSED`])
- `site_visits` (`id`, `listing_id` FK, `inquiry_id` FK?, `visitor_id` FK, `host_id` FK?, `scheduled_at`, `status` [`REQUESTED`, `CONFIRMED`, `COMPLETED`, `CANCELLED`], `notes`)
- `applications` (`id`, `listing_id` FK, `unit_id` FK, `applicant_id` FK, `status` [`DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `WITHDRAWN`], `desired_move_in`, `monthly_income`, `occupants_count`, `notes`, `reviewed_by`, `reviewed_at`, `rejection_reason`, `idempotency_key` UNIQUE). Partial unique index prevents duplicate active applications by the same `applicant_id` on the same `unit_id` when status is in `('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED')`.
- `application_documents`
- `leases` (`id`, `unit_id` FK, `property_id` FK, `application_id` FK?, `primary_tenant_id` FK, `owner_id` FK, `lease_number` UNIQUE, `start_date`, `end_date`, `monthly_rent`, `security_deposit`, `payment_due_day`, `late_fee_amount`, `status` [`DRAFT`, `PENDING_APPROVAL`, `PENDING_SIGNATURE`, `ACTIVE`, `EXPIRED`, `TERMINATED`, `RENEWED`], `esign_envelope_id`, `signed_at`, `activated_at`, `terminated_at`, `termination_reason`)
  - **PostgreSQL Exclusion Constraint:** `CONSTRAINT no_overlapping_active_leases EXCLUDE USING gist (unit_id WITH =, daterange(start_date, end_date, '[]') WITH &&) WHERE (status = 'ACTIVE' AND deleted_at IS NULL)`
- `lease_occupants`, `lease_documents`, `lease_renewals`, `lease_events`

### 3.4 Rent, Deposits & Payments
- `rent_schedules` (`id`, `lease_id` FK, `period_start`, `period_end`, `due_date`, `amount_due`, `amount_paid`, `late_fee`, `status` [`PENDING`, `PARTIAL`, `PAID`, `OVERDUE`, `WAIVED`], UNIQUE(`lease_id`, `period_start`))
- `rent_transactions` (`id`, `rent_schedule_id` FK, `lease_id` FK, `payment_id` FK?, `amount`, `transaction_type` [`RENT_PAYMENT`, `LATE_FEE`, `ADJUSTMENT`, `CREDIT`], `recorded_at`)
- `rent_adjustments`
- `deposits` (`id`, `lease_id` FK, `tenant_id` FK, `amount_held`, `amount_refunded`, `amount_deducted`, `status` [`PENDING`, `HELD`, `PARTIALLY_REFUNDED`, `REFUNDED`, `FORFEITED`], `held_at`, `refunded_at`)
- `deposit_transactions`
- `payments` (`id`, `payer_id` FK, `lease_id` FK?, `rent_schedule_id` FK?, `deposit_id` FK?, `amount`, `currency`, `payment_method_type`, `provider`, `provider_payment_id`, `status` [`PENDING`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `REFUNDED`], `idempotency_key` UNIQUE)
- `payment_methods`, `payment_webhook_events` (UNIQUE(`provider`, `provider_event_id`)), `refunds`

### 3.5 Maintenance, Documents, Notifications & Auditing
- `maintenance_requests` (`id`, `property_id` FK, `unit_id` FK, `lease_id` FK?, `requester_id` FK, `title`, `description`, `category`, `priority` [`LOW`, `MEDIUM`, `HIGH`, `URGENT`], `status` [`OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`, `COMPLETED`, `CANCELLED`], `estimated_cost`, `actual_cost`, `completed_at`)
- `maintenance_assignments`, `maintenance_updates`, `maintenance_expenses`
- `documents` (`id`, `owner_id` FK, `property_id` FK?, `unit_id` FK?, `lease_id` FK?, `application_id` FK?, `maintenance_id` FK?, `title`, `category`, `storage_key`, `mime_type`, `size_bytes`, `checksum_sha256`, `is_private`)
- `document_permissions` (`id`, `document_id` FK, `user_id` FK, `can_read`, `can_write`, `can_delete`)
- `notifications`, `notification_preferences`
- `audit_logs`, `system_events`, `background_job_logs`

---

## 4. Migration & Transaction Strategy
1. Prisma manages all tables via `apps/backend/prisma/schema.prisma` and `prisma/migrations/`.
2. A dedicated SQL migration step installs `btree_gist` and creates the PostgreSQL `EXCLUDE USING gist` constraint on `leases`, plus the partial unique index preventing duplicate active `applications` per `(applicant_id, unit_id)`.
3. Critical multi-table operations (`approveApplication`, `activateLease`, `recordPaymentWebhook`, `refundDeposit`, `completeMaintenance`) execute inside `prisma.$transaction(..., { isolationLevel: 'Serializable' })` or explicit `SELECT ... FOR UPDATE`.
