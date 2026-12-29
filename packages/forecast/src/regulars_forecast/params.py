"""Parameter draws and the one forward pass used for fitting, checking and simulating.

Array axes: D draws, S segments (groups), L locations, K weekday-daypart keys.
"""
import hashlib
from dataclasses import dataclass, fields, replace

import numpy as np
from scipy.special import expit

from . import model
from .data import NO_EVENT, History
from .priors import load_priors

NEW_PLACE_SPREAD = 0.6
PER_SEGMENT = ("size", "b0", "a", "t", "p", "w", "rain_threshold_mm", "e", "loyalty", "half_life", "d")


@dataclass(frozen=True, eq=False)
class ParamSet:
    segments: list[str]
    location_ids: list[str]
    size: np.ndarray               # (D, S) people in the group
    b0: np.ndarray                 # (D, S)
    a: np.ndarray                  # (D, S)
    location_affinity: np.ndarray  # (D, S, L)
    t: np.ndarray                  # (D, S)
    schedule_affinity: np.ndarray  # (D, S, K)
    p: np.ndarray                  # (D, S)
    w: np.ndarray                  # (D, S)
    rain_threshold_mm: np.ndarray  # (D, S)
    e: np.ndarray                  # (D, S)
    loyalty: np.ndarray            # (D, S)
    half_life: np.ndarray          # (D, S)
    d: np.ndarray                  # (D, S)
    dispersion: np.ndarray         # (D,) negative binomial shape, inf for plain binomial
    mask: np.ndarray               # (S, L, K) where a group can show up at all

    @property
    def draws(self) -> int:
        return len(self.dispersion)

    def take(self, index) -> "ParamSet":
        return replace(self, dispersion=self.dispersion[index], location_affinity=self.location_affinity[index],
                       schedule_affinity=self.schedule_affinity[index],
                       **{name: getattr(self, name)[index] for name in PER_SEGMENT})

    def repeat(self, n: int) -> "ParamSet":
        return self.take(np.arange(n) % self.draws)

    def add_locations(self, history: History, location_ids: list[str], seed: int = 0) -> "ParamSet":
        """Places added since calibration: the typical effect of places of the same type
        (all places when there is none), with a wide spread (build prompt 5.8)."""
        out = self
        priors = load_priors()
        for lid in location_ids:
            kind = history.locations[lid].type
            peers = [i for i, l in enumerate(out.location_ids)
                     if l in history.locations and history.locations[l].type == kind]
            place = out.a[..., None] * out.location_affinity  # (D, S, L)
            typical = np.log(place[:, :, peers or slice(None)] + 1e-6).mean(axis=2)
            noise = np.random.default_rng([seed, int.from_bytes(hashlib.sha256(lid.encode()).digest()[:8], "big")])
            new = np.exp(typical + NEW_PLACE_SPREAD * noise.standard_normal((out.draws, 1)))
            place = np.concatenate([place, new[..., None]], axis=2)
            total = place.sum(axis=2)
            open_to = np.ones((len(out.segments), 1, out.mask.shape[2]), dtype=bool)
            for s, segment in enumerate(out.segments):
                spec = priors.segments.get(segment, {})
                allowed = kind in spec.get("location_types", [kind])
                days = spec.get("weekdays", model.WEEKDAYS)
                open_to[s, 0] = [allowed and k.split(":")[0] in days for k in model.SLOT_KEYS]
            out = replace(out, location_ids=out.location_ids + [lid], a=total,
                          location_affinity=place / np.maximum(total, 1e-12)[..., None],
                          mask=np.concatenate([out.mask, open_to], axis=1))
        return out

    def add_moved(self, key: str, from_id: str, to_id: str, share: np.ndarray, has_own: bool) -> "ParamSet":
        """A column for a stop moved from one place to another (build prompt 5.8). It stands in
        for the destination, with a share of the old place's pull."""
        old, new = self.location_ids.index(from_id), self.location_ids.index(to_id)
        place = self.a[..., None] * self.location_affinity  # (D, S, L)
        moved = model.moved_value(place[:, :, old], place[:, :, new], share[:, None], has_own)
        place = np.concatenate([place, moved[..., None]], axis=2)
        total = place.sum(axis=2)
        return replace(self, location_ids=self.location_ids + [key], a=total,
                       location_affinity=place / np.maximum(total, 1e-12)[..., None],
                       mask=np.concatenate([self.mask, self.mask[:, new:new + 1]], axis=1))

    def with_sizes(self, size) -> "ParamSet":
        return replace(self, size=np.asarray(size, dtype=float))

    def with_b0(self, b0) -> "ParamSet":
        return replace(self, b0=np.asarray(b0, dtype=float))

    @classmethod
    def from_truth(cls, truth: dict, location_ids: list[str]) -> "ParamSet":
        """One draw holding the parameters a synthetic fixture was generated with."""
        segments = list(truth["segments"])
        rows = [truth["segments"][s] for s in segments]
        column = lambda key: np.array([[float(r[key]) for r in rows]])
        S, L = len(segments), len(location_ids)
        return cls(
            segments=segments, location_ids=list(location_ids),
            size=column("N"), b0=column("b0"), a=column("a"), t=column("t"), p=column("p"), w=column("w"),
            rain_threshold_mm=column("rain_threshold_mm"), e=column("e"), loyalty=column("loyalty"),
            half_life=column("habit_half_life_days"), d=np.zeros((1, S)),
            location_affinity=np.array([[[r["location_affinity"].get(l, 0.0) for l in location_ids] for r in rows]]),
            schedule_affinity=np.array([[[r["schedule_affinity"].get(k, 0.0) for k in model.SLOT_KEYS] for r in rows]]),
            dispersion=np.array([np.inf]), mask=np.ones((S, L, len(model.SLOT_KEYS)), dtype=bool))

    def to_dict(self) -> dict:
        out = {}
        for f in fields(self):
            value = getattr(self, f.name)
            if f.name == "dispersion":
                out[f.name] = [None if np.isinf(v) else float(v) for v in value]
            else:
                out[f.name] = value.tolist() if isinstance(value, np.ndarray) else list(value)
        return out

    @classmethod
    def from_dict(cls, data: dict) -> "ParamSet":
        arrays = {name: np.array(data[name], dtype=float)
                  for name in PER_SEGMENT + ("location_affinity", "schedule_affinity")}
        dispersion = np.array([np.inf if v is None else v for v in data["dispersion"]], dtype=float)
        return cls(segments=list(data["segments"]), location_ids=list(data["location_ids"]),
                   dispersion=dispersion, mask=np.array(data["mask"], dtype=bool), **arrays)


