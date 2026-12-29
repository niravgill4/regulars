"""History shapes the fixtures never produce. Found by an independent review."""
from dataclasses import replace
from datetime import date, timedelta

import numpy as np
import pytest

from conftest import AS_OF, fixture_request, truth
from regulars_forecast import History, ParamSet, Plan, calibrate, forecast, simulate, summarize
from regulars_forecast.calibration import _regulars
from regulars_forecast.fitting import Design
from regulars_forecast.priors import load_priors
from regulars_forecast.sales import Cancellations


def day_of(stops, weeks=2, start=date(2026, 10, 5), **extra):
    """A history with the same stops every weekday. stops is [(location, start, end)]."""
    rows = []
    for i in range(weeks * 7):
        day = start + timedelta(days=i)
        if day.weekday() < 5:
            for lid, begin, end in stops:
                rows.append({"id": f"{len(rows)}", "truck_id": "T", "location_id": lid, "date": day.isoformat(),
                             "start_time": begin, "end_time": end, "transactions_count": 20,
                             "gross_sales_cents": 24000, **extra})
    return History.from_dict({"locations": [{"id": l, "type": "office"} for l in ("A", "B")],
                              "trucks": [{"id": "T", "capacity_per_hour": 30}], "stops": rows})


def test_counts_without_sales_forecast_orders_and_no_revenue():
    request = fixture_request("office-lunch")
    for s in request["stops"]:
        s["gross_sales_cents"] = None
    history = History.from_dict(request)
    c = calibrate(history, as_of=AS_OF, seed=7, draws=100)
    assert c.record["mape_revenue"] is None and c.record["mape_regular_visits"] is not None
    assert "no_sales_figures" in c.limitations and "revenue_only" not in c.limitations
    weekly = forecast(history, c)["weekly"]
    assert weekly["revenue_cents"] is None and weekly["orders"]["p50"] > 0


def test_weeks_with_a_missing_figure_are_left_out_of_that_score():
    request = fixture_request("brewery-event")
    for s in request["stops"][-3:]:
        s["gross_sales_cents"] = None
    c = calibrate(History.from_dict(request), as_of=AS_OF, seed=7, draws=100)
    assert c.record["mape_revenue"] < 0.3 and c.range_widening == 1.0


def test_revenue_only_stops_are_not_taken_as_sold_out_or_capped():
    # $900 a stop is 75 pseudo-orders, over the 60 the truck could serve in 2 hours.
    h = day_of([("A", "11:00", "13:00")], transactions_count=None, gross_sales_cents=90000)
    assert not Design(h, h.run_stops, ["all_regulars"]).censored.any()
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(50)
    crowd = replace(params, size=params.size * 20)
    out = simulate(h, crowd, Plan.current(h, as_of=date(2026, 10, 19)), weeks=1, seed=1)
    assert out.unmet_orders.sum() == 0


def test_two_stops_in_a_day_are_both_kept_in_the_plan():
    h = day_of([("A", "09:00", "11:00"), ("B", "11:00", "14:00")])
    plan = Plan.current(h, as_of=date(2026, 10, 19))
    assert sum(s.high - s.low for s in plan.slots) == pytest.approx(10)


def test_overlapping_stops_on_a_weekday_are_alternatives():
    h = History.from_dict(fixture_request("office-lunch"))  # 11:00 at one office, 11:30 at the other
    plan = Plan.current(h, as_of=AS_OF)
    assert len({s.group for s in plan.slots}) == 5


def test_planned_and_future_stops_are_not_history():
    request = fixture_request("route-rotating")
    base = calibrate(History.from_dict(request), as_of=AS_OF).record["data_stops_used"]
    template = request["stops"][0]
    for i in range(1, 30):
        request["stops"].append({**template, "id": f"future{i}", "date": (AS_OF + timedelta(days=i)).isoformat()})
    request["stops"].append({**template, "id": "unlogged", "date": "2026-12-27",
                             "transactions_count": None, "gross_sales_cents": None})
    history = History.from_dict(request)
    c = calibrate(history, as_of=AS_OF)
    assert c.record["data_stops_used"] == base and c.data_state == "learning"
    assert max(s.date for s in history.up_to(AS_OF).stops) <= AS_OF
    assert all(s.ran or s.cancelled for s in history.up_to(AS_OF).stops)


def test_light_rain_cancellations_still_count():
    request = fixture_request("office-lunch")
    for s in request["stops"][::3]:
        s.update(cancelled=True, cancel_reason="weather", precip_mm=6.0,
                 transactions_count=None, gross_sales_cents=None)
    h = History.from_dict(request)
    assert Cancellations.fit(h, h.location_ids, load_priors()).other.min() > 0.25


def test_no_trend_when_there_is_nothing_to_compare_with():
    h = day_of([("A", "11:00", "14:00")], weeks=2)
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(20)
    assert _regulars(h, params)["trend"] is None


def test_widening_leaves_stops_alone_and_respects_capacity():
    h = day_of([("A", "11:00", "14:00")], weeks=8)
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(200)
    out = simulate(h, replace(params, size=params.size * 3), Plan.current(h, as_of=date(2026, 11, 30)),
                   weeks=4, seed=1)
    plain, wide = summarize(out)["weekly"], summarize(out, widening=5.0)["weekly"]
    assert wide["stops"] == plain["stops"]
    assert wide["orders"]["p90"] <= 5 * 90
    assert wide["revenue_cents"]["p90"] > plain["revenue_cents"]["p90"]


def test_location_figures_are_named_as_averages():
    h = day_of([("A", "11:00", "14:00")])
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(20)
    out = simulate(h, params, Plan.current(h, as_of=date(2026, 10, 19)), weeks=4, seed=1)
    assert set(summarize(out)["by_location"]["A"]) == {"average_weekly_revenue_cents", "average_weekly_orders"}


def test_a_forecast_run_later_knows_the_data_has_gone_stale(histories, calibrations):
    h, c = histories["brewery-event"], calibrations["brewery-event"]
    assert forecast(h, c)["stale"] is False
    later = forecast(h, c, as_of=AS_OF + timedelta(days=40))
    assert later["stale"] is True and "2026-12-27" in later["stale_message"]


def test_no_claim_about_prices_that_nothing_checked(calibrations):
    text = " ".join(calibrations["brewery-event"].assumptions)
    assert "did not change" not in text


def test_two_visits_to_one_place_in_a_day_both_build_habit():
    from regulars_forecast.params import Timeline, visit_probabilities
    h = day_of([("A", "09:00", "11:00"), ("A", "12:00", "14:00")], weeks=1)
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids)
    both = visit_probabilities(params, Timeline.from_stops(h, h.run_stops, h.location_ids))
    line = Timeline.from_stops(h, h.run_stops, h.location_ids)
    one_off = replace(line, active=np.array([[i != 1 for i in range(len(h.run_stops))]]))
    without_second = visit_probabilities(params, one_off)
    without_first = visit_probabilities(params, replace(line, active=np.array(
        [[i != 0 for i in range(len(h.run_stops))]])))
    # Next day's chance is higher after two visits than after either one alone.
    assert (both[..., 2] > without_second[..., 2]).all() and (both[..., 2] > without_first[..., 2]).all()
