"""Calibration tests, written before the fitter (build prompt 0.3, 10.4, Phase 4).

Tolerances were chosen before the first fit:
- expected orders per stop: mean error 10% or less against the true expected orders
- rain effect (orders at 10 mm / dry orders): within 0.12
- ratio between two locations: within 15%
Daily order noise is about 13% per stop, so a fit on ~100 stops should do this.
"""
from dataclasses import replace
from datetime import date, timedelta

import numpy as np
import pytest
from scipy.optimize import minimize

from conftest import AS_OF, fixture_request, truth
from regulars_forecast import History, NotEnoughData, ParamSet, calibrate, expected_orders, forecast
from regulars_forecast import fit, share_standard_errors
from regulars_forecast.simulation import Plan, simulate, widen

FULL = ["office-lunch", "brewery-event"]


def reference_orders(params, h, location_id, precip, when=date(2026, 12, 30), start="17:00", event="none"):
    """Expected orders for one made-up stop after the history."""
    probe = h.probe_stop(location_id, when, start, precip_mm=precip, event_flag=event)
    return np.median(expected_orders(params, h, [probe])[:, 0])


@pytest.mark.parametrize("slug", FULL)
def test_recovers_expected_orders_per_stop(histories, calibrations, slug):
    h = histories[slug]
    true = expected_orders(ParamSet.from_truth(truth(slug), h.location_ids), h, h.run_stops)[0]
    got = np.median(expected_orders(calibrations[slug].params, h, h.run_stops), axis=0)
    cap = np.array([h.capacity(s) for s in h.run_stops])
    error = np.abs(np.minimum(got, cap) - np.minimum(true, cap)) / np.minimum(true, cap)
    assert error.mean() <= 0.10, error.mean()


@pytest.mark.parametrize("slug,start,when", [
    ("office-lunch", "11:00", date(2026, 12, 30)),   # Wednesday lunch
    ("brewery-event", "17:00", date(2027, 1, 1)),    # Friday evening
])
def test_recovers_the_rain_effect(histories, calibrations, slug, start, when):
    h = histories[slug]
    lid = h.location_ids[0]
    ratios = []
    for params in (ParamSet.from_truth(truth(slug), h.location_ids), calibrations[slug].params):
        wet = reference_orders(params, h, lid, 10.0, when, start)
        dry = reference_orders(params, h, lid, 0.0, when, start)
        ratios.append(wet / dry)
    assert abs(ratios[0] - ratios[1]) <= 0.12, ratios


@pytest.mark.parametrize("slug,i,j,start,when", [
    ("office-lunch", 0, 1, "11:00", date(2026, 12, 30)),
    ("brewery-event", 0, 2, "17:00", date(2027, 1, 1)),   # taproom v night market, Friday
])
def test_recovers_the_ratio_between_locations(histories, calibrations, slug, i, j, start, when):
    h = histories[slug]
    ratios = []
    for params in (ParamSet.from_truth(truth(slug), h.location_ids), calibrations[slug].params):
        a = reference_orders(params, h, h.location_ids[i], 0.0, when, start)
        b = reference_orders(params, h, h.location_ids[j], 0.0, when, start)
        ratios.append(a / b)
    assert abs(ratios[1] / ratios[0] - 1) <= 0.15, ratios