@dataclass(frozen=True, eq=False)
class Carry:
    """The habit that follows a moved stop to its new place on the first day of the plan.
    Indexes into location_ids."""
    old: int
    new: int
    share: np.ndarray  # (D,)
    has_own: bool
    day: int           # date ordinal


@dataclass(frozen=True, eq=False)
class Timeline:
    """Stops in date order, as arrays. precip and active may differ per draw (first axis D or 1)."""
    day: np.ndarray       # (n,) date ordinal
    location: np.ndarray  # (n,) index into params.location_ids
    key: np.ndarray       # (n,) index into SLOT_KEYS
    event: np.ndarray     # (D|1, n) 1 when the day is flagged
    precip: np.ndarray    # (D|1, n)
    active: np.ndarray    # (D|1, n) False when the stop did not run
    drive: np.ndarray     # (n,)
    habit_at: np.ndarray | None = None  # (n,) place whose habit a stop builds, when not location

    @classmethod
    def from_stops(cls, history: History, stops: list, location_ids: list[str]) -> "Timeline":
        index = {l: i for i, l in enumerate(location_ids)}
        return cls(
            day=np.array([s.date.toordinal() for s in stops], dtype=int),
            location=np.array([index[s.location_id] for s in stops], dtype=int),
            key=np.array([model.SLOT_KEYS.index(model.slot_key(s.date, s.start_time)) for s in stops], dtype=int),
            event=np.array([[0.0 if s.event_flag == NO_EVENT else 1.0 for s in stops]]),
            precip=np.array([[s.precip_mm or 0.0 for s in stops]]),
            active=np.ones((1, len(stops)), dtype=bool),
            drive=np.array([history.locations[s.location_id].drive_minutes for s in stops]))


