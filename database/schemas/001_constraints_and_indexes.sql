-- ============================================================================
-- PropertySphere PostgreSQL Integrity Constraints & Geospatial Helpers
-- Applied immediately after Prisma schema push / migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- 1. CRITICAL BUSINESS CONSTRAINT:
--    A unit cannot have overlapping ACTIVE leases.
--    Uses daterange(start_date, end_date, '[]') with GiST exclusion.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'no_overlapping_active_leases'
  ) THEN
    ALTER TABLE leases
      ADD CONSTRAINT no_overlapping_active_leases
      EXCLUDE USING gist (
        unit_id WITH =,
        daterange(start_date, end_date, '[]') WITH &&
      )
      WHERE (status = 'ACTIVE' AND deleted_at IS NULL);
  END IF;
END $$;

-- 2. CRITICAL BUSINESS CONSTRAINT:
--    Prevent duplicate active rental applications by the same applicant for the same unit.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_application_per_unit_applicant
  ON applications (unit_id, applicant_id)
  WHERE status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED');

-- 3. CRITICAL FINANCIAL CHECKS:
--    Ensure non-negative financial values and valid date ordering on leases.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_lease_date_order'
  ) THEN
    ALTER TABLE leases
      ADD CONSTRAINT chk_lease_date_order CHECK (end_date > start_date);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_rent_positive'
  ) THEN
    ALTER TABLE leases
      ADD CONSTRAINT chk_rent_positive CHECK (monthly_rent >= 0 AND security_deposit >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_lat_lng_bounds'
  ) THEN
    ALTER TABLE properties
      ADD CONSTRAINT chk_lat_lng_bounds CHECK (
        latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
      );
  END IF;
END $$;

-- 4. HAVERSINE DISTANCE FUNCTION (works without requiring PostGIS C extension)
CREATE OR REPLACE FUNCTION haversine_km(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
) RETURNS DOUBLE PRECISION AS $$
DECLARE
  r CONSTANT DOUBLE PRECISION := 6371.0;
  dlat DOUBLE PRECISION := RADIANS(lat2 - lat1);
  dlon DOUBLE PRECISION := RADIANS(lon2 - lon1);
  a DOUBLE PRECISION;
BEGIN
  a := SIN(dlat / 2) ^ 2 + COS(RADIANS(lat1)) * COS(RADIANS(lat2)) * SIN(dlon / 2) ^ 2;
  RETURN 2 * r * ASIN(SQRT(LEAST(1.0, a)));
END;
$$ LANGUAGE plpgsql IMMUTABLE;
