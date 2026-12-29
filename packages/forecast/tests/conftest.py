import csv
import json
from datetime import date
from pathlib import Path

import pytest

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"
SLUGS = ["office-lunch", "brewery-event", "route-rotating"]
# The day after the last fixture stop (office and brewery end 2026-12-27, route 2026-12-26).
AS_OF = date(2026, 12, 28)


def _num(text, kind=float):
    return None if text == "" else kind(text)


def fixture_request(slug):
    """The same JSON shape the product API would send to the engine."""
    vendor = json.loads((FIXTURES / slug / "vendor.json").read_text())
    stops = []
    with open(FIXTURES / slug / "stops.csv", newline="") as f:
        for r in csv.DictReader(f):
            stops.append({
                "id": r["id"], "truck_id": r["truck_id"], "location_id": r["location_id"],
                "date": r["date"], "start_time": r["start_time"] or None, "end_time": r["end_time"] or None,
                "gross_sales_cents": _num(r["gross_sales_cents"], int),
                "transactions_count": _num(r["transactions_count"], int),
                "precip_mm": _num(r["precip_mm"]), "event_flag": r["event_flag"] or "none",
                "sold_out_at": r["sold_out_at"] or None, "cancelled": r["cancelled"] == "true",
                "cancel_reason": r["cancel_reason"] or None,
            })
    return {
        "locations": [{"id": l["id"], "name": l["name"], "type": l["type"]} for l in vendor["locations"]],
        "trucks": [{"id": t["id"], "capacity_per_hour": t["capacity_per_hour"]} for t in vendor["trucks"]],
        "stops": stops,
    }


def truth(slug):
    return json.loads((FIXTURES / slug / "truth.json").read_text())


@pytest.fixture(scope="session")
def histories():
    from regulars_forecast import History
    return {slug: History.from_dict(fixture_request(slug)) for slug in SLUGS}


@pytest.fixture(scope="session")
def calibrations(histories):
    """Calibration takes a while, so each fixture is calibrated once per test run."""
    from regulars_forecast import calibrate
    return {slug: calibrate(h, as_of=AS_OF, seed=7) for slug, h in histories.items()}
