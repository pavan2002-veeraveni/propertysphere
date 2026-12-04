import math
from typing import Dict, List, Optional

EARTH_RADIUS_KM = 6371.0088
KM_TO_MILES = 0.621371


def validate_coordinates(lat: float, lng: float) -> None:
    if not (-90.0 <= lat <= 90.0):
        raise ValueError(f"Latitude {lat} out of valid range [-90, 90]")
    if not (-180.0 <= lng <= 180.0):
        raise ValueError(f"Longitude {lng} out of valid range [-180, 180]")


def haversine_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    validate_coordinates(lat1, lng1)
    validate_coordinates(lat2, lng2)

    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)

    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return round(EARTH_RADIUS_KM * c, 3)


def filter_and_rank_properties(
    properties: List[Dict],
    center_lat: float,
    center_lng: float,
    radius_km: float,
    property_type: Optional[str] = None,
    min_rent: Optional[float] = None,
    max_rent: Optional[float] = None,
    min_bedrooms: Optional[int] = None,
) -> List[Dict]:
    validate_coordinates(center_lat, center_lng)
    if radius_km <= 0:
        raise ValueError("radius_km must be positive")

    results: List[Dict] = []
    for prop in properties:
        if property_type and prop.get("property_type") != property_type:
            continue

        min_listed_rent = prop.get("min_listed_rent")
        if min_rent is not None and (min_listed_rent is None or float(min_listed_rent) < min_rent):
            continue
        if max_rent is not None and (min_listed_rent is None or float(min_listed_rent) > max_rent):
            continue
        if min_bedrooms is not None and int(prop.get("max_bedrooms", 0)) < min_bedrooms:
            continue

        dist_km = haversine_distance_km(center_lat, center_lng, float(prop["latitude"]), float(prop["longitude"]))
        if dist_km <= radius_km:
            results.append(
                {
                    **prop,
                    "distance_km": round(dist_km, 2),
                    "distance_miles": round(dist_km * KM_TO_MILES, 2),
                }
            )

    results.sort(key=lambda item: item["distance_km"])
    return results


def compute_area_analytics(properties: List[Dict]) -> List[Dict]:
    by_city: Dict[str, Dict] = {}
    for prop in properties:
        city_key = f"{prop.get('city', 'Unknown')}, {prop.get('state', '')}".strip(", ")
        entry = by_city.setdefault(
            city_key,
            {
                "area": city_key,
                "property_count": 0,
                "total_units": 0,
                "occupied_units": 0,
                "rents": [],
                "estimated_values": [],
            },
        )
        entry["property_count"] += 1
        entry["total_units"] += int(prop.get("total_units", 0))
        entry["occupied_units"] += int(prop.get("occupied_units", 0))
        if prop.get("avg_rent") is not None:
            entry["rents"].append(float(prop["avg_rent"]))
        if prop.get("estimated_value") is not None:
            entry["estimated_values"].append(float(prop["estimated_value"]))

    summary: List[Dict] = []
    for area, data in by_city.items():
        avg_rent = round(sum(data["rents"]) / len(data["rents"]), 2) if data["rents"] else 0.0
        avg_val = round(sum(data["estimated_values"]) / len(data["estimated_values"]), 2) if data["estimated_values"] else 0.0
        occ = round((data["occupied_units"] / data["total_units"]) * 100.0, 2) if data["total_units"] > 0 else 0.0
        summary.append(
            {
                "area": area,
                "property_count": data["property_count"],
                "total_units": data["total_units"],
                "occupancy_rate_pct": occ,
                "average_monthly_rent": avg_rent,
                "average_estimated_value": avg_val,
            }
        )
    return sorted(summary, key=lambda x: x["property_count"], reverse=True)
