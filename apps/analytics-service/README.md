# PropertySphere Python Analytics & Geospatial Service (`/analytics/v1`)

Independent FastAPI microservice responsible for portfolio KPI calculations, valuation indicators, arrears aging, and geospatial property search using read-only PostgreSQL SQLAlchemy sessions.

## Formulas & Assumptions
- **Occupancy Rate (%)** = `(occupied_units / total_units) * 100`
- **Annual Rental Income** = `sum(active lease monthly_rent) * 12`
- **Gross Rental Yield (%)** = `(Annual Rental Income / Estimated Value) * 100`
- **Net Rental Yield (%)** = `((Annual Rental Income - Tracked Maintenance Expenditure) / Estimated Value) * 100`
- **Direct Cap Valuation Indicator** = `max(Annual Rent - max(Maintenance, Annual Rent * 0.25), 0) / 0.055`
- **Geospatial Distance**: SQL bounding-box prefilter (`BETWEEN min_lat AND max_lat`) followed by exact WGS84 Haversine distance (`R = 6371.0088 km`).

## Sample Input / Output

### Geospatial Search (`GET /analytics/v1/geospatial/search?lat=30.2672&lng=-97.7431&radius_km=25`)
```json
{
  "center": { "lat": 30.2672, "lng": -97.7431 },
  "radius_km": 25.0,
  "count": 3,
  "items": [
    {
      "property_id": "22222222-2222-4222-8222-222222222203",
      "name": "Congress Avenue Innovation Lofts",
      "property_type": "CONDO",
      "city": "Austin",
      "state": "TX",
      "latitude": 30.2682,
      "longitude": -97.7429,
      "distance_km": 0.11,
      "distance_miles": 0.07,
      "min_listed_rent": null,
      "available_listings_count": 0
    }
  ]
}
```

### Valuation Indicators (`GET /analytics/v1/valuation?cap_rate=0.055`)
```json
{
  "cap_rate": 0.055,
  "items": [
    {
      "property_id": "22222222-2222-4222-8222-222222222201",
      "property_name": "The Barton Creek Residences",
      "reported_estimated_value": 2450000.0,
      "cap_rate_valuation_indicator": 466363.64,
      "assumed_cap_rate": 0.055,
      "price_to_rent_ratio": 71.64,
      "annual_rental_income": 34200.0
    }
  ]
}
```

## Run & Benchmark Locally
```bash
python -m venv .venv
.venv/Scripts/activate   # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest -v
```
`test_geospatial_and_analytics_performance_benchmark` validates Haversine filtering + area analytics across 2,000 properties in `< 500 ms`.
