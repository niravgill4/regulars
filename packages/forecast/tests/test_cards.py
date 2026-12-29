"""Regulars measured from card codes. Each made-up town has a known number of regulars, and
hands the engine only what the product keeps: which codes paid at which stop."""
from datetime import date, timedelta

import numpy as np
import pytest

from regulars_forecast import cards
from regulars_forecast.commands import answer

AS_OF = date(2026, 12, 28)
BRANDS = (0.6, 0.3, 0.1)   # three card types, each with its own 10,000 endings


def town(weeks=16, regulars=150, chance=0.25, one_timers=90, card_share=1.0, brands=(1.0,), seed=1,
         regulars_who_leave=0.0, every_stop_coded=1.0):
    """A truck out Monday to Friday. Returns (history, card_visits, people who came 3+ days in the last 8 weeks).

    With one entry in brands the export has no card type, so a code is just the 4 digits."""
    rng = np.random.default_rng(seed)

    def new_codes(n):
        return rng.choice(len(brands), n, p=brands) * 10_000 + rng.integers(0, 10_000, n)

    start = date(2026, 12, 27) - timedelta(days=weeks * 7 - 1)
    days = [start + timedelta(days=i) for i in range(weeks * 7)]
    days = [d for d in days if d.weekday() < 5]
    regular_codes = new_codes(regulars)
    leaves = rng.random(regulars) < regulars_who_leave
    came = np.zeros(regulars, dtype=int)
    last_window = days[-1] - timedelta(days=55)
    stops, visits = [], []
    for i, day in enumerate(days):
        here = (rng.random(regulars) < chance) & ~(leaves & (day >= last_window))
        if day >= last_window:
            came += here
        codes = np.concatenate([regular_codes[here], new_codes(one_timers)])
        stops.append({"id": f"s{i}", "truck_id": "t", "location_id": "a", "date": day.isoformat(),
                      "start_time": "11:00", "end_time": "14:00",
                      "transactions_count": int(round(len(codes) / card_share)), "gross_sales_cents": 100_000})
        if rng.random() < every_stop_coded:
            visits.append({"stop_id": f"s{i}", "cards": [int(c) for c in codes]})
    history = {"untyped": len(brands) == 1, "locations": [{"id": "a", "type": "office", "name": "Office"}],
               "trucks": [{"id": "t", "capacity_per_hour": None}], "stops": stops}
    return history, visits, int((came >= 3).sum())


def measure(history, visits):
    untyped = sorted({c for row in visits for c in row["cards"]}) if history["untyped"] else []
    status, out = answer({"command": "plan", "history": history, "as_of": AS_OF.isoformat(),
                          "card_visits": visits, "untyped_cards": untyped})
    assert status == "ok", out
    return out["card_regulars"]


def codes_seen_on_three_days(history, visits):
    """What counting codes as if they were people would say."""
    dates = {s["id"]: s["date"] for s in history["stops"]}
    first = (date(2026, 12, 25) - timedelta(days=55)).isoformat()
    seen: dict = {}
    for row in visits:
        if dates[row["stop_id"]] >= first:
            for code in row["cards"]:
                seen.setdefault(code, set()).add(dates[row["stop_id"]])
    return sum(len(d) >= 3 for d in seen.values())


def test_the_collision_correction_matches_a_worked_example():
    # One card type with 100 codes, one person per code on average, half coming 1 day and half 2 days. Then a code is
    # empty with chance 1/e, holds one day with chance 0.5/e and two days with chance 0.625/e
    # (one 2-day person, or two 1-day people who came on different days).
    e = np.exp(-1.0)
    people, one_day, two_days = cards.decollide([1.0], used=100 * (1 - e), on_one=50 * e, on_two=62.5 * e,
                                                endings=100)
    assert people == pytest.approx(100)
    assert one_day == pytest.approx(50)
    assert two_days == pytest.approx(50)


def test_two_card_types_each_have_their_own_endings():
    # 300 and 100 people on two types of 100 codes each, everyone coming once.
    used = 100 * (1 - np.exp(-3)) + 100 * (1 - np.exp(-1))
    people, one_day, two_days = cards.decollide([0.75, 0.25], used=used, on_one=300 * np.exp(-3) + 100 * np.exp(-1),
                                                on_two=100 * np.exp(-3) * 9 / 2 + 100 * np.exp(-1) / 2, endings=100)
    assert people == pytest.approx(400)
    assert one_day == pytest.approx(400)
    assert two_days == pytest.approx(0, abs=1e-6)


@pytest.mark.parametrize("kwargs", [
    dict(),                                       # no card type in the export
    dict(brands=BRANDS),
    dict(brands=(0.7, 0.28, 0.02)),
    dict(brands=BRANDS, one_timers=180, regulars=300),
    dict(brands=BRANDS, one_timers=15, regulars=40),
])
def test_the_range_holds_the_true_number_of_regulars(kwargs):
    inside, ratios = 0, []
    for seed in range(20):
        history, visits, truth = town(seed=seed, **kwargs)
        people = measure(history, visits)["paying_by_card"]
        inside += people["p10"] <= truth <= people["p90"]
        ratios.append(people["p50"] / truth)
    # A P10 to P90 range should hold the truth about 8 times in 10.
    assert inside >= 15
    assert np.median(ratios) == pytest.approx(1, abs=0.15)


