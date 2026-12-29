"""What-if changes mapped onto the plan (build prompt 5.7, 5.8). Written before the code."""
import json
import subprocess
import sys

import numpy as np
import pytest

from conftest import AS_OF, fixture_request
from regulars_forecast import History, NotEnoughData, calibrate
from regulars_forecast.errors import InvalidChange
from regulars_forecast.scenario import moved_value, plan_status, run_scenario

COPPER, TALL_PINE, NIGHT_MARKET = "Copper Hollow Brewhouse", "Tall Pine Brewing Taproom", "Mile High Night Market"
NEW_ID = "99999999-9999-4999-8999-999999999999"


def place(history, name):
    return next(l.id for l in history.locations.values() if l.name == name)


def with_new_location(kind="brewery"):
    request = fixture_request("brewery-event")
    request["locations"].append({"id": NEW_ID, "name": "Office Park", "type": kind})
    return History.from_dict(request)


@pytest.fixture(scope="module")
def brewery(histories, calibrations):
    h = histories["brewery-event"]
    cal = calibrations["brewery-event"]

    def run(changes, history=h):
        return run_scenario(history, cal, changes, weeks=12, as_of=AS_OF)

    return h, run


def test_no_changes_equals_the_baseline_exactly(brewery):
    _, run = brewery
    out = run([])
    assert out["scenario"] == out["baseline"]
    zero = {"p10": 0.0, "p50": 0.0, "p90": 0.0}
    assert out["delta"]["revenue_cents"] == zero and out["delta"]["stops"] == zero
    assert out["delta"]["retention"] == {"4": zero, "12": zero}
    assert all(row["effect"] == "unchanged" for row in out["by_location"].values())


def test_same_request_gives_the_same_numbers(brewery):
    h, run = brewery
    drop = [{"type": "drop_stop", "location_id": place(h, TALL_PINE), "weekday": "Thu"}]
    assert run(drop) == run(drop)


def test_dropping_a_day_takes_its_sales_away_and_leaves_places_on_other_days_alone(brewery):
    h, run = brewery
    out = run([{"type": "drop_stop", "location_id": place(h, TALL_PINE), "weekday": "Thu"}])
    assert out["delta"]["stops"]["p50"] < 0 and out["delta"]["revenue_cents"]["p50"] < 0
    rows = out["by_location"]
    assert rows[place(h, TALL_PINE)]["effect"] == "loses"
    # The fair only runs at weekends, so nothing about it changes.
    fair = rows[place(h, "Platte Street Weekend Fair")]
    assert fair["delta"]["revenue_cents"] == {"p10": 0.0, "p50": 0.0, "p90": 0.0} and fair["effect"] == "unchanged"


def test_dropping_a_stop_that_is_not_there_names_the_change(brewery):
    h, run = brewery
    with pytest.raises(InvalidChange) as error:
        run([{"type": "change_prices", "percent": 5},
             {"type": "drop_stop", "location_id": place(h, COPPER), "weekday": "Mon"}])
    assert error.value.index == 1 and "Copper Hollow Brewhouse" in str(error.value) and "Monday" in str(error.value)


def test_carryover_formula_keeps_a_share_of_the_old_place():
    assert moved_value(1.0, 0.2, 0.75, has_own=False) == pytest.approx(0.8)
    # A place with its own record never draws less than it does now.
    assert moved_value(0.1, 0.9, 0.75, has_own=True) == pytest.approx(0.9)
    assert moved_value(1.0, 0.2, 0.75, has_own=True) == pytest.approx(0.8)


def test_moving_a_stop_shifts_sales_and_states_the_carryover(brewery):
    h, run = brewery
    out = run([{"type": "move_stop", "from_location": place(h, "Platte Street Weekend Fair"),
                "to_location": place(h, COPPER), "weekday": "Sat"}])
    assert out["by_location"][place(h, "Platte Street Weekend Fair")]["effect"] == "loses"
    assert out["by_location"][place(h, COPPER)]["effect"] == "gains"
    assert out["assumption_values"]["carryover_percent_low"] == 60
    assert out["assumption_values"]["carryover_percent_high"] == 90
    assert any("60% to 90%" in line for line in out["assumptions"])
    assert abs(out["delta"]["stops"]["p50"]) < 0.3  # a move does not change how many stops there are


def test_a_move_to_a_brand_new_place_is_low_confidence_and_follows_the_old_crowd(brewery):
    h, run = brewery
    history = with_new_location()
    out = run([{"type": "move_stop", "from_location": place(history, TALL_PINE), "to_location": NEW_ID,
                "weekday": "Thu"}], history=history)
    assert out["confidence"]["level"] == "low" and any("Office Park" in r for r in out["confidence"]["reasons"])
    assert out["by_location"][NEW_ID]["scenario"]["revenue_cents"]["p50"] > 0
    assert out["by_location"][NEW_ID]["baseline"]["revenue_cents"]["p50"] == 0


