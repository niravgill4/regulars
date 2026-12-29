"""Regulars and repeat visits, measured from card codes (docs/FORECAST.md, "Card visits").

A code stands for a card type and last 4 digits, so different people can share one. Counting
codes as people would turn passers-by into regulars. Each type has only 10,000 endings, though,
and how full they are says how often codes are shared, which can be undone.

Nothing here is fitted to the choice model or changes a forecast, and nothing is kept.
"""
from datetime import date, timedelta

import numpy as np

from .data import History
from .priors import load_priors

SEED = 7
ENDINGS = 10_000   # last 4 digits


def decollide(shares, used, on_one, on_two, endings=ENDINGS):
    """How many people are behind the codes, and how many of them came on 1 and on 2 days.

    shares is each card type's share of people, shape (..., types), and every type has endings
    codes of its own. used codes were seen at all, on_one on exactly one day and on_two on
    exactly two. People land on their type's endings at random, so the number on a code is
    Poisson with mean share * people / endings. A code seen on one day holds one 1-day person.
    A code seen on two holds one 2-day person, or two 1-day people who came on different days.
    """
    shares = np.asarray(shares, dtype=float)
    used = np.asarray(used, dtype=float)

    def used_by(people):
        return endings * -np.expm1(-shares * people[..., None] / endings).sum(axis=-1)

    # used_by rises with the number of people, so halve the gap until it is closed.
    low = used * 1.0
    high = np.maximum(low * 2, 1.0)
    while np.any(used_by(high) < used):
        high = high * 2
    for _ in range(60):
        middle = (low + high) / 2
        short = used_by(middle) < used
        low, high = np.where(short, middle, low), np.where(short, high, middle)
    people = (low + high) / 2

    per_code = shares * people[..., None] / endings
    alone = (shares * np.exp(-per_code)).sum(axis=-1)      # chance nobody else is on a person's code
    one_day = on_one / alone
    share_one_day = one_day / np.maximum(people, 1e-9)
    pairs = endings * (np.exp(-per_code) * (per_code * share_one_day[..., None]) ** 2 / 2).sum(axis=-1)
    two_days = (on_two - pairs) / alone
    return people, one_day, two_days


def _range(values, digits=0) -> dict:
    low, mid, high = np.percentile(values, [10, 50, 90])
    return {"p10": round(float(low), digits), "p50": round(float(mid), digits), "p90": round(float(high), digits)}


def _window(history: History, sales: dict, untyped: set, first: date, last: date) -> dict:
    """The stops and card sales from first to last."""
    run = [s for s in history.run_stops if first <= s.date <= last]
    coded = [s for s in run if sales.get(s.id)]
    days: dict = {}
    for stop in coded:
        for card in sales[stop.id]:
            days.setdefault(card, set()).add(stop.date)
    counted = [s for s in coded if s.transactions_count]
    orders = sum(s.transactions_count for s in counted)
    card_sales = sum(len(sales[s.id]) for s in coded)
    return {
        "stops": len(run), "coded": len(coded), "card_sales": card_sales,
        # Share of these sales whose export gave no card type: they have 10,000 codes of their own.
        "untyped": sum(card in untyped for s in coded for card in sales[s.id]) / max(card_sales, 1),
        "used": len(days),
        # How many codes were seen on exactly 1, 2, 3 ... days.
        "seen_on": np.bincount([len(d) for d in days.values()], minlength=3)[1:],
        "card_share": min(1.0, sum(len(sales[s.id]) for s in counted) / orders) if orders else None,
    }


def _why_not(window: dict, weeks: int, limits: dict) -> str | None:
    """Why these weeks can't support a figure, in words for the owner."""
    stops, coded = window["stops"], window["coded"]
    if not coded:
        return f"Your stops in the last {weeks} weeks have no card codes. Import recent sales and keep the card visits."
    if coded < limits["min_coverage"] * stops:
        return (f"{stops - coded} of your {stops} stops in the last {weeks} weeks have no card codes, "
                "so too many visits would be missed.")
    if coded < limits["min_stops"]:
        return f"Card figures need at least {limits['min_stops']} stops with card codes in the last {weeks} weeks."
    if window["card_sales"] < limits["min_card_sales"]:
        return (f"There are {window['card_sales']} card sales with a code in the last {weeks} weeks. "
                f"At least {limits['min_card_sales']} are needed.")
    # With types, sales spread over two or three sets of endings, about twice as many codes.
    if window["used"] >= limits["max_codes_used"] * ENDINGS * (2 - window["untyped"]):
        return "So many different cards paid that too many of them share codes to count people."
    return None


