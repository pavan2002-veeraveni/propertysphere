from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.orm import Session

from app.analytics.formulas import (
    bucket_arrears_aging,
    calculate_gross_yield,
    calculate_net_yield,
    calculate_occupancy_rate,
    calculate_schedule_outstanding,
    calculate_valuation_indicator,
)
from app.core.config import settings
from app.database.session import get_db
from app.geospatial.geo import compute_area_analytics, filter_and_rank_properties
from app.schemas.analytics import (
    GeoPropertyResult,
    OccupancyPropertyMetric,
    PortfolioSummaryResponse,
    RentalYieldMetric,
)
from app.services.repository import AnalyticsRepository

router = APIRouter()


def parse_property_ids(property_ids: Optional[str]) -> Optional[List[str]]:
    if not property_ids:
        return None
    parts = [p.strip() for p in property_ids.split(",") if p.strip()]
    return parts or None


def verify_internal_or_public(x_internal_token: Optional[str] = Header(default=None)):
    # Allows internal service-to-service calls when token is configured; rejects forged mismatched tokens
    if x_internal_token is not None and x_internal_token != settings.analytics_internal_token:
        raise HTTPException(status_code=401, detail="Invalid internal service token")


@router.get("/health")
def health():
    return {"status": "healthy", "service": "propertysphere-analytics"}