def test_recovers_known_effects_from_a_purpose_built_history():
    """An independent generator (written here, not using the engine) with one group."""
    rng = np.random.default_rng(42)
    w, e, loc_effect = 0.15, 0.6, {"A": 1.6, "B": 0.8}
    stops, day = [], date(2026, 1, 5)
    while len(stops) < 220:
        if day.weekday() < 5:
            lid = "A" if rng.random() < 0.5 else "B"
            precip = float(rng.exponential(6)) if rng.random() < 0.35 else 0.0
            flag = "nearby_event" if rng.random() < 0.25 else "none"
            u = -3.2 + loc_effect[lid] - w * max(0.0, precip - 1.0) + (e if flag != "none" else 0.0)
            orders = int(rng.binomial(300, 1 / (1 + np.exp(-u))))
            stops.append({"id": str(len(stops)), "truck_id": "T", "location_id": lid, "date": day.isoformat(),
                          "start_time": "11:00", "end_time": "14:00", "transactions_count": orders,
                          "gross_sales_cents": orders * 1100, "precip_mm": precip, "event_flag": flag})
        day += timedelta(days=1)
    h = History.from_dict({"locations": [{"id": "A", "type": "office"}, {"id": "B", "type": "street"}],
                           "trucks": [{"id": "T"}], "stops": stops})
    params = fit(h, h.run_stops, ["all_regulars"], seed=3).params
    at = lambda lid, p, ev: reference_orders(params, h, lid, p, day, "11:00", ev)
    sig = lambda u: 1 / (1 + np.exp(-u))
    true_rain = sig(-1.6 - w * 9) / sig(-1.6)
    assert at("A", 10.0, "none") / at("A", 0.0, "none") == pytest.approx(true_rain, abs=0.08)
    assert at("A", 0.0, "nearby_event") / at("A", 0.0, "none") == pytest.approx(sig(-1.0) / sig(-1.6), abs=0.12)
    assert at("A", 0.0, "none") / at("B", 0.0, "none") == pytest.approx(sig(-1.6) / sig(-2.4), rel=0.10)


def test_group_size_cannot_be_recovered_from_daily_totals(histories):
    """Why the next test fails: twice as many people who each come half as often
    produce daily totals that differ by far less than the day-to-day noise."""
    h = histories["office-lunch"]
    base = ParamSet.from_truth(truth("office-lunch"), h.location_ids)
    mu, var = expected_orders(base, h, h.run_stops, return_variance=True)
    doubled = base.with_sizes(base.size * 2)

    def gap(shifts):  # one base-utility shift per group, mean error in noise units
        other = expected_orders(doubled.with_b0(doubled.b0 + shifts), h, h.run_stops)
        return np.mean(np.abs(other - mu) / np.sqrt(var))

    found = minimize(gap, np.full(3, -0.8), method="Nelder-Mead", options={"maxiter": 600, "xatol": 1e-4})
    assert found.fun < 0.5, found.fun


@pytest.mark.parametrize("slug", FULL)
def test_the_split_into_groups_is_not_identified(histories, slug):
    """Cramer-Rao bound at the TRUE parameters: the best any unbiased fit could do."""
    h = histories[slug]
    params = ParamSet.from_truth(truth(slug), h.location_ids)
    se = share_standard_errors(params, h, h.run_stops)
    assert max(se) > 0.10, se


@pytest.mark.xfail(strict=True, raises=AssertionError, reason="Daily totals do not identify per-segment parameters. See docs/FORECAST.md.")
def test_recovers_the_true_segment_parameters(histories):
    """The literal reading of build prompt 10.4. It does not hold, and is kept visible."""
    h = histories["office-lunch"]
    names = ["office_worker", "loyal_local", "occasional"]
    params = fit(h, h.run_stops, names, seed=3).params
    true = truth("office-lunch")["segments"]
    for i, name in enumerate(names):
        assert np.median(params.size[:, i]) == pytest.approx(true[name]["N"], rel=0.25)
        assert np.median(params.w[:, i]) == pytest.approx(true[name]["w"], rel=0.5)
        assert np.median(params.loyalty[:, i]) == pytest.approx(true[name]["loyalty"], abs=0.15)


def test_the_check_accepts_a_split_that_the_data_can_pin_down(histories):
    """Two groups that never share a stop: their shares of visits follow from the order counts."""
    from dataclasses import replace
    h = histories["brewery-event"]
    two = truth("brewery-event")["segments"]
    params = ParamSet.from_truth({"segments": {"loyal_local": two["loyal_local"], "event_goer": two["event_goer"]}},
                                 h.location_ids)
    mask = np.zeros_like(params.mask)
    mask[0, :2] = True   # the first group only ever goes to the two breweries
    mask[1, 2:] = True   # the second only to the two events
    se = share_standard_errors(replace(params, mask=mask), h, h.run_stops)
    assert max(se) <= 0.10, se


# --- calibration records and data states (6.2, 6.3, 6.4) ---

def test_office_truck_is_basic_because_it_has_two_locations(calibrations):
    c = calibrations["office-lunch"]
    assert c.data_state == "basic" and c.record["status"] == "basic"
    assert c.record["data_locations_used"] == 2 and c.record["mape_revenue"] is not None


