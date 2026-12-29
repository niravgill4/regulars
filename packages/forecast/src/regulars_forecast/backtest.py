"""Hold out the latest weeks, forecast them, and compare (build prompt 6.1, 6.2)."""
import math

import numpy as np

from .simulation import widen

HOLDOUT_WEEKS = 8
HOLDOUT_SHARE = 0.25
FAR_BELOW_TARGET = 0.60
TARGET_COVERAGE = 0.75


def split(stops: list) -> tuple[list, list]:
    """Last 8 weeks or last 25% of stops, whichever is more, but never more than half."""
    ordered = sorted(stops, key=lambda s: s.date)
    if not ordered:
        return [], []
    last = ordered[-1].date
    recent = sum((last - s.date).days < HOLDOUT_WEEKS * 7 for s in ordered)
    size = min(max(recent, math.ceil(HOLDOUT_SHARE * len(ordered))), len(ordered) // 2)
    if size == 0:
        return ordered, []
    cut = ordered[-size].date
    return [s for s in ordered if s.date < cut], [s for s in ordered if s.date >= cut]


def _coverage(draws: np.ndarray, actual: np.ndarray) -> float:
    low, high = np.percentile(draws, [10, 90], axis=0)
    return float(np.mean((actual >= low - 1e-9) & (actual <= high + 1e-9)))


def score(draws: np.ndarray, actual: np.ndarray, usable: np.ndarray | None = None) -> dict:
    """draws is (D, weeks). Weeks marked unusable are left out, and weeks with nothing sold
    are left out of the percentage errors."""
    if usable is not None:
        draws, actual = draws[:, usable], actual[usable]
    if not len(actual):
        return {"mape": None, "bias": None, "coverage": None}
    middle = np.median(draws, axis=0)
    sold = actual > 0
    error = (middle[sold] - actual[sold]) / actual[sold]
    return {"mape": float(np.abs(error).mean()) if sold.any() else None,
            "bias": float(error.mean()) if sold.any() else None,
            "coverage": _coverage(draws, actual)}


def widening(draws: np.ndarray, actual: np.ndarray) -> float:
    """How much to stretch the ranges when far fewer weeks than intended fell inside them."""
    if _coverage(draws, actual) >= FAR_BELOW_TARGET:
        return 1.0
    for factor in np.arange(1.1, 5.01, 0.1):
        if _coverage(widen(draws, float(factor)), actual) >= TARGET_COVERAGE:
            return round(float(factor), 1)
    return 5.0
