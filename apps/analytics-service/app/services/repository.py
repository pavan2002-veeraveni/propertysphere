import math
from datetime import date
from typing import Dict, List, Optional
from sqlalchemy import text
from sqlalchemy.orm import Session


class AnalyticsRepository:
    @staticmethod
    def fetch_property_metrics(
        db: Session,
        property_ids: Optional[List[str]] = None,
        center_lat: Optional[float] = None,
        center_lng: Optional[float] = None,
        radius_km: Optional[float] = None,
    ) -> List[Dict]:
        where_clause = "p.deleted_at IS NULL"
        params: Dict = {}
        if property_ids:
            where_clause += " AND p.id::text = ANY(:property_ids)"
            params["property_ids"] = property_ids
        if center_lat is not None and center_lng is not None and radius_km is not None:
            lat_delta = radius_km / 111.0
            cos_lat = max(0.1, abs(math.cos(math.radians(center_lat))))
            lng_delta = radius_km / (111.0 * cos_lat)
            where_clause += (
                " AND p.latitude BETWEEN :min_lat AND :max_lat"
                " AND p.longitude BETWEEN :min_lng AND :max_lng"
            )
            params.update(
                {
                    "min_lat": max(-90.0, center_lat - lat_delta),
                    "max_lat": min(90.0, center_lat + lat_delta),
                    "min_lng": max(-180.0, center_lng - lng_delta),
                    "max_lng": min(180.0, center_lng + lng_delta),
                }
            )

        sql = text(
            f"""
            SELECT
                p.id::text AS property_id,
                p.name AS property_name,
                p.property_type::text AS property_type,
                p.city,
                p.state,
                p.latitude::float AS latitude,
                p.longitude::float AS longitude,
                COALESCE(p.estimated_value, 0)::float AS estimated_value,
                COUNT(DISTINCT u.id) FILTER (WHERE u.deleted_at IS NULL) AS total_units,
                COUNT(DISTINCT u.id) FILTER (WHERE u.deleted_at IS NULL AND u.status = 'OCCUPIED') AS occupied_units,
                COALESCE((
                    SELECT SUM(l.monthly_rent)::float
                    FROM leases l
                    WHERE l.property_id = p.id AND l.status = 'ACTIVE' AND l.deleted_at IS NULL
                ), 0.0) AS monthly_rental_income,
                COALESCE((
                    SELECT SUM(me.amount)::float
                    FROM maintenance_expenses me
                    JOIN maintenance_requests mr ON mr.id = me.maintenance_request_id
                    WHERE mr.property_id = p.id
                ), 0.0) AS maintenance_expenditure,
                (
                    SELECT MIN(ls.monthly_rent)::float
                    FROM listings ls
                    WHERE ls.property_id = p.id AND ls.status = 'PUBLISHED' AND ls.deleted_at IS NULL
                ) AS min_listed_rent,
                (
                    SELECT COUNT(*)::int
                    FROM listings ls
                    WHERE ls.property_id = p.id AND ls.status = 'PUBLISHED' AND ls.deleted_at IS NULL
                ) AS available_listings_count,
                COALESCE(MAX(u.bedrooms), 0)::int AS max_bedrooms,
                AVG(u.base_rent)::float AS avg_rent
            FROM properties p
            LEFT JOIN units u ON u.property_id = p.id
            WHERE {where_clause}
            GROUP BY p.id
            ORDER BY p.name ASC
            """
        )
        rows = db.execute(sql, params).mappings().all()
        return [dict(r) for r in rows]

    @staticmethod
    def fetch_arrears_schedules(db: Session, property_ids: Optional[List[str]] = None) -> List[Dict]:
        where_clause = "rs.status IN ('PENDING', 'PARTIAL', 'OVERDUE') AND rs.due_date < :today"
        params: Dict = {"today": date.today()}
        if property_ids:
            where_clause += " AND l.property_id::text = ANY(:property_ids)"
            params["property_ids"] = property_ids

        sql = text(
            f"""
            SELECT
                rs.id::text AS schedule_id,
                l.property_id::text AS property_id,
                rs.due_date,
                rs.amount_due::float AS amount_due,
                rs.late_fee::float AS late_fee,
                rs.amount_paid::float AS amount_paid,
                rs.status::text AS status
            FROM rent_schedules rs
            JOIN leases l ON l.id = rs.lease_id
            WHERE {where_clause}
            ORDER BY rs.due_date ASC
            """
        )
        rows = db.execute(sql, params).mappings().all()
        return [dict(r) for r in rows]

    @staticmethod
    def fetch_maintenance_by_category(db: Session, property_ids: Optional[List[str]] = None) -> List[Dict]:
        where_clause = "1=1"
        params: Dict = {}
        if property_ids:
            where_clause += " AND mr.property_id::text = ANY(:property_ids)"
            params["property_ids"] = property_ids

        sql = text(
            f"""
            SELECT
                mr.category::text AS category,
                COUNT(DISTINCT mr.id)::int AS ticket_count,
                COALESCE(SUM(me.amount), COALESCE(SUM(mr.actual_cost), 0))::float AS total_cost
            FROM maintenance_requests mr
            LEFT JOIN maintenance_expenses me ON me.maintenance_request_id = mr.id
            WHERE {where_clause}
            GROUP BY mr.category
            ORDER BY total_cost DESC
            """
        )
        rows = db.execute(sql, params).mappings().all()
        return [dict(r) for r in rows]
