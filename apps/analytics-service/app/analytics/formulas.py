"""
PropertySphere Financial & Operational Analytics Formulas

Assumptions & Methodology:
1. Occupancy Rate (%) = (occupied_units / total_units) * 100 when total_units > 0 else 0.0.
2. Monthly Rental Income = sum of monthly_rent across ACTIVE leases.
3. Annual Rental Income = Monthly Rental Income * 12.
4. Gross Rental Yield (%) = (Annual Rental Income / Property Estimated Value) * 100.
5. Net Operating Income (NOI) = Annual Rental Income - Annual Maintenance Expenditure - (Annual Rental Income * operating_overhead_ratio).
   When computing net yield directly from tracked expenses: (Annual Rental Income - Maintenance Expenditure) / Estimated Value * 100.
6. Estimated Property Valuation Indicator (Direct Capitalization Approach):
   Valuation Indicator = max(NOI, 0) / market_cap_rate (default cap rate = 5.5%).
   If maintenance_expenditure is 0, a 25% baseline operating expense ratio is assumed to avoid overstating NOI.
7. Arrears = sum(max(0, amount_due + late_fee - amount_paid)) for schedules past due_date in PENDING/PARTIAL/OVERDUE status.
"""

from datetime import date
from typing import Dict, List


def calculate_occupancy_rate(occupied_units: int, total_units: int) -> float:
    if total_units <= 0:
        return 0.0
    rate = (max(0, occupied_units) / total_units) * 100.0
    return round(min(100.0, rate), 2)


def calculate_gross_yield(annual_rent: float, property_value: float) -> float:
    if property_value <= 0 or annual_rent <= 0:
        return 0.0
    return round((annual_rent / property_value) * 100.0, 2)


def calculate_net_yield(annual_rent: float, maintenance_cost: float, property_value: float) -> float:
    if property_value <= 0:
        return 0.0
    net_income = annual_rent - max(0.0, maintenance_cost)
    return round((net_income / property_value) * 100.0, 2)


def calculate_valuation_indicator(
    annual_rent: float,
    maintenance_cost: float,
    market_cap_rate: float = 0.055,
    baseline_expense_ratio: float = 0.25,
) -> float:
    if annual_rent <= 0 or market_cap_rate <= 0:
        return 0.0
    effective_expenses = max(maintenance_cost, annual_rent * baseline_expense_ratio)
    noi = max(0.0, annual_rent - effective_expenses)
    return round(noi / market_cap_rate, 2)


def calculate_schedule_outstanding(amount_due: float, late_fee: float, amount_paid: float) -> float:
    return round(max(0.0, amount_due + late_fee - amount_paid), 2)


def bucket_arrears_aging(items: List[Dict], as_of: date) -> List[Dict]:
    buckets = {
        "1-30_DAYS": {"count": 0, "amount": 0.0},
        "31-60_DAYS": {"count": 0, "amount": 0.0},
        "61-90_DAYS": {"count": 0, "amount": 0.0},
        "90_PLUS_DAYS": {"count": 0, "amount": 0.0},
    }
    for row in items:
        due_date = row["due_date"]
        days = max(1, (as_of - due_date).days)
        outstanding = calculate_schedule_outstanding(
            float(row["amount_due"]),
            float(row.get("late_fee", 0.0)),
            float(row.get("amount_paid", 0.0)),
        )
        if outstanding <= 0:
            continue
        if days <= 30:
            key = "1-30_DAYS"
        elif days <= 60:
            key = "31-60_DAYS"
        elif days <= 90:
            key = "61-90_DAYS"
        else:
            key = "90_PLUS_DAYS"
        buckets[key]["count"] += 1
        buckets[key]["amount"] = round(buckets[key]["amount"] + outstanding, 2)

    return [{"bucket": k, "count": v["count"], "amount": v["amount"]} for k, v in buckets.items()]