def test_counting_codes_as_people_would_have_been_far_too_high():
    naive_error, found_error = [], []
    for seed in range(10):
        history, visits, truth = town(seed=seed)
        naive_error.append(codes_seen_on_three_days(history, visits) - truth)
        found_error.append(measure(history, visits)["paying_by_card"]["p50"] - truth)
    assert np.mean(naive_error) > 0.3 * 150
    assert abs(np.mean(found_error)) < np.mean(naive_error) / 3


def test_passers_by_who_share_codes_are_not_regulars():
    history, visits, truth = town(regulars=0)
    assert truth == 0 and codes_seen_on_three_days(history, visits) > 30
    found = measure(history, visits)
    assert found["paying_by_card"]["p50"] <= 10 and found["paying_by_card"]["p90"] <= 30
    assert found["repeat_visit_share"]["p50"] <= 0.05


def test_repeat_visit_share_is_the_share_of_card_sales_by_people_seen_before():
    history, visits, _ = town(regulars=100, chance=0.5, one_timers=20)
    found = measure(history, visits)
    # 40 service days: 100 regulars make about 2,000 visits, 100 of them first ones; 800 one-timers.
    assert found["repeat_visit_share"]["p50"] == pytest.approx(1900 / 2800, abs=0.05)
    # Half of 5 days a week, over 4 weeks.
    assert found["visits_per_4_weeks"]["p50"] == pytest.approx(10, rel=0.1)


def test_customers_without_a_card_code_widen_the_top_of_the_range():
    history, visits, _ = town(card_share=0.5)
    found = measure(history, visits)
    assert found["card_share"] == pytest.approx(0.5, abs=0.01)
    by_card, everyone = found["paying_by_card"], found["all_customers"]
    # From "nobody paying cash is a regular" to "cash payers come back as often as card payers".
    assert everyone["p10"] >= by_card["p10"]
    assert everyone["p50"] == pytest.approx(1.5 * by_card["p50"], rel=0.15)
    assert everyone["p90"] >= 1.7 * by_card["p50"]


def test_no_whole_customer_figure_when_very_few_sales_carry_a_code():
    history, visits, _ = town(card_share=0.1, one_timers=30, regulars=80)
    found = measure(history, visits)
    assert found["status"] == "ok" and found["all_customers"] is None
    assert found["paying_by_card"]["p50"] > 0


def test_shows_regulars_leaving():
    history, visits, _ = town(regulars_who_leave=0.5)
    change = measure(history, visits)["change"]
    assert change["p90"] < -0.2


def test_no_change_figure_without_eight_earlier_weeks_of_codes():
    history, visits, _ = town(weeks=10)
    found = measure(history, visits)
    assert found["status"] == "ok" and found["change"] is None


def test_no_change_figure_when_one_window_is_missing_more_codes_than_the_other():
    history, visits, _ = town()
    assert measure(history, visits)["change"] is not None
    dates = {s["id"]: s["date"] for s in history["stops"]}
    earlier = [row for row in visits if "2026-09-05" <= dates[row["stop_id"]] <= "2026-10-31"]
    gaps = [row for row in earlier[::7]]   # about 1 stop in 7: enough for a figure, not for a comparison
    found = measure(history, [row for row in visits if row not in gaps])
    assert found["status"] == "ok" and found["change"] is None


@pytest.mark.parametrize("kwargs, words", [
    (dict(weeks=6), "8 weeks"),
    (dict(one_timers=2, regulars=10), "card sales"),
    (dict(every_stop_coded=0.5), "no card codes"),
    (dict(one_timers=200), "share codes"),
])
def test_says_so_instead_of_guessing_when_the_data_is_thin(kwargs, words):
    history, visits, _ = town(**kwargs)
    found = measure(history, visits)
    assert found["status"] == "not_enough"
    assert words in found["reason"]
    assert "paying_by_card" not in found


def test_nothing_is_said_about_cards_unless_card_visits_are_sent():
    history, _, _ = town()
    status, out = answer({"command": "plan", "history": history, "as_of": AS_OF.isoformat()})
    assert status == "ok" and "card_regulars" not in out


def test_the_same_data_gives_the_same_ranges_in_order():
    history, visits, _ = town(card_share=0.6)
    first, again = measure(history, visits), measure(history, visits)
    assert first == again
    for key in ("paying_by_card", "all_customers", "repeat_visit_share", "visits_per_4_weeks", "change"):
        low, mid, high = (first[key][p] for p in ("p10", "p50", "p90"))
        assert low <= mid <= high, key
    assert 0 <= first["repeat_visit_share"]["p10"] and first["repeat_visit_share"]["p90"] <= 1
    assert first["assumptions"]


def test_badly_formed_card_visits_are_refused():
    history, _, _ = town(weeks=8)
    status, out = answer({"command": "plan", "history": history, "card_visits": [{"stop_id": "s0"}]})
    assert status == "bad_request" and out["error"]["code"] == "invalid_request"
