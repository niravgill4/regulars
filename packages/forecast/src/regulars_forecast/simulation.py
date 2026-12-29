"""Forward simulation (build prompt 5.7).

Every random number is tied to a draw, a date and a place, not to its position in
the schedule. So two runs with the same seed differ only where their plans differ,
and a plan with no changes gives exactly the baseline.
"""
import hashlib
from dataclasses import dataclass, field, replace
from datetime import date, timedelta

import numpy as np

from .data import NO_EVENT, History, Stop, hours_between
from .model import SLOT_KEYS, daypart, slot_key
from .params import Carry, ParamSet, Timeline, visit_probabilities
from .priors import load_priors
from .sales import Cancellations, OrderValue

LOOKBACK_WEEKS = 8
ACTIVE_WINDOW_WEEKS = 4
# The share of the old place's pull that follows a moved stop (build prompt 5.8). One
# history of stops can't measure it, so every draw takes its own value from this range.
CARRYOVER = (0.6, 0.9)


def _number(text: str) -> int:
    return int.from_bytes(hashlib.sha256(text.encode()).digest()[:4], "big")


def _rng(seed: int, *labels) -> np.random.Generator:
    return np.random.default_rng([seed] + [_number(x) if isinstance(x, str) else x for x in labels])


@dataclass(frozen=True)
class PlannedSlot:
    """A stop that may happen. Slots in one group are alternatives: a draw picks the one
    whose [low, high) holds its random number, or none."""
    group: str
    truck_id: str
    location_id: str
    start_time: str | None
    end_time: str | None
    weekday: int
    low: float = 0.0
    high: float = 1.0
    on: date | None = None           # set for a dated slot; None repeats every week
    event_flag: str | None = None    # None: draw it at the rate seen at this location
    params_key: str | None = None    # set for a moved stop: whose pull and habit it uses
    draws_key: str | None = None     # ties a moved stop's luck to the stop it replaces


@dataclass(frozen=True)
class Move:
    """A stop moved from one place to another. key names the moved stop's own pull and habit."""
    key: str
    from_id: str
    to_id: str
    weekday: int


def _overlapping(stops: list) -> list[list]:
    """Splits one weekday's stops into sets whose hours overlap. A truck can do one of each set."""
    def window(s):
        if s.start_time is None:
            return (0, 24 * 60)  # unknown hours: could clash with anything that day
        begin = int(s.start_time[:2]) * 60 + int(s.start_time[3:])
        length = hours_between(s.start_time, s.end_time)
        return (begin, begin + int((length or 3) * 60))

    clusters: list = []
    reach = -1
    for s in sorted(stops, key=lambda s: (window(s), s.location_id, s.date)):
        begin, end = window(s)
        if not clusters or begin >= reach:
            clusters.append([])
        clusters[-1].append(s)
        reach = max(reach, end)
    return clusters


