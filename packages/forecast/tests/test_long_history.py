"""A long history has to be fitted in a time a free web host allows, and the quicker forward pass
must give what the plain day-by-day rule gives."""
from dataclasses import replace

import numpy as np
import pytest

from conftest import AS_OF
from regulars_forecast import History, ParamSet, calibrate, calibration, forecast, model
from regulars_forecast.params import Timeline, visit_probabilities
from regulars_forecast.scenario import plan_status


def day_by_day(params, line):
    """The choice rule of build prompt 5.3 and 5.4, one draw, group and stop at a time."""
    D, S, n = params.draws, len(params.segments), len(line.day)
    out = np.zeros((D, S, n))
    for d in range(D):
        active = line.active[min(d, len(line.active) - 1)]
        precip = line.precip[min(d, len(line.precip) - 1)]
        for s in range(S):
            habit, last = {}, {}
            for day in sorted(set(line.day.tolist())):
                today = [i for i in range(n) if line.day[i] == day]
                faded = lambda i: model.habit_decay(habit.get(line.location[i], 0.0),
                                                    day - last.get(line.location[i], 0), params.half_life[d, s])
                utilities = [model.utility(
                    b0=params.b0[d, s], a=params.a[d, s],
                    location_affinity=params.location_affinity[d, s, line.location[i]], t=params.t[d, s],
                    schedule_affinity=params.schedule_affinity[d, s, line.key[i]], p=params.p[d, s], price_index=0.0,
                    w=params.w[d, s], precip_mm=precip[i], rain_threshold_mm=params.rain_threshold_mm[d, s],
                    e=params.e[d, s], event=line.event[0, i], loyalty=params.loyalty[d, s], habit=faded(i))
                    if active[i] and params.mask[s, line.location[i], line.key[i]] else -np.inf for i in today]
                chance = model.choice_probabilities(np.array(utilities))
                for i, p in zip(today, chance):
                    out[d, s, i] = p
                    if active[i]:
                        habit[line.location[i]] = model.habit_update(faded(i), p)
                        last[line.location[i]] = day
    return out


@pytest.mark.parametrize("seed", range(12))
def test_the_forward_pass_follows_the_rule_day_by_day(seed):
    rng = np.random.default_rng(seed)
    D, S, L, n = 3, 2, 3, 40
    params = ParamSet(
        segments=["one", "two"], location_ids=["a", "b", "c"], size=np.ones((D, S)), b0=rng.normal(-2, 1, (D, S)),
        a=rng.random((D, S)) * 3, location_affinity=rng.dirichlet(np.ones(L), (D, S)), t=rng.random((D, S)),
        schedule_affinity=rng.random((D, S, len(model.SLOT_KEYS))), p=rng.random((D, S)),
        w=rng.random((D, S)) * 0.3, rain_threshold_mm=rng.random((D, S)) * 3, e=rng.normal(0, 0.5, (D, S)),
        loyalty=rng.random((D, S)), half_life=rng.random((D, S)) * 100 + 5, d=np.zeros((D, S)),
        dispersion=np.ones(D), mask=rng.random((S, L, len(model.SLOT_KEYS))) > (0.15 if seed % 3 == 0 else 0.0))
    line = Timeline(
        # Some days hold several stops, some one, with gaps between.
        day=np.sort(rng.integers(0, 45, n)) + 700_000, location=rng.integers(0, L, n),
        key=rng.integers(0, len(model.SLOT_KEYS), n), event=rng.integers(0, 2, (1, n)).astype(float),
        precip=rng.random((1, n)) * 6, active=rng.random((D if seed % 2 else 1, n)) > (0.1 if seed % 4 == 0 else 0),
        drive=np.zeros(n))
    np.testing.assert_allclose(visit_probabilities(params, line), day_by_day(params, line), atol=1e-12)


def test_a_long_history_is_fitted_on_its_most_recent_stops(histories, monkeypatch):
    history = histories["brewery-event"]
    monkeypatch.setattr(calibration, "MAX_FIT_STOPS", 60)
    seen = []
    real = calibration.fit
    monkeypatch.setattr(calibration, "fit", lambda h, stops, *a, **k: seen.append(len(stops)) or real(h, stops, *a, **k))
    got = calibrate(history, as_of=AS_OF, seed=7, draws=100)
    # Whole days, so a few more than the limit are fine. The backtest fit holds some back.
    assert 60 <= seen[-1] <= 62 and seen[0] < seen[-1] < len(history.run_stops)
    assert got.record["data_stops_used"] == seen[-1]
    since = history.run_stops[-seen[-1]].date
    assert any(f"most recent {seen[-1]} stops" in a and f"{since:%B} {since.day}, {since.year}" in a
               for a in got.assumptions), got.assumptions
    # The whole history still counts towards being ready, and the forecast still runs.
    assert got.data_state == "ready"
    assert forecast(history, got, weeks=4)["weekly"]["revenue_cents"]["p50"] > 0


def test_a_history_within_the_limit_is_used_whole(histories, calibrations):
    got = calibrations["brewery-event"]
    assert got.record["data_stops_used"] == len(histories["brewery-event"].run_stops)
    assert not any("most recent" in a for a in got.assumptions)


def test_a_place_last_served_before_the_fitted_window_is_not_passed_off_as_known(histories, monkeypatch):
    full = histories["brewery-event"]
    place, since = full.run_stops[0].location_id, full.run_stops[-50].date
    history = History(list(full.locations.values()), list(full.trucks.values()),
                      [s for s in full.stops if s.location_id != place or s.date < since])
    back = [{"type": "add_stop", "location_id": place, "weekday": "Mon", "start": "06:00", "end": "07:00"}]
    name = full.locations[place].name
    assert not any(name in r for r in plan_status(history, AS_OF, back)["confidence"]["reasons"])

    monkeypatch.setattr(calibration, "MAX_FIT_STOPS", 20)
    got = plan_status(history, AS_OF, back)["confidence"]
    assert got["level"] == "low"
    assert any(f"Your stops at {name} are older" in r for r in got["reasons"]), got["reasons"]
    assert not any(f"never logged a stop at {name}" in r for r in got["reasons"])
