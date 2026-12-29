import numpy as np
import pytest

from conftest import AS_OF
from regulars_forecast import backtest
from regulars_forecast.calibration import data_state


def test_holdout_is_the_last_8_weeks_or_the_last_quarter_of_stops_whichever_is_more(histories):
    h = histories["office-lunch"]
    train, holdout = backtest.split(h.stops)
    assert max(s.date for s in train) < min(s.date for s in holdout)
    last = max(s.date for s in h.stops)
    eight_weeks = [s for s in h.stops if (last - s.date).days < 56]
    quarter = int(np.ceil(0.25 * len(h.stops)))
    assert len(holdout) == max(len(eight_weeks), quarter)


def test_scores_by_hand():
    # Two weeks, three draws each. Medians 100 and 200, actuals 125 and 160.
    draws = np.array([[90, 180], [100, 200], [110, 220]], dtype=float)
    s = backtest.score(draws, np.array([125.0, 160.0]))
    assert s["mape"] == pytest.approx((25 / 125 + 40 / 160) / 2)
    assert s["bias"] == pytest.approx((-25 / 125 + 40 / 160) / 2)
    assert s["coverage"] == 0.0


def test_weeks_with_no_actual_sales_are_left_out_of_the_percentage_error():
    draws = np.array([[10.0, 0.0], [10.0, 0.0]])
    assert backtest.score(draws, np.array([10.0, 0.0]))["mape"] == 0.0


def test_ranges_are_widened_only_when_coverage_is_far_below_target():
    draws = np.linspace(90, 110, 101)[:, None].repeat(8, axis=1)
    inside = np.full(8, 100.0)
    assert backtest.widening(draws, inside) == 1.0
    far = np.full(8, 130.0)
    k = backtest.widening(draws, far)
    assert k > 1
    widened = backtest.widen(draws, k)
    assert np.percentile(widened[:, 0], 90) >= 130 - 1e-6


@pytest.mark.parametrize("weeks,stops,locations,mape,state", [
    (7, 40, 3, 0.1, "learning"),
    (20, 19, 3, 0.1, "learning"),
    (8, 20, 2, 0.1, "basic"),
    (12, 30, 3, 0.24, "ready"),
    (12, 30, 3, 0.25, "basic"),
    (12, 30, 2, 0.1, "basic"),
    (11, 30, 3, 0.1, "basic"),
    (12, 29, 3, 0.1, "basic"),
    (12, 30, 1, 0.1, "basic"),
])
def test_data_thresholds(weeks, stops, locations, mape, state):
    assert data_state(weeks, stops, locations, mape) == state
