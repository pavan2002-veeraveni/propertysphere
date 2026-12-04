import os
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.mark.skipif(
    os.getenv("RUN_LIVE_DB_TESTS") != "true",
    reason="Set RUN_LIVE_DB_TESTS=true to run live PostgreSQL analytics tests",
)
def test_live_postgresql_analytics_and_geospatial():
    client = TestClient(app)

    assert client.get("/analytics/v1/health").status_code == 200

    summary = client.get("/analytics/v1/portfolio/summary")
    assert summary.status_code == 200
    data = summary.json()
    assert data["total_properties"] >= 3
    assert data["total_units"] >= 5
    assert data["monthly_rental_income"] >= 2850.0
    assert data["arrears_total"] > 0

    occ = client.get("/analytics/v1/occupancy")
    assert occ.status_code == 200
    assert len(occ.json()["properties"]) >= 3

    yld = client.get("/analytics/v1/rental-yield")
    assert yld.status_code == 200
    assert len(yld.json()["items"]) >= 3

    arrears = client.get("/analytics/v1/arrears")
    assert arrears.status_code == 200
    assert arrears.json()["total_arrears"] > 0

    maint = client.get("/analytics/v1/maintenance-cost")
    assert maint.status_code == 200
    assert maint.json()["total_maintenance_cost"] >= 195.0

    val = client.get("/analytics/v1/valuation")
    assert val.status_code == 200
    assert len(val.json()["items"]) >= 3

    geo = client.get("/analytics/v1/geospatial/search?lat=30.2672&lng=-97.7431&radius_km=25")
    assert geo.status_code == 200
    geo_data = geo.json()
    assert geo_data["count"] >= 3
    distances = [item["distance_km"] for item in geo_data["items"]]
    assert distances == sorted(distances)

    geo_filtered = client.get(
        "/analytics/v1/geospatial/search?lat=30.2672&lng=-97.7431&radius_km=25&property_type=APARTMENT&min_rent=1000&max_rent=3000"
    )
    assert geo_filtered.status_code == 200
    assert all(i["property_type"] == "APARTMENT" for i in geo_filtered.json()["items"])

    areas = client.get("/analytics/v1/geospatial/area-analytics")
    assert areas.status_code == 200
    assert any("Austin" in a["area"] for a in areas.json()["areas"])

    filtered = client.get(
        "/analytics/v1/portfolio/summary?property_ids=22222222-2222-4222-8222-222222222201"
    )
    assert filtered.status_code == 200
    assert filtered.json()["total_properties"] == 1