def test_brewery_truck_is_ready(calibrations):
    c = calibrations["brewery-event"]
    assert c.record["mape_revenue"] < 0.25
    assert c.data_state == "ready" and c.record["status"] == "ready"


def test_route_truck_is_still_learning_and_gets_no_numbers(histories, calibrations):
    c = calibrations["route-rotating"]
    assert c.data_state == "learning" and c.params is None
    assert c.missing["weeks"] == 2 and c.missing["stops"] > 0
    assert c.record["mape_revenue"] is None and c.record["coverage_p10_p90"] is None
    assert c.simple_averages["revenue_per_stop_cents"] > 0
    with pytest.raises(NotEnoughData):
        forecast(histories["route-rotating"], c)


@pytest.mark.parametrize("slug", FULL)
def test_record_has_every_field_and_sane_values(calibrations, slug):
    r = calibrations[slug].record
    assert set(r) >= {"run_at", "seed", "holdout_weeks", "mape_revenue", "mape_stops", "mape_regular_visits",
                      "coverage_p10_p90", "bias", "data_stops_used", "data_locations_used", "status"}
    assert r["holdout_weeks"] >= 8
    assert 0 <= r["mape_revenue"] < 1 and 0 <= r["coverage_p10_p90"] <= 1
    assert calibrations[slug].diagnostics["max_rhat"] < 1.2


def test_office_backtest_error_comes_from_stops_that_did_not_run(calibrations):
    """The holdout has weeks where 2 or 3 of 5 planned stops were called off. Nobody can know
    that in advance: the true parameters miss by as much. For the stops that did run, the error is small."""
    c = calibrations["office-lunch"]
    assert c.record["mape_revenue"] > 0.25 and "high_error" in c.limitations
    assert c.diagnostics["mape_revenue_for_stops_that_ran"] < 0.15


@pytest.mark.parametrize("slug", FULL)
def test_one_group_is_fitted_and_the_reason_is_given(calibrations, slug):
    c = calibrations[slug]
    assert c.params.segments == ["all_regulars"]
    assert c.groups["split"] is False and "daily totals" in c.groups["reason"]


@pytest.mark.parametrize("slug", FULL)
def test_every_parameter_has_a_range_inside_its_prior_bounds(calibrations, slug):
    ranges = calibrations[slug].parameter_ranges
    for name, r in ranges["all_regulars"].items():
        for v in (r.values() if "p50" not in r else [r]):
            assert v["p10"] <= v["p50"] <= v["p90"], name
    assert 0 <= ranges["all_regulars"]["price_sensitivity"]["p50"] <= 3


def test_same_history_and_seed_give_the_same_calibration(histories, calibrations):
    again = calibrate(histories["office-lunch"], as_of=AS_OF, seed=7)
    np.testing.assert_array_equal(again.params.b0, calibrations["office-lunch"].params.b0)
    assert again.record["mape_revenue"] == calibrations["office-lunch"].record["mape_revenue"]


def test_data_goes_stale_after_four_weeks_without_a_stop(histories):
    c = calibrate(histories["office-lunch"], as_of=AS_OF + timedelta(days=40), seed=7, draws=100)
    assert c.stale is True and c.record["status"] == "stale" and c.data_state == "basic"
    assert c.params is not None


def test_one_location_says_location_results_are_not_available():
    request = fixture_request("office-lunch")
    keep = request["locations"][0]["id"]
    request["stops"] = [s for s in request["stops"] if s["location_id"] == keep]
    c = calibrate(History.from_dict(request), as_of=AS_OF, seed=7, draws=100)
    assert c.data_state == "basic" and "single_location" in c.limitations


def test_revenue_only_history_is_fitted_and_flagged(calibrations):
    request = fixture_request("office-lunch")
    for s in request["stops"]:
        s["transactions_count"] = None
    c = calibrate(History.from_dict(request), as_of=AS_OF, seed=7, draws=100)
    assert "revenue_only" in c.limitations
    with_counts = calibrations["office-lunch"].record["mape_revenue"]
    assert c.record["mape_revenue"] == pytest.approx(with_counts, abs=0.1)
    assert c.record["mape_regular_visits"] is None
    weekly = forecast(History.from_dict(request), c)["weekly"]
    assert weekly["orders"] is None and weekly["regular_visits"] is None and weekly["revenue_cents"]["p50"] > 0


