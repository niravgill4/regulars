"""The rules of the choice model (build prompt 5.3, 5.4, 5.8). Pure functions that work on arrays."""
from datetime import date

import numpy as np

WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
DAYPARTS = ("lunch", "evening")
SLOT_KEYS = tuple(f"{d}:{p}" for d in WEEKDAYS for p in DAYPARTS)
EVENING_STARTS_AT = "15:00"


def daypart(start_time: str | None) -> str:
    return "evening" if start_time is not None and start_time >= EVENING_STARTS_AT else "lunch"


def slot_key(day: date, start_time: str | None) -> str:
    return f"{WEEKDAYS[day.weekday()]}:{daypart(start_time)}"


def rain_penalty(w, precip_mm, threshold_mm):
    return w * np.maximum(0.0, precip_mm - threshold_mm)


def utility(*, b0, a, location_affinity, t, schedule_affinity, p, price_index, w, precip_mm,
            rain_threshold_mm, e, event, loyalty, habit, d=0.0, drive_minutes=0.0):
    """How attractive one stop is to one group. Not visiting is fixed at 0."""
    return (b0 + a * location_affinity + t * schedule_affinity - p * price_index
            - rain_penalty(w, precip_mm, rain_threshold_mm) + e * event + loyalty * habit
            - d * drive_minutes)


def choice_probabilities(utilities: np.ndarray) -> np.ndarray:
    """Multinomial logit over the last axis, against an outside option with utility 0.

    A closed stop has utility -inf and gets probability 0.
    """
    top = np.maximum(utilities.max(axis=-1, keepdims=True), 0.0)
    weights = np.exp(utilities - top)
    return weights / (np.exp(-top) + weights.sum(axis=-1, keepdims=True))


def habit_decay(value, days, half_life_days):
    return value * 0.5 ** (days / half_life_days)


def habit_update(value, probability):
    """Habit moves toward 1 by the chance of having visited."""
    return value + (1.0 - value) * probability


def carry_over(old, typical_new, carryover):
    """Affinity for a moved stop: keep a share of the old place, the rest is typical of the new."""
    return carryover * old + (1.0 - carryover) * typical_new


def moved_value(old, own, share, has_own: bool):
    """Pull or habit of a moved stop. A destination the truck already serves never draws
    less than it does now."""
    blend = carry_over(old, own, share)
    return np.maximum(own, blend) if has_own else blend
