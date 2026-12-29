"""What-if changes mapped onto the plan (build prompt 5.7, 5.8). Written before the code."""
import json
import subprocess
import sys
from dataclasses import replace
from datetime import date

import numpy as np
import pytest

from conftest import AS_OF, fixture_request, truth
from regulars_forecast import History, NotEnoughData, ParamSet, calibrate
from regulars_forecast.params import Timeline, visit_probabilities
from regulars_forecast.errors import InvalidChange
from regulars_forecast.scenario import apply_changes, moved_value, plan_status, run_scenario
from regulars_forecast.simulation import Plan, simulate, widen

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


def test_better_share_counts_the_paired_draws_behind_the_difference(histories, calibrations, brewery):
    h, run = brewery
    cal = calibrations["brewery-event"]
    changes = [{"type": "change_prices", "percent": 3}]
    out = run(changes)
    plan = Plan.current(h, AS_OF)
    sides = [simulate(h, cal.params, p, weeks=12, seed=cal.seed).revenue.mean(axis=1)
             for p in (plan, apply_changes(h, plan, changes)[0])]
    raw = sides[1] - sides[0]
    # Stretched about the median like the published range, so the two always agree.
    delta = np.median(raw) + cal.range_widening * (raw - np.median(raw))
    expected = np.where(raw == 0, 0.5, (delta > 0) + 0.5 * (delta == 0)).mean()
    assert out["better_share"] == round(float(expected), 4) and 0 <= out["better_share"] <= 1
    assert run([])["better_share"] == 0.5


@pytest.mark.parametrize("changes", [[], [{"type": "change_prices", "percent": 100}],
                                     [{"type": "change_prices", "percent": -50}]])
def test_weekly_distribution_holds_the_draws_behind_the_typical_week(brewery, changes):
    _, run = brewery
    out = run(changes)
    d = out["weekly_distribution"]
    assert 24 <= len(d["baseline"]) == len(d["scenario"]) <= 40
    width, start = d["bin_cents"], d["start_cents"]
    step = width / 10 ** (len(str(width)) - 1)
    assert step in (1, 1.2, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8) and start % width == 0 and start >= 0
    edges = start + width * np.arange(len(d["baseline"]) + 1)
    for side in ("baseline", "scenario"):
        share = np.array(d[side])
        assert share.sum() == pytest.approx(1, abs=1e-4)
        reached = np.cumsum(share)
        for quantile, value in zip((0.1, 0.5, 0.9), out[side]["weekly"]["revenue_cents"].values()):
            # The bin where the running total passes the quantile holds the published figure.
            i = int(np.searchsorted(reached, quantile))
            assert edges[i] - width <= value <= edges[i + 1] + width


def test_no_sales_figures_means_no_share_or_distribution():
    request = fixture_request("brewery-event")
    for stop in request["stops"]:
        stop["gross_sales_cents"] = None
    history = History.from_dict(request)
    cal = calibrate(history, as_of=AS_OF, seed=7, draws=100)
    out = run_scenario(history, cal, [{"type": "change_prices", "percent": 10}], weeks=4, as_of=AS_OF)
    assert out["better_share"] is None and out["weekly_distribution"] is None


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


def lunch_and_evening():
    """The office truck, with an evening stop at the first office every Monday as well."""
    request = fixture_request("office-lunch")
    first = request["locations"][0]["id"]
    extra = [{**s, "id": s["id"] + "-evening", "start_time": "17:00", "end_time": "20:00"}
             for s in request["stops"] if s["location_id"] == first and date.fromisoformat(s["date"]).weekday() == 0]
    request["stops"] += extra
    return History.from_dict(request), first


def test_new_hours_change_only_the_stop_at_that_time_of_day():
    history, first = lunch_and_evening()
    out = plan_status(history, as_of=AS_OF, changes=[
        {"type": "change_hours", "location_id": first, "weekday": "Mon", "start": "18:00", "end": "21:00"}])
    hours = sorted(s["start_time"] for s in out["after"] if s["weekday"] == "Mon" and s["location_id"] == first)
    assert hours == ["11:00", "18:00"]


def test_a_moved_stop_builds_habit_with_the_destinations_other_stops(histories):
    history = histories["brewery-event"]
    params = ParamSet.from_truth(truth("brewery-event"), history.location_ids)
    here, other = history.location_ids[0], history.location_ids[1]
    moved = params.add_moved("moved:0", other, here, np.array([0.75]), has_own=True)
    days = np.array([date(2026, 1, 1).toordinal(), date(2026, 1, 3).toordinal()])
    line = lambda first: Timeline(
        day=days, location=np.array([moved.location_ids.index(first), 0]), key=np.array([6, 6]),
        event=np.zeros((1, 2)), precip=np.zeros((1, 2)), active=np.ones((1, 2), dtype=bool), drive=np.zeros(2),
        habit_at=np.array([0, 0]))
    apart = replace(line("moved:0"), habit_at=None)
    shared = visit_probabilities(moved, line("moved:0"))[0, :, 1]
    separate = visit_probabilities(moved, apart)[0, :, 1]
    assert (shared >= separate).all() and (shared > separate).any()


def test_a_rain_rule_needs_some_recorded_weather():
    request = fixture_request("brewery-event")
    for stop in request["stops"]:
        stop["precip_mm"] = None
    with pytest.raises(InvalidChange, match="weather"):
        plan_status(History.from_dict(request), as_of=AS_OF, changes=[{"type": "skip_weather_days", "threshold_mm": 1}])


def test_adding_a_stop_without_a_truck_is_a_problem_with_the_change():
    history = History.from_dict({"locations": [{"id": "a", "type": "office", "name": "A"}], "trucks": [], "stops": []})
    with pytest.raises(InvalidChange, match="truck"):
        plan_status(history, as_of=AS_OF, changes=[
            {"type": "add_stop", "location_id": "a", "weekday": "Mon", "start": "11:00", "end": "14:00"}])


def test_a_truck_that_alternates_between_two_places_can_settle_on_one(histories, calibrations):
    history = histories["office-lunch"]
    atrium, lobby = history.location_ids
    out = run_scenario(history, calibrations["office-lunch"], [
        {"type": "move_stop", "from_location": atrium, "to_location": lobby, "weekday": "Mon"}], as_of=AS_OF)
    assert out["by_location"][atrium]["effect"] == "loses" and out["by_location"][lobby]["effect"] == "gains"
    after = plan_status(history, as_of=AS_OF, changes=[
        {"type": "move_stop", "from_location": atrium, "to_location": lobby, "weekday": "Mon"}])["after"]
    monday = [s for s in after if s["weekday"] == "Mon"]
    assert {s["location_id"] for s in monday} == {lobby} and sum(s["share"] for s in monday) == pytest.approx(1)