def test_weather_missing_from_history_is_reported():
    request = fixture_request("office-lunch")
    for s in request["stops"][:10]:
        s["precip_mm"] = None
    c = calibrate(History.from_dict(request), as_of=AS_OF, seed=7, draws=100)
    assert "missing_weather" in c.limitations


def test_forecast_gives_ranges_and_its_accuracy_record(histories, calibrations):
    out = forecast(histories["brewery-event"], calibrations["brewery-event"])
    r = out["weekly"]["revenue_cents"]
    assert 0 < r["p10"] < r["p50"] < r["p90"]
    assert out["calibration"]["mape_revenue"] == calibrations["brewery-event"].record["mape_revenue"]
    assert out["draws"] == 500 and out["assumptions"]
    assert set(out["retention"]) == {"4", "12"}


@pytest.mark.parametrize("slug", ["office-lunch", "brewery-event"])
def test_past_weeks_are_the_backtest_behind_the_coverage_figure(histories, calibrations, slug):
    record, past = calibrations[slug].record, calibrations[slug].weekly_sales["past"]
    assert len(past) == record["holdout_weeks"]
    inside = sum(w["p10"] <= w["actual_cents"] <= w["p90"] for w in past)
    assert inside == pytest.approx(record["coverage_p10_p90"] * record["holdout_weeks"], abs=1e-3)
    errors = [abs(w["p50"] - w["actual_cents"]) / w["actual_cents"] for w in past if w["actual_cents"]]
    assert np.mean(errors) == pytest.approx(record["mape_revenue"], abs=1e-3)
    weeks = [date.fromisoformat(w["week"]) for w in past]
    assert all(d.weekday() == 0 for d in weeks)
    assert all((b - a).days == 7 for a, b in zip(weeks, weeks[1:]))
    # The backtest scores 7 day blocks ending at the latest stop, each named by the Monday in it.
    stops = histories[slug].run_stops
    for i, (w, monday) in enumerate(zip(past, weeks)):
        end = stops[-1].date - timedelta(weeks=len(past) - 1 - i)
        assert 0 <= (end - monday).days < 7
        assert w["actual_cents"] == sum(s.gross_sales_cents for s in stops if 0 <= (end - s.date).days < 7)


def test_next_weeks_are_the_forecast_of_the_current_schedule(histories, calibrations):
    c, h = calibrations["brewery-event"], histories["brewery-event"]
    upcoming = c.weekly_sales["next"]
    assert upcoming[0]["week"] == "2026-12-28" and date.fromisoformat(upcoming[-1]["week"]).weekday() == 0
    assert len(upcoming) >= 12
    out = simulate(h, c.params, Plan.current(h, AS_OF), weeks=12, seed=c.seed)
    revenue = widen(out.revenue, c.range_widening)
    for i, week in enumerate(upcoming[:12]):
        expected = np.percentile(revenue[:, i], [10, 50, 90])
        assert [week["p10"], week["p50"], week["p90"]] == [round(float(v)) for v in expected]


def test_next_weeks_start_on_a_monday_and_use_the_same_draws_from_any_day(histories, calibrations):
    c, h = calibrations["brewery-event"], histories["brewery-event"]
    plan = Plan.current(h, date(2026, 12, 31))  # a Thursday
    late = replace(plan, slots=tuple(s for s in plan.slots if s.weekday >= 3))  # Thursday to Sunday
    out = simulate(h, c.params, late, weeks=3, seed=c.seed)
    # The days before the first Monday are left out, so each calendar week is the next block.
    assert out.first_monday == date(2027, 1, 4) and late.slots
    assert np.array_equal(out.monday_revenue[:, :2], out.revenue[:, 1:])


def test_no_sales_figures_means_no_weekly_sales():
    request = fixture_request("office-lunch")
    for stop in request["stops"]:
        stop["gross_sales_cents"] = None
    c = calibrate(History.from_dict(request), as_of=AS_OF, seed=7, draws=100)
    assert c.weekly_sales is None and c.to_dict()["weekly_sales"] is None


def test_learning_has_no_weekly_sales(calibrations):
    assert calibrations["route-rotating"].to_dict()["weekly_sales"] is None
