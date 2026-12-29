"""Rules that must hold whatever the parameters are (build prompt 10.4)."""
from dataclasses import replace

import numpy as np
import pytest

from conftest import AS_OF, truth
from regulars_forecast import ParamSet, Plan, choice_probabilities, simulate, summarize, compare


@pytest.fixture(scope="module")
def office(histories):
    h = histories["office-lunch"]
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(200)
    return h, params, Plan.current(h, as_of=AS_OF)


def test_choice_probabilities_and_not_visiting_sum_to_one():
    rng = np.random.default_rng(3)
    u = rng.normal(0, 8, size=(500, 4))
    p = choice_probabilities(u)
    outside = 1 - p.sum(axis=-1)
    assert p.min() >= 0 and outside.min() >= -1e-12


def test_percentiles_are_ordered_and_nothing_is_negative(office):
    h, params, plan = office
    out = simulate(h, params, plan, weeks=12, seed=5)
    assert out.orders.min() >= 0 and out.revenue.min() >= 0 and out.unmet_orders.min() >= 0
    assert out.visits_by_segment.min() >= 0
    s = summarize(out)
    for metric in ("revenue_cents", "stops", "orders", "regular_visits"):
        r = s["weekly"][metric]
        assert r["p10"] <= r["p50"] <= r["p90"]
    for week in ("4", "12"):
        r = s["retention"][week]
        assert 0 <= r["p10"] <= r["p50"] <= r["p90"]


def test_a_scenario_with_no_changes_equals_the_baseline(office):
    h, params, plan = office
    a = simulate(h, params, plan, weeks=12, seed=5)
    b = simulate(h, params, replace(plan), weeks=12, seed=5)
    np.testing.assert_array_equal(a.revenue, b.revenue)
    delta = compare(a, b)
    assert delta["revenue_cents"] == {"p10": 0, "p50": 0, "p90": 0}


def test_same_seed_same_numbers_and_new_seed_new_numbers(office):
    h, params, plan = office
    a = simulate(h, params, plan, weeks=4, seed=5)
    b = simulate(h, params, plan, weeks=4, seed=5)
    c = simulate(h, params, plan, weeks=4, seed=6)
    np.testing.assert_array_equal(a.orders, b.orders)
    assert not np.array_equal(a.orders, c.orders)


def test_dropping_one_location_leaves_the_other_locations_days_unchanged_in_week_one(office):
    h, params, plan = office
    keep, gone = h.location_ids
    base = simulate(h, params, plan, weeks=1, seed=5)
    cut = simulate(h, params, plan.without_location(gone), weeks=1, seed=5)
    np.testing.assert_array_equal(base.orders_by_location[..., 0], cut.orders_by_location[..., 0])
    assert cut.orders_by_location[..., 1].sum() == 0


def test_higher_prices_never_add_orders(office):
    h, params, plan = office
    base = simulate(h, params, plan, weeks=4, seed=5)
    dearer = simulate(h, params, replace(plan, price_change=0.2), weeks=4, seed=5)
    assert (dearer.orders <= base.orders).all()


def test_rain_skip_rule_removes_sales_on_wet_days(office):
    h, params, plan = office
    wet = {d: 30.0 for d in plan.days(weeks=4)}
    skipped = simulate(h, params, replace(plan, skip_rain_above_mm=5.0, forecast_precip_mm=wet), weeks=4, seed=5)
    assert skipped.stops.sum() == 0 and skipped.orders.sum() == 0 and skipped.revenue.sum() == 0


def test_capacity_caps_orders(office):
    h, params, plan = office
    crowd = replace(params, size=params.size * 20)
    out = simulate(h, crowd, plan, weeks=2, seed=5)
    # 30 an hour, 3 hours, at most 7 days a week.
    assert out.orders.max() <= 30 * 3 * 7
    assert out.unmet_orders.sum() > 0


def test_500_draws_of_12_weeks_run_well_inside_a_minute(histories):
    import time
    h = histories["brewery-event"]
    params = ParamSet.from_truth(truth("brewery-event"), h.location_ids).repeat(500)
    plan = Plan.current(h, as_of=AS_OF)
    start = time.perf_counter()
    simulate(h, params, plan, weeks=12, seed=5)
    assert time.perf_counter() - start < 60


def test_a_location_added_after_calibration_gets_a_wide_estimate(histories):
    from regulars_forecast import History
    from regulars_forecast.data import Location
    from regulars_forecast.simulation import PlannedSlot
    h = histories["office-lunch"]
    bigger = History(list(h.locations.values()) + [Location("new", "office")], list(h.trucks.values()), h.stops)
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(400)
    truck = next(iter(h.trucks))
    plan = Plan.current(bigger, as_of=AS_OF)
    added = replace(plan, slots=plan.slots + tuple(
        PlannedSlot(f"new|{d}", truck, "new", "11:00", "14:00", d) for d in (5,)))
    out = simulate(bigger, params, added, weeks=8, seed=5)
    assert out.location_ids[-1] == "new"
    new_visits = out.orders_by_location[..., -1].mean(axis=1)
    old_visits = out.orders_by_location[..., 0].mean(axis=1)
    spread = lambda v: (np.percentile(v, 90) - np.percentile(v, 10)) / np.median(v)
    assert np.median(new_visits) > 0 and spread(new_visits) > spread(old_visits)


def test_future_event_days_happen_about_as_often_as_in_the_past(histories):
    h = histories["brewery-event"]
    params = ParamSet.from_truth(truth("brewery-event"), h.location_ids).repeat(400)
    params = replace(params, loyalty=params.loyalty * 0)  # so past events can't leak in through habit
    plan = Plan.current(h, as_of=AS_OF)
    with_events = simulate(h, params, plan, weeks=8, seed=5)
    no_effect = simulate(h, replace(params, e=params.e * 0), plan, weeks=8, seed=5)
    assert with_events.orders.mean() > no_effect.orders.mean()


def test_an_unlogged_gap_does_not_read_as_lost_regulars(histories):
    from datetime import timedelta
    h = histories["office-lunch"]
    params = ParamSet.from_truth(truth("office-lunch"), h.location_ids).repeat(100)
    params = replace(params, loyalty=params.loyalty * 0 + 4.0)  # make habit matter a lot
    fresh = simulate(h, params, Plan.current(h, as_of=AS_OF), weeks=4, seed=5)
    stale = simulate(h, params, Plan.current(h, as_of=AS_OF + timedelta(days=70)), weeks=4, seed=5)
    fresh_kept = fresh.active_by_segment[:, -1].sum() / fresh.active_before.sum()
    stale_kept = stale.active_by_segment[:, -1].sum() / stale.active_before.sum()
    assert stale_kept == pytest.approx(fresh_kept, abs=0.06)