def test_adding_a_new_place_adds_stops_and_is_low_confidence(brewery):
    history = with_new_location()
    _, run = brewery
    out = run([{"type": "add_stop", "location_id": NEW_ID, "weekday": "Mon", "start": "16:00", "end": "20:00"}],
              history=history)
    assert out["delta"]["stops"]["p50"] >= 0.5 and out["delta"]["revenue_cents"]["p50"] > 0
    assert out["confidence"]["level"] == "low"
    width = lambda r: (r["p90"] - r["p10"]) / max(r["p50"], 1)
    new = out["by_location"][NEW_ID]["scenario"]["revenue_cents"]
    known = out["by_location"][place(history, COPPER)]["scenario"]["revenue_cents"]
    assert width(new) > width(known)


def test_two_stops_at_once_are_refused(brewery):
    h, run = brewery
    with pytest.raises(InvalidChange) as error:
        run([{"type": "add_stop", "location_id": place(h, COPPER), "weekday": "Fri", "start": "18:00", "end": "20:00"}])
    assert error.value.index == 0


def test_higher_prices_never_add_orders_and_are_low_confidence(brewery):
    _, run = brewery
    out = run([{"type": "change_prices", "percent": 20}])
    assert out["delta"]["orders"]["p50"] <= 0 and out["confidence"]["level"] == "low"
    assert any("price" in line.lower() for line in out["assumptions"])


def test_a_strict_rain_rule_drops_stops(brewery):
    _, run = brewery
    out = run([{"type": "skip_weather_days", "threshold_mm": 0}])
    assert out["delta"]["stops"]["p50"] < 0 and out["assumption_values"]["rain_threshold_mm"] == 0


def test_new_hours_inside_the_same_part_of_the_day_say_what_the_model_can_tell(brewery):
    h, run = brewery
    out = run([{"type": "change_hours", "location_id": place(h, COPPER), "weekday": "Thu",
                "start": "17:00", "end": "22:00"}])
    assert any("lunch" in line and "evening" in line for line in out["assumptions"])
    assert abs(out["delta"]["orders"]["p50"]) < 0.5


def test_learning_vendors_get_no_scenario(histories, calibrations):
    with pytest.raises(NotEnoughData):
        run_scenario(histories["route-rotating"], calibrations["route-rotating"], [], weeks=12, as_of=AS_OF)


def test_a_single_location_has_no_regular_or_location_figures():
    request = fixture_request("office-lunch")
    keep = request["locations"][0]["id"]
    request["locations"] = request["locations"][:1]
    request["stops"] = [s for s in request["stops"] if s["location_id"] == keep]
    history = History.from_dict(request)
    cal = calibrate(history, as_of=AS_OF, seed=7, draws=100)
    out = run_scenario(history, cal, [{"type": "change_prices", "percent": 10}], weeks=4, as_of=AS_OF)
    assert out["delta"]["regular_visits"] is None and out["by_location"] == {}
    assert out["delta"]["retention"] == {"4": None, "12": None}
    assert out["delta"]["revenue_cents"] is not None


def test_plan_status_lists_the_weekly_pattern_and_what_learning_still_needs(histories):
    out = plan_status(histories["route-rotating"], as_of=AS_OF)
    assert out["missing"] == {"weeks": 2, "stops": 6}
    assert out["learning"] and {"truck_id", "location_id", "weekday", "start_time", "end_time", "share"} \
        <= set(out["slots"][0])
    assert out["simple_averages"]["stops"] > 0 and "after" not in out


def test_plan_status_shows_the_schedule_after_the_changes(histories):
    h = histories["brewery-event"]
    out = plan_status(h, as_of=AS_OF, changes=[
        {"type": "drop_stop", "location_id": place(h, TALL_PINE), "weekday": "Thu"}])
    thursday = lambda slots: {s["location_id"] for s in slots if s["weekday"] == "Thu"}
    assert place(h, TALL_PINE) in thursday(out["slots"]) and place(h, TALL_PINE) not in thursday(out["after"])
    assert out["confidence"] == {"level": "normal", "reasons": []}


def run_cli(payload):
    proc = subprocess.run([sys.executable, "-m", "regulars_forecast"], input=json.dumps(payload),
                          capture_output=True, text=True, timeout=300)
    return proc.returncode, json.loads(proc.stdout)


def test_scenario_over_json(calibrations):
    history = fixture_request("brewery-event")
    cal = calibrations["brewery-event"].to_dict()
    code, out = run_cli({"command": "scenario", "history": history, "calibration": cal,
                         "changes": [{"type": "change_prices", "percent": 10}], "weeks": 4, "as_of": "2026-12-28"})
    assert code == 0 and out["delta"]["revenue_cents"]["p10"] <= out["delta"]["revenue_cents"]["p90"]
    bad = [{"type": "drop_stop", "location_id": history["locations"][0]["id"], "weekday": "Mon"}]
    code, out = run_cli({"command": "plan", "history": history, "changes": bad, "as_of": "2026-12-28"})
    assert code == 1 and out["error"]["code"] == "invalid_change" and out["error"]["index"] == 0
