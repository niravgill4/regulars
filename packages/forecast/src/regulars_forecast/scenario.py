"""What-if changes mapped onto the plan (build prompt 5.7, 5.8). No language model is involved."""
import re
from dataclasses import replace
from datetime import date

import numpy as np

from .calibration import STALE_AFTER_DAYS, Calibration, _recent, _simple_averages, shortfall
from .data import History, hours_between
from .errors import InvalidChange, NotEnoughData
from .model import WEEKDAYS, daypart, moved_value
from .simulation import CARRYOVER, Move, Plan, PlannedSlot, _range, simulate, summarize, widen

__all__ = ["apply_changes", "moved_value", "plan_status", "run_scenario"]

DAY_NAMES = dict(zip(WEEKDAYS, ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")))
TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
# Smaller differences than these read as no change in the location table.
UNCHANGED_CENTS, UNCHANGED_ORDERS = 100, 0.1
# Histogram bins: a round width, so that there are 24 to 40 of them.
MIN_BINS, MAX_BINS = 24, 40
ROUND_STEPS = (1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8)


def _default_truck(history: History) -> str:
    counts = {t: sum(s.truck_id == t for s in history.run_stops) for t in history.trucks}
    return min(counts, key=lambda t: (-counts[t], t))


def _window(slot: PlannedSlot) -> tuple[int, int] | None:
    if slot.start_time is None or slot.end_time is None:
        return None
    begin = int(slot.start_time[:2]) * 60 + int(slot.start_time[3:])
    return begin, begin + int(hours_between(slot.start_time, slot.end_time) * 60)


def apply_changes(history: History, plan: Plan, changes: list) -> tuple[Plan, dict]:
    """The plan with the changes made, and what the answer has to own up to."""
    slots, moves = list(plan.slots), []
    price, rain = plan.price_change, plan.skip_rain_above_mm
    edited: list[tuple[int, PlannedSlot]] = []  # (change index, the slot it made)
    notes = {"new_places": [], "new_times": [], "old_places": [], "old_times": [], "hours": False, "price_percent": None, "rain_mm": None,
             "moved": False}
    # What the model learned from is the newest stops only, so a place last served before them is unseen to it.
    places_of = lambda h: {s.location_id for s in h.run_stops}
    times_of = lambda h: {(s.date.weekday(), daypart(s.start_time)) for s in h.run_stops}
    learned = _recent(history)
    served, served_times = places_of(learned), times_of(learned)
    ever, ever_times = places_of(history), times_of(history)

    for index, change in enumerate(changes):
        def fail(message):
            raise InvalidChange(index, message)

        def place(key):
            found = history.locations.get(change.get(key))
            if found is None:
                fail("Pick one of your locations.")
            return found

        def hours():
            start, end = change.get("start"), change.get("end")
            if not (isinstance(start, str) and isinstance(end, str) and TIME.match(start) and TIME.match(end)):
                fail("Give a start and an end time.")
            if start == end:
                fail("The end time must differ from the start time.")
            return start, end

        def day():
            if change.get("weekday") not in WEEKDAYS:
                fail("Pick a day of the week.")
            return WEEKDAYS.index(change["weekday"])

        def stops_at(location, weekday):
            truck = change.get("truck_id")
            return [s for s in slots if s.location_id == location.id and s.weekday == weekday
                    and (truck is None or s.truck_id == truck)]

        def must_stop_at(location, weekday):
            found = stops_at(location, weekday)
            if not found:
                fail(f"There is no {DAY_NAMES[WEEKDAYS[weekday]]} stop at {location.name or 'that location'}.")
            return found

        def new_ground(location, weekday, start):
            if location.id not in served:
                listed = notes["old_places" if location.id in ever else "new_places"]
                if location.name not in listed:
                    listed.append(location.name or "the new location")
            when = (weekday, daypart(start))
            if when not in served_times:
                notes["old_times" if when in ever_times else "new_times"].append(f"{DAY_NAMES[WEEKDAYS[weekday]]} {when[1]}")

        def at_that_time(found, start):
            """With lunch and evening stops at one place, new hours belong to the nearer one."""
            minutes = lambda t: int(t[:2]) * 60 + int(t[3:])
            out = []
            for truck in {s.truck_id for s in found}:
                mine = [s for s in found if s.truck_id == truck]
                nearest = min(mine, key=lambda s: (abs(minutes(s.start_time or "12:00") - minutes(start)), s.group))
                out += [s for s in mine if s.group == nearest.group]
            return out

        def swap(old, new):
            slots[slots.index(old)] = new
            edited.append((index, new))

        kind = change.get("type")
        if kind == "drop_stop":
            for slot in must_stop_at(place("location_id"), day()):
                slots.remove(slot)
        elif kind == "change_hours":
            location, weekday, (start, end) = place("location_id"), day(), hours()
            for slot in at_that_time(must_stop_at(location, weekday), start):
                swap(slot, replace(slot, start_time=start, end_time=end))
            new_ground(location, weekday, start)
            notes["hours"] = True
        elif kind == "move_stop":
            origin, target, weekday = place("from_location"), place("to_location"), day()
            if origin.id == target.id:
                fail("Pick a different place to move to.")
            # A truck that already alternates between the two places goes to the target every time.
            moving = must_stop_at(origin, weekday)
            key = f"moved:{index}"
            moves.append(Move(key, origin.id, target.id, weekday))
            for slot in moving:
                swap(slot, replace(slot, location_id=target.id, params_key=key,
                                   draws_key=slot.draws_key or origin.id))
                new_ground(target, weekday, slot.start_time)
            notes["moved"] = True
        elif kind == "add_stop":
            location, weekday, (start, end) = place("location_id"), day(), hours()
            if not history.trucks:
                fail("Add a truck first.")
            truck = change.get("truck_id") or _default_truck(history)
            if truck not in history.trucks:
                fail("Pick one of your trucks.")
            added = PlannedSlot(f"{truck}|{weekday}|add{index}", truck, location.id, start, end, weekday)
            slots.append(added)
            edited.append((index, added))
            new_ground(location, weekday, start)
        elif kind == "change_prices":
            percent = change.get("percent")
            if not isinstance(percent, (int, float)) or isinstance(percent, bool) or not -50 <= percent <= 100:
                fail("A price change is from -50 to 100 percent.")
            price, notes["price_percent"] = percent / 100.0, percent
        elif kind == "skip_weather_days":
            mm = change.get("threshold_mm")
            if not isinstance(mm, (int, float)) or isinstance(mm, bool) or not 0 <= mm <= 200:
                fail("The rain limit is from 0 to 200 mm.")
            if all(s.precip_mm is None for s in history.stops):
                fail("None of your stops has weather recorded, so a rain rule can't be tested.")
            rain, notes["rain_mm"] = float(mm), mm
        else:
            fail("That kind of change is not supported.")

    # A truck can't be at two places at once. Only stops the owner changed are checked,
    # and stops in one group are alternatives, so they never both happen.
    for index, slot in edited:
        if slot not in slots:
            continue
        mine = _window(slot)
        for other in slots:
            theirs = _window(other)
            if other is slot or other.truck_id != slot.truck_id or other.weekday != slot.weekday \
                    or other.group == slot.group or mine is None or theirs is None:
                continue
            if mine[0] < theirs[1] and theirs[0] < mine[1]:
                where = history.locations[other.location_id].name or "another location"
                raise InvalidChange(index, f"That overlaps your {DAY_NAMES[WEEKDAYS[slot.weekday]]} stop at {where}.")

    return replace(plan, slots=tuple(slots), moves=tuple(moves), price_change=price,
                   skip_rain_above_mm=rain), notes


def _confidence(history: History, notes: dict) -> dict:
    reasons = [f"You have never logged a stop at {name}, so it is judged from your other stops."
               for name in notes["new_places"]]
    reasons += [f"You have no record of {when} service, so that part is a rough guess."
                for when in dict.fromkeys(notes["new_times"])]
    reasons += [f"Your stops at {name} are older than the ones the model learns from, so it is judged "
                "from your other stops." for name in notes["old_places"]]
    reasons += [f"Your {when} stops are older than the ones the model learns from, so that part is a rough guess."
                for when in dict.fromkeys(notes["old_times"])]
    if notes["price_percent"] is not None:
        reasons.append("Your records hold no price changes, so how people react to one is assumed.")
    if notes["rain_mm"] is not None and any(s.precip_mm is None for s in history.run_stops):
        reasons.append("Some stops have no weather recorded, so the rain rule is less certain.")
    return {"level": "low" if reasons else "normal", "reasons": reasons}


def _assumptions(notes: dict) -> tuple[list, dict]:
    lines, values = [], {}
    if notes["moved"]:
        low, high = (round(100 * v) for v in CARRYOVER)
        values.update(carryover_percent_low=low, carryover_percent_high=high)
        lines.append(f"When a stop moves, {low}% to {high}% of the pull of the old place is assumed to move "
                     "with it. Your records can't measure this.")
    if notes["new_places"]:
        lines.append("A place with no stops yet is judged from your other stops, with a much wider range.")
    if notes["old_places"]:
        lines.append("A place with no recent stops is judged from your other stops, with a much wider range.")
    if notes["price_percent"] is not None:
        values["price_change_percent"] = notes["price_percent"]
        lines.append(f"Prices change by {notes['price_percent']:g}%. The average order moves by the same share, "
                     "and how often people come changes too.")
    if notes["rain_mm"] is not None:
        values["rain_threshold_mm"] = notes["rain_mm"]
        lines.append(f"The truck stays home on days with more than {notes['rain_mm']:g} mm of rain. "
                     "Those days have no sales and no visits.")
    if notes["hours"]:
        lines.append("The model only tells lunch (before 3 pm) from evening. New hours within the same part "
                     "of the day change only how many orders the truck can serve.")
    return lines, values


def _slots(plan: Plan) -> list:
    return [{"truck_id": s.truck_id, "location_id": s.location_id, "weekday": WEEKDAYS[s.weekday],
             "start_time": s.start_time, "end_time": s.end_time, "share": round(s.high - s.low, 3)}
            for s in sorted(plan.slots, key=lambda s: (s.weekday, s.start_time or "", s.location_id, s.truck_id))]


def plan_status(history: History, as_of: date, changes: list | None = None) -> dict:
    """The weekly pattern, what Learning still needs and the simple averages. Fits nothing,
    so it is quick. With changes, also checks them and returns the pattern afterwards."""
    history = history.up_to(as_of)
    missing = shortfall(history)
    last = history.run_stops[-1].date if history.run_stops else None
    plan = Plan.current(history, as_of)
    out = {"missing": missing, "learning": any(missing.values()),
           "stale": last is not None and (as_of - last).days >= STALE_AFTER_DAYS,
           "last_stop_date": None if last is None else last.isoformat(),
           "simple_averages": _simple_averages(history), "slots": _slots(plan)}
    if changes is not None:
        after, notes = apply_changes(history, plan, changes)
        out.update(after=_slots(after), confidence=_confidence(history, notes))
    return out


def _stretched(before: np.ndarray, after: np.ndarray, widening: float) -> np.ndarray:
    """The paired difference of two (draws,) arrays, stretched like the forecasts."""
    delta = after - before
    middle = np.median(delta)
    return middle + widening * (delta - middle)


def _better_share(before: np.ndarray, after: np.ndarray, widening: float) -> float:
    """Share of draws where the change sells more, from the same differences as the delta range.
    A draw where the two sell the same counts half."""
    delta = _stretched(before, after, widening)
    won = np.where(after == before, 0.5, (delta > 0) + 0.5 * (delta == 0))
    return round(float(won.mean()), 4)


def _distribution(baseline: np.ndarray, scenario: np.ndarray) -> dict:
    """Histograms of one week's sales over every draw and week, with the same bins for both."""
    low = min(baseline.min(), scenario.min())
    high = max(baseline.max(), scenario.max())
    widths = (int(step * 10 ** power) for power in range(12) for step in ROUND_STEPS
              if (step * 10 ** power).is_integer())
    width = next(w for w in widths if high // w - low // w < MAX_BINS)
    start = int(low // width) * width
    bins = max(MIN_BINS, int(high // width - low // width) + 1)

    def shares(values):
        counts = np.bincount(((values.ravel() - start) // width).astype(int), minlength=bins)
        return [round(float(c), 6) for c in counts / values.size]

    return {"bin_cents": width, "start_cents": start, "baseline": shares(baseline), "scenario": shares(scenario)}


def _difference(before: np.ndarray, after: np.ndarray, widening: float, digits: int = 1) -> dict:
    """Range of the paired difference of two (draws,) arrays, stretched like the forecasts."""
    delta = _stretched(before, after, widening)
    return {k: v + 0.0 for k, v in _range(delta, digits).items()}  # no minus zero


def run_scenario(history: History, calibration: Calibration, changes: list, weeks: int = 12,
                 as_of: date | None = None) -> dict:
    """Today's schedule and the changed one, side by side, draw by draw."""
    if calibration.params is None:
        raise NotEnoughData(calibration.missing)
    as_of = as_of or date.fromisoformat(calibration.as_of)
    history = history.up_to(as_of)
    seed, widening = calibration.seed, calibration.range_widening
    plan = Plan.current(history, as_of)
    changed, notes = apply_changes(history, plan, changes)
    before = simulate(history, calibration.params, plan, weeks=weeks, seed=seed)
    after = simulate(history, calibration.params, changed, weeks=weeks, seed=seed)
    base, scen = summarize(before, widening), summarize(after, widening)

    counts, money = not before.revenue_only, not before.no_sales
    single = "single_location" in calibration.limitations
    if single:
        for side in (base, scen):
            side["weekly"]["regular_visits"] = None

    def weekly(attr, factor=widening, digits=1):
        return _difference(getattr(before, attr).mean(axis=1), getattr(after, attr).mean(axis=1), factor, digits)

    retention_side = {"4": None, "12": None}
    retention_delta = dict(retention_side)
    if not single:
        total = np.maximum(before.active_before.sum(axis=1), 1e-9)
        for week in ("4", "12"):
            if int(week) <= weeks:
                share = lambda out: out.active_by_segment[:, int(week) - 1].sum(axis=1) / total
                retention_delta[week] = _difference(share(before), share(after), widening, 3)
    orders = weekly("orders") if counts else None
    delta = {"revenue_cents": weekly("revenue", digits=0) if money else None,
             # Which stops happen is not stretched: the range already covers the planned schedule.
             "stops": weekly("stops", 1.0), "orders": orders,
             "regular_visits": None if single else orders, "retention": retention_delta}

    by_location = {}
    if not single:
        for i, lid in enumerate(before.location_ids):
            def side(summary):
                row = summary["by_location"][lid]
                return {"revenue_cents": row["average_weekly_revenue_cents"],
                        "orders": row["average_weekly_orders"]}

            def paired(attr, digits):
                return _difference(getattr(before, attr)[:, :, i].mean(axis=1),
                                   getattr(after, attr)[:, :, i].mean(axis=1), widening, digits)

            if not (before.orders_by_location[:, :, i].any() or after.orders_by_location[:, :, i].any()
                    or before.revenue_by_location[:, :, i].any() or after.revenue_by_location[:, :, i].any()):
                continue  # no stop there in either schedule
            row = {"baseline": side(base), "scenario": side(scen),
                   "delta": {"revenue_cents": paired("revenue_by_location", 0) if money else None,
                             "orders": paired("orders_by_location", 1) if counts else None}}
            main, floor = (row["delta"]["revenue_cents"], UNCHANGED_CENTS) if money \
                else (row["delta"]["orders"], UNCHANGED_ORDERS)
            row["effect"] = "gains" if main["p50"] >= floor else "loses" if main["p50"] <= -floor else "unchanged"
            by_location[lid] = row

    extra, values = _assumptions(notes)
    last = history.run_stops[-1].date
    stale = (as_of - last).days >= STALE_AFTER_DAYS
    keep = lambda side: {"weekly": side["weekly"],
                         "retention": {w: None if single else side["retention"].get(w) for w in ("4", "12")}}
    return {
        "data_state": calibration.data_state, "stale": stale,
        "stale_message": f"Your last data is from {last}; results may be out of date." if stale else None,
        "weeks": weeks, "draws": base["draws"], "seed": seed,
        "baseline": keep(base), "scenario": keep(scen), "delta": delta, "by_location": by_location,
        "better_share": _better_share(before.revenue.mean(axis=1), after.revenue.mean(axis=1), widening)
        if money else None,
        "weekly_distribution": _distribution(widen(before.revenue, widening), widen(after.revenue, widening))
        if money else None,
        "confidence": _confidence(history, notes),
        "assumptions": calibration.assumptions + extra, "assumption_values": values,
        "limitations": calibration.limitations, "calibration": calibration.record,
        "regulars": None if calibration.regulars is None else calibration.regulars["estimated"],
    }
