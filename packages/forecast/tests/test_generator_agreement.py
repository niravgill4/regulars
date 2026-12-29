"""The engine, given the fixtures' true parameters, must explain the fixtures' order counts.

The generator draws each segment's visits as a binomial. If the engine's choice,
habit, rain and event rules match it, the standardised errors have mean 0 and
spread 1. This checks the engine without any fitting.
"""
import numpy as np
import pytest

from conftest import truth
from regulars_forecast import ParamSet, expected_orders


@pytest.mark.parametrize("slug", ["office-lunch", "brewery-event"])
def test_true_parameters_explain_the_orders(histories, slug):
    h = histories[slug]
    params = ParamSet.from_truth(truth(slug), h.location_ids)
    mu, var = expected_orders(params, h, h.run_stops, return_variance=True)
    z = []
    for stop, m, v in zip(h.run_stops, mu[0], var[0]):
        if stop.sold_out_at is None:
            z.append((stop.transactions_count - m) / np.sqrt(v))
    z = np.array(z)
    assert len(z) > 60
    assert abs(z.mean()) < 0.35
    assert 0.7 < z.std() < 1.3
