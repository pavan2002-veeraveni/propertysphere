from datetime import date, timedelta
import time
from fastapi.testclient import TestClient

from app.analytics.formulas import (
    bucket_arrears_aging,
    calculate_gross_yield,
    calculate_net_yield,
    calculate_occupancy_rate,
    calculate_valuation_indicator,
)
from app.database.session import get_db
from app.geospatial.geo import compute_area_analytics, filter_and_rank_properties, haversine_distance_km
from app.main import app


def test_analytics_formulas():
    assert calculate_occupancy_rate(3, 4) == 75.0
    assert calculate_occupancy_rate(0, 0) == 0.0
    assert calculate_gross_yield(120000, 2000000) == 6.0
    assert calculate_net_yield(120000, 20000, 2000000) == 5.0
    val = calculate_valuation_indicator(110000, 10000, market_cap_rate=0.055, baseline_expense_ratio=0.25)
    # effective_expenses = max(10000, 27500) = 27500; NOI = 82500; 82500 / 0.055 = 1,500,000
    assert val == 1500000.0


def test_arrears_aging_buckets():
    today = date(2026, 12, 4)
    rows = [
        {"due_date": today - timedelta(days=10), "amount_due": 2000, "late_fee": 50, "amount_paid": 500},
        {"due_date": today - timedelta(days=45), "amount_due": 1500, "late_fee": 0, "amount_paid": 0},
        {"due_date": today - timedelta(days=95), "amount_due": 3000, "late_fee": 100, "amount_paid": 0},
    ]
    buckets = {b["bucket"]: b for b in bucket_arrears_aging(rows, today)}
    assert buckets["1-30_DAYS"]["count"] == 1
    assert buckets["1-30_DAYS"]["amount"] == 1550.0
    assert buckets["31-60_DAYS"]["amount"] == 1500.0
    assert buckets["90_PLUS_DAYS"]["amount"] == 3100.0


def test_geospatial_haversine_and_filtering():
    # Austin downtown (30.2672, -97.7431) to Barton Springs (30.2615, -97.7612) ~ 1.85 km
    dist = haversine_distance_km(30.2672, -97.7431, 30.2615, -97.7612)
    assert 1.5 <= dist <= 2.2

    sample_props = [
        {
            "property_id": "p1",
            "property_name": "Barton Creek",
            "property_type": "APARTMENT",
            "city": "Austin",
            "state": "TX",
            "latitude": 30.2615,
            "longitude": -97.7612,
            "min_listed_rent": 2150,
            "max_bedrooms": 3,
            "available_listings_count": 2,
        },
        {
            "property_id": "p2",
            "property_name": "Far North Property",
            "property_type": "HOUSE",
            "city": "Dallas",
            "state": "TX",
            "latitude": 32.7767,
            "longitude": -96.7970,
            "min_listed_rent": 3200,
            "max_bedrooms": 4,
            "available_listings_count": 1,
        },
    ]
    nearby = filter_and_rank_properties(sample_props, 30.2672, -97.7431, radius_km=10.0)
    assert len(nearby) == 1
    assert nearby[0]["property_id"] == "p1"


def test_area_analytics():
    areas = compute_area_analytics(
        [
            {"city": "Austin", "state": "TX", "total_units": 5, "occupied_units": 4, "avg_rent": 2500, "estimated_value": 1500000},
            {"city": "Austin", "state": "TX", "total_units": 5, "occupied_units": 3, "avg_rent": 3500, "estimated_value": 2500000},
        ]
    )
    assert len(areas) == 1
    assert areas[0]["occupancy_rate_pct"] == 70.0
    assert areas[0]["average_monthly_rent"] == 3000.0


def test_geospatial_endpoint_rejects_invalid_coordinates(monkeypatch):
    def fake_db():
        yield None

    app.dependency_overrides[get_db] = fake_db
    client = TestClient(app)

    bad_lat = client.get("/analytics/v1/geospatial/search?lat=120&lng=-97.74&radius_km=10")
    assert bad_lat.status_code == 422

    bad_radius = client.get("/analytics/v1/geospatial/search?lat=30.26&lng=-97.74&radius_km=-5")
    assert bad_radius.status_code == 422

    app.dependency_overrides.clear()


def test_portfolio_summary_endpoint_with_mocked_repo(monkeypatch):
    from app.services.repository import AnalyticsRepository

    def fake_db():
        yield None

    monkeypatch.setattr(
        AnalyticsRepository,
        "fetch_property_metrics",
        lambda db, ids=None: [
            {
                "property_id": "22222222-2222-4222-8222-222222222201",
                "property_name": "Barton Creek",
                "property_type": "APARTMENT",
                "city": "Austin",
                "state": "TX",
                "latitude": 30.2615,
                "longitude": -97.7612,
                "estimated_value": 2000000.0,
                "total_units": 4,
                "occupied_units": 3,
                "monthly_rental_income": 9000.0,
                "maintenance_expenditure": 1200.0,
                "min_listed_rent": 2150.0,
                "available_listings_count": 1,
                "max_bedrooms": 3,
                "avg_rent": 2500.0,
            }
        ],
    )
    monkeypatch.setattr(
        AnalyticsRepository,
        "fetch_arrears_schedules",
        lambda db, ids=None: [
            {"due_date": date(2026, 11, 1), "amount_due": 2850.0, "late_fee": 0.0, "amount_paid": 1400.0}
        ],
    )

    app.dependency_overrides[get_db] = fake_db
    client = TestClient(app)
    res = client.get("/analytics/v1/portfolio/summary")
    assert res.status_code == 200
    body = res.json()
    assert body["occupancy_rate_pct"] == 75.0
    assert body["annual_rental_income"] == 108000.0
    assert body["arrears_total"] == 1450.0
    app.dependency_overrides.clear()


def test_geospatial_and_analytics_performance_benchmark():
    # Benchmark 2,000 synthetic properties for Haversine + radius filter + area analytics
    props = [
        {
            "property_id": f"p-{i}",
            "property_name": f"Property {i}",
            "property_type": "APARTMENT",
            "city": "Austin" if i % 2 == 0 else "Round Rock",
            "state": "TX",
            "latitude": 30.20 + (i % 100) * 0.002,
            "longitude": -97.80 + (i % 100) * 0.002,
            "min_listed_rent": 1800 + (i % 10) * 150,
            "max_bedrooms": 2,
            "total_units": 10,
            "occupied_units": 8,
            "avg_rent": 2200,
            "estimated_value": 1500000,
        }
        for i in range(2000)
    ]

    t0 = time.perf_counter()
    nearby = filter_and_rank_properties(props, center_lat=30.2672, center_lng=-97.7431, radius_km=15.0)
    areas = compute_area_analytics(props)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert len(nearby) > 0
    assert len(areas) == 2
    assert elapsed_ms < 500.0, f"Benchmark took too long: {elapsed_ms:.2f} ms"