def visit_probabilities(params: ParamSet, line: Timeline, price_index: np.ndarray | None = None,
                        carries: list | tuple = ()) -> np.ndarray:
    """Chance that a member of each group visits each stop, shape (D, S, n).

    Stops on the same day compete with each other and with not visiting (5.4).
    Habit builds per group and location, and only from stops that ran.
    """
    D, S, L, n = params.draws, len(params.segments), len(params.location_ids), len(line.day)
    out = np.zeros((D, S, n))
    habit = np.zeros((D, S, L))
    fade = np.log(2.0) / params.half_life
    last = np.zeros((D, L))  # day of the habit value
    price = np.zeros(n) if price_index is None else price_index
    loc_part = params.a[..., None] * params.location_affinity  # (D, S, L)
    time_part = params.t[..., None] * params.schedule_affinity  # (D, S, K)
    fixed = loc_part[:, :, line.location] + time_part[:, :, line.key] + params.b0[..., None]  # (D, S, n)
    fixed = fixed - params.p[..., None] * price - params.d[..., None] * line.drive
    fixed = fixed + params.e[..., None] * line.event[:, None, :]
    rain = np.maximum(0.0, line.precip[:, None, :] - params.rain_threshold_mm[..., None])
    fixed = fixed - params.w[..., None] * rain
    open_to = params.mask[:, line.location, line.key]  # (S, n)
    active = np.broadcast_to(line.active, (D, n))
    habit_at = line.location if line.habit_at is None else line.habit_at
    starts = np.flatnonzero(np.r_[True, line.day[1:] != line.day[:-1]]) if n else np.array([], dtype=int)
    ends = np.r_[starts[1:], n] if n else starts
    always = active.all(axis=0) & open_to.all(axis=0)

    def one_day(begin: int, end: int) -> None:
        day = line.day[begin]
        u = np.empty((D, S, end - begin))
        for j, i in enumerate(range(begin, end)):
            loc = habit_at[i]
            value = habit[:, :, loc] * np.exp((last[:, loc, None] - day) * fade)
            usable = active[:, i, None] & open_to[None, :, i]
            u[:, :, j] = np.where(usable, fixed[:, :, i] + params.loyalty * value, -np.inf)
        probability = model.choice_probabilities(u)
        out[:, :, begin:end] = probability
        for j, i in enumerate(range(begin, end)):
            loc = habit_at[i]
            ran = active[:, i]
            # Decay to today again: a second visit the same day builds on the first, with no decay.
            value = habit[:, :, loc] * np.exp((last[:, loc, None] - day) * fade)
            habit[:, :, loc] = np.where(ran[:, None], model.habit_update(value, probability[:, :, j]),
                                        habit[:, :, loc])
            last[:, loc] = np.where(ran, day, last[:, loc])

    def lone_stops(index: np.ndarray) -> None:
        """Stops at different places, each the only one on its day and run in every draw. The logit
        is then a logistic, and no stop here depends on another, so they are worked out together."""
        locs, day = habit_at[index], line.day[index]
        value = habit[:, :, locs] * np.exp((last[:, None, locs] - day) * fade[..., None])
        probability = expit(fixed[:, :, index] + params.loyalty[..., None] * value)
        out[:, :, index] = probability
        habit[:, :, locs] = model.habit_update(value, probability)
        last[:, locs] = day

    if carries:
        # A carry reads one place's habit and writes another's on a given day, so go in date order.
        for begin, end in zip(starts, ends):
            day = line.day[begin]
            while carries and day >= carries[0].day:
                c, carries = carries[0], carries[1:]
                faded = lambda loc: habit[:, :, loc] * np.exp((last[:, loc, None] - day) * fade)
                habit[:, :, c.new] = model.moved_value(faded(c.old), faded(c.new), c.share[:, None], c.has_own)
                last[:, c.new] = day
            if end - begin == 1 and always[begin]:
                lone_stops(np.array([begin]))
            else:
                one_day(begin, end)
        return out

    # A day only depends on earlier days at the same places. So days are taken in rounds: each
    # round holds the next day for every place, and most of a round is one array operation.
    rounds: list[tuple[list, list]] = []
    turn = [0] * L
    for begin, end in zip(starts.tolist(), ends.tolist()):
        places = habit_at[begin:end].tolist()
        now = max(turn[place] for place in places)
        if now == len(rounds):
            rounds.append(([], []))
        if end - begin == 1 and always[begin]:
            rounds[now][0].append(begin)
        else:
            rounds[now][1].append((begin, end))
        for place in places:
            turn[place] = now + 1
    for lone, shared in rounds:
        if lone:
            lone_stops(np.array(lone))
        for begin, end in shared:
            one_day(begin, end)
    return out


def expected_orders(params: ParamSet, history: History, stops: list, return_variance: bool = False):
    """Expected orders (D, len(stops)) before any capacity limit, with habit built up from the history."""
    past = {id(s) for s in history.run_stops}
    wanted = {id(s) for s in stops}
    probe_days = {s.date for s in stops if id(s) not in past}
    others = [s for s in history.run_stops if id(s) not in wanted and s.date not in probe_days]
    timeline = sorted(others + list(stops), key=lambda s: (s.date, s.start_time or "", s.location_id, s.truck_id))
    probability = visit_probabilities(params, Timeline.from_stops(history, timeline, params.location_ids))
    position = {id(s): i for i, s in enumerate(timeline)}
    pick = [position[id(s)] for s in stops]
    visits = params.size[..., None] * probability[:, :, pick]
    mu = visits.sum(axis=1)
    if not return_variance:
        return mu
    binomial = (visits * (1.0 - probability[:, :, pick])).sum(axis=1)
    phi = params.dispersion[:, None]
    return mu, np.where(np.isinf(phi), binomial, mu + mu ** 2 / phi)
