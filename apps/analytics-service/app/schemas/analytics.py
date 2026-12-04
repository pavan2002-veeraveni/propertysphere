from typing import List, Optional
from pydantic import BaseModel, Field


class GeoSearchQuery(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0, description="WGS84 latitude (-90 to 90)")
    lng: float = Field(..., ge=-180.0, le=180.0, description="WGS84 longitude (-180 to 180)")
    radius_km: float = Field(25.0, gt=0.0, le=1000.0, description="Search radius in kilometers")
    property_type: Optional[str] = None
    min_rent: Optional[float] = Field(default=None, ge=0.0)
    max_rent: Optional[float] = Field(default=None, ge=0.0)
    min_bedrooms: Optional[int] = Field(default=None, ge=0)


class GeoPropertyResult(BaseModel):
    property_id: str
    name: str
    property_type: str
    city: str
    state: str
    latitude: float
    longitude: float
    distance_km: float
    distance_miles: float
    min_listed_rent: Optional[float] = None
    available_listings_count: int = 0


class OccupancyPropertyMetric(BaseModel):
    property_id: str
    property_name: str
    total_units: int
    occupied_units: int
    available_units: int
    occupancy_rate_pct: float


class RentalYieldMetric(BaseModel):
    property_id: str
    property_name: str
    estimated_value: float
    monthly_rental_income: float
    annual_rental_income: float
    maintenance_expenditure: float
    gross_rental_yield_pct: float
    net_rental_yield_pct: float
    estimated_cap_rate_valuation: float


class ArrearsAgingBucket(BaseModel):
    bucket: str
    count: int
    amount: float


class PortfolioSummaryResponse(BaseModel):
    total_properties: int
    total_units: int
    occupied_units: int
    occupancy_rate_pct: float
    monthly_rental_income: float
    annual_rental_income: float
    outstanding_rent: float
    arrears_total: float
    maintenance_expenditure: float
    portfolio_estimated_value: float
    portfolio_gross_yield_pct: float
    methodology_notes: List[str]
