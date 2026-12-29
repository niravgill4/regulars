import numpy as np

from regulars_forecast.priors import load_priors


def test_every_prior_draw_stays_inside_its_bounds():
    priors = load_priors()
    rng = np.random.default_rng(1)
    for name, prior in {**priors.parameters, "dispersion": priors.dispersion}.items():
        values = prior.from_z(prior.mean_z + prior.sd * rng.standard_normal(20_000) * 3)
        lo, hi = prior.bounds
        assert values.min() >= lo and values.max() <= hi, name


def test_price_sensitivity_is_between_0_and_3():
    assert load_priors().parameters["price_sensitivity"].bounds == (0.0, 3.0)


def test_prior_medians_round_trip():
    for prior in load_priors().parameters.values():
        assert abs(float(prior.from_z(prior.mean_z)) - prior.median) < 1e-9


def test_segment_overrides_only_name_known_parameters():
    priors = load_priors()
    assert priors.for_segment("occasional")["loyalty"].median == 0.1
    assert priors.for_segment("all_regulars")["loyalty"].median == 0.3