def _shares(place: np.ndarray, untyped: float, limits: dict) -> np.ndarray:
    """One mix of card types per draw, shape (draws, 4). The first column is the codes with no type."""
    def between(column, key):
        low, high = limits[key]
        return low + (high - low) * place[:, column]

    largest = between(0, "largest_card_type")
    second = (1 - largest) * between(1, "second_of_the_rest")
    typed = np.stack([largest, second, 1 - largest - second], axis=1)
    return np.concatenate([np.full((len(place), 1), untyped), (1 - untyped) * typed], axis=1)


def _draw(rng, window: dict, shares: np.ndarray) -> tuple:
    """Per draw: people, days, and the people and days that reach the bar for a regular."""
    seen_on = rng.poisson(window["seen_on"], (len(shares), len(window["seen_on"])))
    used = seen_on.sum(axis=1)
    days = seen_on @ np.arange(1, seen_on.shape[1] + 1)
    people, one_day, two_days = decollide(shares, used, seen_on[:, 0], seen_on[:, 1])
    regulars = np.maximum(people - one_day - two_days, 0.0)
    regular_days = np.maximum(days - one_day - 2 * two_days, 3 * regulars)
    return people, days, regulars, regular_days


def card_regulars(history: History, card_visits: list, learning: bool, untyped_cards: list = ()) -> dict:
    """card_visits is [{"stop_id", "cards": [...]}], one entry in cards for each card sale.
    A card is any label that is the same each time the same code paid. untyped_cards are the
    labels of codes made from the last 4 digits alone, with no card type."""
    untyped = set(untyped_cards)
    sales: dict = {}
    for row in card_visits:
        sales.setdefault(row["stop_id"], []).extend(row["cards"])

    limits = load_priors().cards
    weeks = limits["window_weeks"]
    span = timedelta(days=weeks * 7)

    def not_enough(reason):
        return {"status": "not_enough", "reason": reason}

    if learning or not history.run_stops:
        return not_enough("Still learning. Card figures need as much history as a forecast: 8 weeks and 20 stops.")
    last = history.run_stops[-1].date
    now = _window(history, sales, untyped, last - span + timedelta(days=1), last)
    reason = _why_not(now, weeks, limits)
    if reason:
        return not_enough(reason)

    rng = np.random.default_rng(SEED)
    draws = limits["draws"]
    # The same mix of card types for both windows in a draw, so they are compared fairly.
    mix = rng.uniform(0, 1, (draws, 2))
    people, days, regulars, regular_days = _draw(rng, now, _shares(mix, now["untyped"], limits))
    paying = regulars * rng.uniform(*limits["people_per_card"], draws)
    by_card = _range(paying)
    if by_card["p90"] > 2 * by_card["p10"] + limits["widest_extra"]:
        return not_enough("Too many of your customers' cards share codes to pin the number down.")

    share = now["card_share"]
    everyone = None
    if share is not None and share >= limits["min_card_share"]:
        everyone = _range(paying * (1 + rng.uniform(0, 1, draws) * (1 / share - 1)))

    visits_each = None
    if np.median(regulars) >= limits["min_regulars_to_describe"]:
        some = regulars > 0
        visits_each = _range(regular_days[some] / regulars[some] / (weeks / 4), 1)

    change = None
    earlier = _window(history, sales, untyped, last - 2 * span + timedelta(days=1), last - span)
    began = history.run_stops[0].date <= last - 2 * span + timedelta(days=7)
    steady = all(w["coded"] >= limits["min_coverage_to_compare"] * w["stops"] for w in (now, earlier))
    if began and steady and earlier["stops"] and not _why_not(earlier, weeks, limits):
        before = _draw(rng, earlier, _shares(mix, earlier["untyped"], limits))[2]
        if np.median(before) >= limits["min_regulars_to_describe"]:
            change = _range(regulars[before > 0] / before[before > 0] - 1, 3)

    assumptions = [
        f"A regular here is someone who came on 3 or more different days in {weeks} weeks.",
        "A card code is the card type and last 4 digits, so different cards can share one. "
        "The figures allow for that.",
        "One person can use two cards, and two people can use one.",
    ]
    if everyone:
        assumptions.append("For all customers, people who pay without a card code are assumed to come back "
                           "somewhere between never and as often as card payers.")
    if now["coded"] < now["stops"]:
        assumptions.append(f"{now['coded']} of your {now['stops']} stops in these weeks have card codes. "
                           "Visits at the others are missed.")
    return {
        "status": "ok", "from": (last - span + timedelta(days=1)).isoformat(), "to": last.isoformat(),
        "stops": now["stops"], "stops_with_cards": now["coded"], "card_sales": now["card_sales"],
        "card_share": None if share is None else round(share, 3),
        "paying_by_card": by_card, "all_customers": everyone,
        "repeat_visit_share": _range(np.clip(1 - people / np.maximum(days, 1), 0, 1), 3),
        "visits_per_4_weeks": visits_each, "change": change, "assumptions": assumptions,
    }