@router.get("/portfolio/summary", response_model=PortfolioSummaryResponse, dependencies=[Depends(verify_internal_or_public)])
def portfolio_summary(
    property_ids: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    ids = parse_property_ids(property_ids)
    props = AnalyticsRepository.fetch_property_metrics(db, ids)
    arrears_rows = AnalyticsRepository.fetch_arrears_schedules(db, ids)

    total_units = sum(int(p["total_units"]) for p in props)
    occupied_units = sum(int(p["occupied_units"]) for p in props)
    monthly_income = round(sum(float(p["monthly_rental_income"]) for p in props), 2)
    annual_income = round(monthly_income * 12.0, 2)
    maintenance_exp = round(sum(float(p["maintenance_expenditure"]) for p in props), 2)
    est_val = round(sum(float(p["estimated_value"]) for p in props), 2)
    arrears_total = round(
        sum(
            calculate_schedule_outstanding(r["amount_due"], r["late_fee"], r["amount_paid"])
            for r in arrears_rows
        ),
        2,
    )

    return PortfolioSummaryResponse(
        total_properties=len(props),
        total_units=total_units,
        occupied_units=occupied_units,
        occupancy_rate_pct=calculate_occupancy_rate(occupied_units, total_units),
        monthly_rental_income=monthly_income,
        annual_rental_income=annual_income,
        outstanding_rent=arrears_total,
        arrears_total=arrears_total,
        maintenance_expenditure=maintenance_exp,
        portfolio_estimated_value=est_val,
        portfolio_gross_yield_pct=calculate_gross_yield(annual_income, est_val),
        methodology_notes=[
            "Occupancy Rate = (occupied_units / total_units) * 100",
            "Annual Rental Income = sum(active lease monthly_rent) * 12",
            "Gross Yield = (Annual Rental Income / Estimated Value) * 100",
            "Direct Cap Valuation Indicator assumes 5.5% market cap rate and >=25% expense ratio",
        ],
    )


@router.get("/occupancy", dependencies=[Depends(verify_internal_or_public)])
def occupancy_analytics(
    property_ids: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    props = AnalyticsRepository.fetch_property_metrics(db, parse_property_ids(property_ids))
    breakdown = [
        OccupancyPropertyMetric(
            property_id=p["property_id"],
            property_name=p["property_name"],
            total_units=int(p["total_units"]),
            occupied_units=int(p["occupied_units"]),
            available_units=max(0, int(p["total_units"]) - int(p["occupied_units"])),
            occupancy_rate_pct=calculate_occupancy_rate(int(p["occupied_units"]), int(p["total_units"])),
        )
        for p in props
    ]
    return {"properties": breakdown}


@router.get("/rental-yield", dependencies=[Depends(verify_internal_or_public)])
def rental_yield_analytics(
    property_ids: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    props = AnalyticsRepository.fetch_property_metrics(db, parse_property_ids(property_ids))
    items = []
    for p in props:
        monthly = float(p["monthly_rental_income"])
        annual = round(monthly * 12.0, 2)
        maint = float(p["maintenance_expenditure"])
        val = float(p["estimated_value"])
        items.append(
            RentalYieldMetric(
                property_id=p["property_id"],
                property_name=p["property_name"],
                estimated_value=val,
                monthly_rental_income=monthly,
                annual_rental_income=annual,
                maintenance_expenditure=maint,
                gross_rental_yield_pct=calculate_gross_yield(annual, val),
                net_rental_yield_pct=calculate_net_yield(annual, maint, val),
                estimated_cap_rate_valuation=calculate_valuation_indicator(
                    annual, maint, settings.default_market_cap_rate
                ),
            )
        )
    return {"items": items}


@router.get("/arrears", dependencies=[Depends(verify_internal_or_public)])
def arrears_analytics(
    property_ids: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    rows = AnalyticsRepository.fetch_arrears_schedules(db, parse_property_ids(property_ids))
    total = round(
        sum(calculate_schedule_outstanding(r["amount_due"], r["late_fee"], r["amount_paid"]) for r in rows),
        2,
    )
    aging = bucket_arrears_aging(rows, date.today())
    return {"total_arrears": total, "overdue_count": len(rows), "aging_buckets": aging}


@router.get("/maintenance-cost", dependencies=[Depends(verify_internal_or_public)])
def maintenance_cost_analytics(
    property_ids: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    rows = AnalyticsRepository.fetch_maintenance_by_category(db, parse_property_ids(property_ids))
    total_cost = round(sum(float(r["total_cost"]) for r in rows), 2)
    return {"total_maintenance_cost": total_cost, "by_category": rows}


@router.get("/valuation", dependencies=[Depends(verify_internal_or_public)])
def valuation_indicators(
    property_ids: Optional[str] = Query(default=None),
    cap_rate: float = Query(default=settings.default_market_cap_rate, gt=0.01, le=0.25),
    db: Session = Depends(get_db),
):
    props = AnalyticsRepository.fetch_property_metrics(db, parse_property_ids(property_ids))
    items = []
    for p in props:
        annual_rent = round(float(p["monthly_rental_income"]) * 12.0, 2)
        maint = float(p["maintenance_expenditure"])
        reported_val = float(p["estimated_value"])
        indicator = calculate_valuation_indicator(annual_rent, maint, cap_rate)
        price_to_rent = round(reported_val / annual_rent, 2) if annual_rent > 0 else 0.0
        items.append(
            {
                "property_id": p["property_id"],
                "property_name": p["property_name"],
                "reported_estimated_value": reported_val,
                "cap_rate_valuation_indicator": indicator,
                "assumed_cap_rate": cap_rate,
                "price_to_rent_ratio": price_to_rent,
                "annual_rental_income": annual_rent,
            }
        )
    return {"cap_rate": cap_rate, "items": items}


@router.get("/geospatial/search")
def geospatial_search(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
    radius_km: float = Query(25.0, gt=0.0, le=1000.0),
    property_type: Optional[str] = Query(default=None),
    min_rent: Optional[float] = Query(default=None, ge=0.0),
    max_rent: Optional[float] = Query(default=None, ge=0.0),
    min_bedrooms: Optional[int] = Query(default=None, ge=0),
    db: Session = Depends(get_db),
):
    props = AnalyticsRepository.fetch_property_metrics(
        db, center_lat=lat, center_lng=lng, radius_km=radius_km
    )
    ranked = filter_and_rank_properties(
        props,
        center_lat=lat,
        center_lng=lng,
        radius_km=radius_km,
        property_type=property_type,
        min_rent=min_rent,
        max_rent=max_rent,
        min_bedrooms=min_bedrooms,
    )
    results = [
        GeoPropertyResult(
            property_id=r["property_id"],
            name=r["property_name"],
            property_type=r["property_type"],
            city=r["city"],
            state=r["state"],
            latitude=r["latitude"],
            longitude=r["longitude"],
            distance_km=r["distance_km"],
            distance_miles=r["distance_miles"],
            min_listed_rent=r.get("min_listed_rent"),
            available_listings_count=int(r.get("available_listings_count", 0)),
        )
        for r in ranked
    ]
    return {"center": {"lat": lat, "lng": lng}, "radius_km": radius_km, "count": len(results), "items": results}


@router.get("/geospatial/area-analytics")
def geospatial_area_analytics(db: Session = Depends(get_db)):
    props = AnalyticsRepository.fetch_property_metrics(db)
    areas = compute_area_analytics(props)
    return {"areas": areas}
