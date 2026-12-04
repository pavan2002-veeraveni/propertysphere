# PropertySphere – API Documentation

- **Core Backend Base URL:** `/api/v1`
- **Swagger / OpenAPI UI:** `/api/v1/docs` (raw spec at `/api/v1/openapi.json`)
- **Python Analytics & Geospatial Base URL:** `/analytics/v1` (Swagger at `/analytics/v1/docs`)
- **Postman Collection:** [PropertySphere.postman_collection.json](file:///c:/Users/chinn/Downloads/propertysphere/postman/PropertySphere.postman_collection.json)

---

## Standard Response Envelope

### Success
```json
{
  "success": true,
  "data": {},
  "requestId": "c1f3c6a8-..."
}
```

### Error
```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to perform this action",
    "details": {}
  },
  "requestId": "c1f3c6a8-..."
}
```

---

## Pagination, Filtering & Sorting
List endpoints accept:
- `page` (default `1`)
- `limit` (default `20`, max `100`)
- `sortBy` (whitelisted column per resource)
- `sortOrder` (`asc` | `desc`)

---

## Core API Endpoints (`/api/v1`)

| Module | Method & Path | Auth / Role | Description |
|---|---|---|---|
| **Health** | `GET /health` | Public | Service health check |
| **Auth** | `POST /auth/register` | Public | Register user (`PROSPECTIVE_TENANT`, `PROPERTY_OWNER`, `BROKER`) |
| **Auth** | `POST /auth/login` | Public | Authenticate and receive access JWT + refresh token |
| **Auth** | `POST /auth/refresh` | Public | Rotate refresh token (reuse revokes entire family) |
| **Auth** | `POST /auth/logout` | Bearer | Revoke refresh tokens |
| **Auth** | `POST /auth/forgot-password` | Public | Issue password reset token |
| **Auth** | `POST /auth/reset-password` | Public | Reset password & revoke sessions |
| **Auth** | `GET /auth/me`, `PATCH /auth/me` | Bearer | Current user profile, roles & tenant profile update |
| **Users** | `GET /users` | `ADMIN` | List users with search & role filter |
| **Users** | `PATCH /users/:id/roles` | `ADMIN` | Assign user roles |
| **Users** | `PATCH /users/:id/status` | `ADMIN` | Activate/deactivate user |
| **Properties** | `POST /properties` | `PROPERTY_OWNER`, `ADMIN` | Register property (auto-geocodes if coordinates omitted) |
| **Properties** | `GET /properties` | Bearer | List authorized properties |
| **Properties** | `GET /properties/:id` | Bearer (Owner/Broker/Facility/Admin) | Property details |
| **Properties** | `PATCH /properties/:id` | Owner/Admin | Update property |
| **Properties** | `DELETE /properties/:id` | Owner/Admin | Soft delete/archive property |
| **Units** | `POST /properties/:propertyId/units` | Owner/Admin | Create unit |
| **Units** | `GET /properties/:propertyId/units` | Authorized Manager | List property units |
| **Units** | `GET /units/:id`, `PATCH /units/:id`, `DELETE /units/:id` | Authorized Manager/Owner | Read, update, soft delete unit |
| **Listings** | `GET /listings` | Public (or `?manage=true` Bearer) | Search published listings (`city`, `minPrice`, `maxPrice`, `propertyType`, `bedrooms`, `bathrooms`, `amenity`, `availableOnly`) |
| **Listings** | `POST /listings`, `PATCH /listings/:id` | Owner/Broker/Admin | Create/update listing |
| **Listings** | `POST /listings/:id/publish`, `/unpublish` | Owner/Broker/Admin | Publish/unpublish with occupied-unit guard & `ListingHistory` |
| **Listings** | `POST /listings/:id/save`, `DELETE /listings/:id/save`, `GET /listings/saved/me` | Bearer | Bookmark listings |
| **Inquiries** | `POST /inquiries`, `GET /inquiries`, `GET /inquiries/:id`, `PATCH /inquiries/:id` | Bearer | Tenant inquiries & broker/owner lead responses |
| **Site Visits** | `POST /visits`, `GET /visits`, `PATCH /visits/:id`, `POST /visits/:id/confirm`, `POST /visits/:id/cancel` | Bearer | Guided tour scheduling & state transitions |
| **Applications** | `POST /applications`, `GET /applications`, `GET /applications/:id` | Bearer | Duplicate-protected rental application submission |
| **Applications** | `POST /applications/:id/review`, `/approve`, `/reject`, `/withdraw` | Owner/Admin (withdraw: Applicant) | Review & approve (never auto-activates lease) |
| **Leases** | `POST /leases`, `GET /leases`, `GET /leases/:id` | Authorized parties | Prepare & view lease |
| **Leases** | `POST /leases/:id/submit-approval`, `/send-signature`, `/activate`, `/renew`, `/terminate` | Owner/Admin | Contractual lifecycle with overlap exclusion |
| **Rent** | `GET /rent/schedules`, `POST /rent/schedules`, `GET /rent/transactions`, `GET /rent/arrears` | Authorized parties | Rent schedule generation, history & arrears aging |
| **Deposits** | `POST /deposits`, `GET /deposits`, `POST /deposits/:id/refund` | Owner/Admin (read: Tenant) | Security deposit holding & refund/deduction settlement |
| **Payments** | `POST /payments`, `GET /payments`, `GET /payments/:id` | Lease Tenant/Owner/Admin | Idempotent sandbox payment intent & settlement |
| **Payments** | `POST /payments/webhooks/:provider`, `POST /payments/:id/refund` | HMAC-SHA256 / Owner, Admin | Idempotent webhook processing, mismatch guard & idempotent payment refund |
| **Maintenance** | `POST /maintenance`, `GET /maintenance`, `GET /maintenance/:id`, `PATCH /maintenance/:id`, `POST /maintenance/:id/assign`, `/complete`, `/expenses` | Tenant/Owner/Facility/Admin | Ticket lifecycle, assignment & itemized cost tracking |
| **Documents** | `POST /documents`, `GET /documents`, `GET /documents/:id`, `GET /documents/:id/download`, `DELETE /documents/:id` | Owner/Authorized Parties | Private file upload & strict ACL enforcement |
| **Notifications** | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` | Bearer | In-app notification inbox |
| **Analytics** | `GET /analytics/dashboard`, `/occupancy`, `/rental-yield`, `/arrears`, `/maintenance-cost`, `/geospatial` | Manager/Admin (`geospatial` public) | Proxied/enriched from FastAPI analytics service |
| **Audit** | `GET /audit/logs` | `ADMIN` | Immutable audit trail |

---

## Python Analytics & Geospatial Endpoints (`/analytics/v1`)

- `GET /analytics/v1/health`
- `GET /analytics/v1/portfolio/summary`
- `GET /analytics/v1/occupancy`
- `GET /analytics/v1/rental-yield`
- `GET /analytics/v1/arrears`
- `GET /analytics/v1/maintenance-cost`
- `GET /analytics/v1/geospatial/search?lat=30.2672&lng=-97.7431&radius_km=25`
- `GET /analytics/v1/geospatial/area-analytics`