@dataclass(frozen=True)
class Plan:
    start: date
    slots: tuple[PlannedSlot, ...]
    price_change: float = 0.0                       # 0.10 is prices up 10%
    skip_rain_above_mm: float | None = None
    forecast_precip_mm: dict = field(default_factory=dict)
    cancellations: bool = True                      # False when it is known which stops ran
    moves: tuple[Move, ...] = ()

    def days(self, weeks: int) -> list[date]:
        return [self.start + timedelta(days=i) for i in range(weeks * 7)]

    def without_location(self, location_id: str) -> "Plan":
        return replace(self, slots=tuple(s for s in self.slots if s.location_id != location_id))

    @classmethod
    def current(cls, history: History, as_of: date, weeks: int = LOOKBACK_WEEKS) -> "Plan":
        """The weekly pattern of the last few weeks, ending at the latest stop."""
        if not history.stops:
            return cls(as_of, ())
        last = history.stops[-1].date
        span = min(weeks, max(1, ((last - history.stops[0].date).days + 7) // 7))
        recent = [s for s in history.stops if (last - s.date).days < span * 7]
        by_day: dict = {}
        for s in recent:
            by_day.setdefault((s.truck_id, s.date.weekday()), []).append(s)
        slots = []
        for (truck, weekday), stops in sorted(by_day.items()):
            for turn, cluster in enumerate(_overlapping(stops)):
                places: dict = {}
                for s in cluster:
                    entry = places.setdefault((s.location_id, daypart(s.start_time)), [0, None, None])
                    entry[0] += 1
                    entry[1], entry[2] = s.start_time, s.end_time
                total, low = max(span, len(cluster)), 0.0
                for (lid, _), (count, start, end) in sorted(places.items()):
                    slots.append(PlannedSlot(f"{truck}|{weekday}|{turn}", truck, lid, start, end, weekday,
                                             low, low + count / total))
                    low += count / total
        return cls(as_of, tuple(slots))

    @classmethod
    def from_stops(cls, stops: list[Stop], start: date) -> "Plan":
        """Exactly these planned stops, on their own dates. Used by the backtest."""
        return cls(start, tuple(
            PlannedSlot(f"{s.truck_id}|{s.date}|{s.location_id}|{s.start_time}", s.truck_id, s.location_id,
                        s.start_time, s.end_time, s.date.weekday(), on=s.date, event_flag=s.event_flag)
            for s in stops))


@dataclass(frozen=True, eq=False)
class SimOutput:
    """Per draw and week. D draws, W weeks, S groups, L locations."""
    segments: list[str]
    location_ids: list[str]
    revenue: np.ndarray             # (D, W) cents
    stops: np.ndarray               # (D, W)
    orders: np.ndarray              # (D, W)
    unmet_orders: np.ndarray        # (D, W) demand beyond capacity
    unmet_revenue: np.ndarray       # (D, W) cents
    visits_by_segment: np.ndarray   # (D, W, S)
    active_by_segment: np.ndarray   # (D, W, S) people who came at least once in the last 4 weeks
    active_before: np.ndarray       # (D, S) the same, for the last 4 weeks of history
    orders_by_location: np.ndarray  # (D, W, L)
    revenue_by_location: np.ndarray # (D, W, L)
    # Sales again, in calendar weeks from first_monday. Unless the plan starts on a Monday, the
    # last one is only part of a week.
    monday_revenue: np.ndarray      # (D, W) cents
    first_monday: date
    order_limit: np.ndarray         # (D, W) most orders the truck could serve
    revenue_only: bool = False      # no order counts in the history
    no_sales: bool = False          # no sales figures in the history


def _weather_pool(history: History) -> tuple[dict, np.ndarray]:
    days = {s.date: s.precip_mm for s in history.stops if s.precip_mm is not None}
    by_month: dict = {}
    for day, mm in sorted(days.items()):
        by_month.setdefault(day.month, []).append(mm)
    everything = np.array([mm for _, mm in sorted(days.items())] or [0.0])
    return {m: np.array(v) for m, v in by_month.items() if len(v) >= 10}, everything


def active_people(params: ParamSet, probability: np.ndarray, day_of: np.ndarray, first: int, end: int) -> np.ndarray:
    """People in each group who came at least once between day ordinals first and end, shape (D, S)."""
    inside = (day_of >= first) & (day_of < end)
    return params.size * (1.0 - np.prod(1.0 - probability[:, :, inside], axis=2))


def simulate(history: History, params: ParamSet, plan: Plan, weeks: int = 12, seed: int = 0) -> SimOutput:
    priors = load_priors()
    added = [l for l in history.location_ids if l not in params.location_ids]
    if added:
        params = params.add_locations(history, added, seed)
    carried = []
    for move in plan.moves:
        share = _rng(seed, 7, move.from_id, move.to_id, move.weekday).uniform(*CARRYOVER, params.draws)
        has_own = any(s.location_id == move.to_id for s in history.run_stops)
        params = params.add_moved(move.key, move.from_id, move.to_id, share, has_own)
        carried.append(Carry(params.location_ids.index(move.from_id), params.location_ids.index(move.to_id),
                             share, has_own, plan.start.toordinal()))
    # Real places only: a moved stop's sales are counted at the place it moved to.
    location_ids = [l for l in params.location_ids if l in history.locations]
    D, S, L = params.draws, len(params.segments), len(location_ids)
    order_value = OrderValue.fit(history, location_ids, priors)
    cancels = Cancellations.fit(history, location_ids, priors)
    month_pool, any_pool = _weather_pool(history)

    # Weather per draw and date, shared by every stop that day.
    days = plan.days(weeks)
    precip = {}
    for day in days:
        if day in plan.forecast_precip_mm:
            precip[day] = np.full(D, float(plan.forecast_precip_mm[day]))
        else:
            pool = month_pool.get(day.month, any_pool)
            precip[day] = pool[_rng(seed, 1, day.toordinal()).integers(0, len(pool), D)]

    # Which planned stops happen, in each draw.
    rows = []  # (day, slot, active)
    pick_cache: dict = {}
    for day in days:
        for slot in plan.slots:
            if (slot.on is None and slot.weekday != day.weekday()) or (slot.on is not None and slot.on != day):
                continue
            key = (slot.group, day)
            if key not in pick_cache:
                pick_cache[key] = _rng(seed, 2, day.toordinal(), slot.group).random(D)
            planned = (pick_cache[key] >= slot.low) & (pick_cache[key] < slot.high)
            loc = location_ids.index(slot.location_id)
            chance = cancels.other[loc]
            chance = np.where(precip[day] >= cancels.heavy_rain_mm, 1 - (1 - chance) * (1 - cancels.weather), chance)
            u = _rng(seed, 3, day.toordinal(), slot.group, slot.draws_key or slot.location_id).random(D)
            active = planned & (u >= chance) if plan.cancellations else planned
            if plan.skip_rain_above_mm is not None:
                active &= precip[day] <= plan.skip_rain_above_mm
            rows.append((day, slot, active))
    rows.sort(key=lambda r: (r[0], r[1].start_time or "", r[1].location_id, r[1].truck_id))

    past = history.run_stops
    # If nothing was logged for a while, habit carries on from where it was left, rather
    # than fading through days we know nothing about.
    before = Timeline.from_stops(history, past, params.location_ids)
    gap = plan.start.toordinal() - 1 - past[-1].date.toordinal() if past else 0
    if gap > 7:
        before = replace(before, day=before.day + gap)

    event_rate = {}
    for lid in location_ids:
        flags = [s.event_flag != NO_EVENT for s in history.stops
                 if s.location_id == lid and s.event_flag != "holiday"]
        event_rate[lid] = sum(flags) / len(flags) if flags else 0.0
    events = []
    for day, slot, _ in rows:
        if slot.event_flag is None:
            u = _rng(seed, 6, day.toordinal(), slot.draws_key or slot.location_id).random(D)
            events.append((u < event_rate[slot.location_id]).astype(float))
        else:
            events.append(np.full(D, 0.0 if slot.event_flag == NO_EVENT else 1.0))

    n_past, n_new = len(past), len(rows)
    drive = [history.locations[s.location_id].drive_minutes for _, s, _ in rows]
    line = Timeline(
        day=np.r_[before.day, np.array([d.toordinal() for d, _, _ in rows], dtype=int)],
        location=np.r_[before.location, np.array([params.location_ids.index(s.params_key or s.location_id)
                                                  for _, s, _ in rows], dtype=int)],
        key=np.r_[before.key, np.array([SLOT_KEYS.index(slot_key(d, s.start_time)) for d, s, _ in rows], dtype=int)],
        event=np.concatenate([np.broadcast_to(before.event, (D, n_past)),
                              np.array(events).reshape(n_new, D).T], axis=1),
        precip=np.concatenate([np.broadcast_to(before.precip, (D, n_past)),
                               np.array([precip[d] for d, _, _ in rows]).reshape(n_new, D).T], axis=1),
        active=np.concatenate([np.ones((D, n_past), dtype=bool),
                               np.array([a for *_, a in rows], dtype=bool).reshape(n_new, D).T], axis=1),
        drive=np.r_[before.drive, drive],
        habit_at=np.r_[before.location, np.array([params.location_ids.index(s.location_id)
                                                  for _, s, _ in rows], dtype=int)])
    price = np.r_[np.zeros(n_past), np.full(n_new, plan.price_change)]
    probability = visit_probabilities(params, line, price, carried)

    W = weeks
    shape = (D, W)
    revenue, stops, orders, unmet, unmet_revenue = (np.zeros(shape) for _ in range(5))
    visits = np.zeros((D, W, S))
    orders_loc, revenue_loc = np.zeros((D, W, L)), np.zeros((D, W, L))
    value_z = {}
    for i, lid in enumerate(location_ids):
        value_z[lid] = _rng(seed, 4, lid).standard_normal(D)
    phi = np.where(np.isinf(params.dispersion), 1e9, params.dispersion)

    order_limit = np.zeros(shape)
    first_monday = plan.start + timedelta(days=-plan.start.weekday() % 7)
    monday_revenue = np.zeros(shape)
    for j, (day, slot, active) in enumerate(rows):
        week = (day - plan.start).days // 7
        loc = location_ids.index(slot.location_id)
        by_group = params.size * probability[:, :, n_past + j]
        mu = by_group.sum(axis=1)
        noise = _rng(seed, 5, day.toordinal(), slot.group, slot.draws_key or slot.location_id)
        z_orders, z_value = noise.standard_normal(D), noise.standard_normal(D)
        scaled = mu * noise.gamma(phi, 1.0 / phi)
        demand = np.where(active, np.maximum(0.0, np.round(scaled + np.sqrt(scaled) * z_orders)), 0.0)
        capacity = np.inf if order_value.revenue_only else history.capacity(slot)
        served = np.minimum(demand, capacity)
        order_limit[:, week] += np.where(active, capacity, 0.0)
        value = order_value.mean[loc, day.weekday()] * (1 + plan.price_change)
        value = np.maximum(0.0, value * (1 + order_value.se[loc] * value_z[slot.location_id])
                           * (1 + order_value.noise * z_value))
        sales = np.round(served * value)
        revenue[:, week] += sales
        if day >= first_monday:
            monday_revenue[:, (day - first_monday).days // 7] += sales
        stops[:, week] += active
        orders[:, week] += served
        unmet[:, week] += demand - served
        unmet_revenue[:, week] += np.round((demand - served) * value)
        visits[:, week] += by_group * (served / np.maximum(mu, 1e-12))[:, None]
        orders_loc[:, week, loc] += served
        revenue_loc[:, week, loc] += sales

    # People who came at least once in a 4 week window.
    day_of = line.day
    start = plan.start.toordinal()

    # History windows end at the latest stop, so a gap before today does not read as lost regulars.
    last = past[-1].date.toordinal() + 1 + max(gap if gap > 7 else 0, 0) if past else start
    active_before = active_people(params, probability, day_of, last - ACTIVE_WINDOW_WEEKS * 7, last)
    active_after = np.zeros((D, W, S))
    for week in range(W):
        first = start + 7 * max(0, week + 1 - ACTIVE_WINDOW_WEEKS)
        active_after[:, week] = active_people(params, probability, day_of, first, start + 7 * (week + 1))
    return SimOutput(list(params.segments), list(location_ids), revenue, stops, orders, unmet, unmet_revenue,
                     visits, active_after, active_before, orders_loc, revenue_loc,
                     monday_revenue, first_monday, order_limit,
                     order_value.revenue_only, not history.has_sales)


def _range(values: np.ndarray, digits: int = 1) -> dict:
    low, mid, high = np.percentile(values, [10, 50, 90])
    return {"p10": round(float(low), digits), "p50": round(float(mid), digits), "p90": round(float(high), digits)}


def widen(values: np.ndarray, factor: float) -> np.ndarray:
    """Stretch each week's draws (axis 0) away from their median, never below zero."""
    if factor == 1.0:
        return values
    middle = np.median(values, axis=0)
    return np.maximum(0.0, middle + factor * (values - middle))


def summarize(out: SimOutput, widening: float = 1.0) -> dict:
    """Ranges for a typical week, retention at 4 and 12 weeks, and the split by group and location."""
    counts, money = not out.revenue_only, not out.no_sales
    W = out.revenue.shape[1]
    weekly = {
        "revenue_cents": _range(widen(out.revenue, widening), 0) if money else None,
        # Which stops happen is not stretched: the range already covers the planned schedule.
        "stops": _range(out.stops),
        "orders": _range(np.minimum(widen(out.orders, widening), out.order_limit)) if counts else None,
        "unmet_revenue_cents": _range(out.unmet_revenue, 0) if money else None,
    }
    # Every modelled visit is one order, so the two are the same quantity.
    weekly["regular_visits"] = weekly["orders"]
    retention, by_segment = {}, {s: {"retention": {}} for s in out.segments}
    for week in (4, 12):
        if week > W:
            continue
        now = out.active_by_segment[:, week - 1]
        total_before = np.maximum(out.active_before.sum(axis=1), 1e-9)
        retention[str(week)] = _range(now.sum(axis=1) / total_before, 3)
        for i, segment in enumerate(out.segments):
            by_segment[segment]["retention"][str(week)] = _range(
                now[:, i] / np.maximum(out.active_before[:, i], 1e-9), 3)
    for i, segment in enumerate(out.segments):
        by_segment[segment]["weekly_visits"] = _range(out.visits_by_segment[:, :, i]) if counts else None
    # Per location these are averages over the horizon, so narrower than a single week's range.
    average = lambda values, digits=1: _range(widen(values, widening).mean(axis=1), digits)
    by_location = {lid: {
        "average_weekly_revenue_cents": average(out.revenue_by_location[:, :, i], 0) if money else None,
        "average_weekly_orders": average(out.orders_by_location[:, :, i]) if counts else None}
        for i, lid in enumerate(out.location_ids)}
    return {"weeks": W, "draws": len(out.revenue), "weekly": weekly, "retention": retention,
            "by_segment": by_segment, "by_location": by_location}


def compare(base: SimOutput, scenario: SimOutput) -> dict:
    """Scenario minus baseline, draw by draw, as the average week over the horizon."""
    delta = lambda a, b, digits=1: _range(b.mean(axis=1) - a.mean(axis=1), digits)
    counts = not base.revenue_only
    orders = delta(base.orders, scenario.orders) if counts else None
    revenue = None if base.no_sales else delta(base.revenue, scenario.revenue, 0)
    return {"revenue_cents": revenue, "stops": delta(base.stops, scenario.stops),
            "orders": orders, "regular_visits": orders}
