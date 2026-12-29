"""Calibration record, data states and the baseline forecast (build prompt 6)."""
import math
from dataclasses import asdict, dataclass, field, replace
from datetime import date, timedelta

import numpy as np

from . import backtest
from .data import History
from .errors import NotEnoughData
from .fitting import Design, fit
from .identify import share_standard_errors
from .model import SLOT_KEYS
from .params import ParamSet, Timeline, visit_probabilities
from .priors import load_priors
from .simulation import ACTIVE_WINDOW_WEEKS, Plan, active_people, simulate, summarize, widen

MIN_WEEKS, MIN_STOPS = 8, 20
READY_WEEKS, READY_STOPS, READY_LOCATIONS, READY_MAPE = 12, 30, 3, 0.25
STALE_AFTER_DAYS = 28
MIN_TRAINING_STOPS = 10
MODEL_VERSION = 1
# Fitting time grows with the number of stops, and the web host stops a request after 300 seconds.
# 400 is over a year of one truck out most days. The fit learns nothing about seasons to lose.
MAX_FIT_STOPS = 400
# The test for splitting customers into groups needs a slow search only when a quick one comes near.
ROUGH_ITERATIONS, CLEARLY_NOT = 40, 3.0
# Coming weeks kept with the calibration. More than the 12 shown, so there are still 12 ahead
# of today when a calibration is a while old.
NEXT_WEEKS = 64


def data_state(weeks: int, stops: int, locations: int, mape_revenue: float | None) -> str:
    if weeks < MIN_WEEKS or stops < MIN_STOPS:
        return "learning"
    if (weeks >= READY_WEEKS and stops >= READY_STOPS and locations >= READY_LOCATIONS
            and mape_revenue is not None and mape_revenue < READY_MAPE):
        return "ready"
    return "basic"


@dataclass(eq=False)
class Calibration:
    data_state: str               # learning, basic or ready
    stale: bool
    as_of: str
    last_stop_date: str | None
    seed: int
    record: dict                  # the CalibrationRecord of build prompt 3.1
    missing: dict                 # what Learning still needs
    simple_averages: dict
    limitations: list = field(default_factory=list)
    assumptions: list = field(default_factory=list)
    groups: dict = field(default_factory=dict)
    parameter_ranges: dict = field(default_factory=dict)
    regulars: dict | None = None
    diagnostics: dict = field(default_factory=dict)
    range_widening: float = 1.0
    model_version: int = MODEL_VERSION
    weekly_sales: dict | None = None  # past: the backtest weeks. next: the current schedule carried on
    params: ParamSet | None = None

    def to_dict(self) -> dict:
        out = asdict(Calibration(**{**self.__dict__, "params": None}))
        del out["params"]
        out["parameter_draws"] = None if self.params is None else self.params.to_dict()
        return out

    @classmethod
    def from_dict(cls, data: dict) -> "Calibration":
        data = dict(data)
        draws = data.pop("parameter_draws", None)
        return cls(**data, params=None if draws is None else ParamSet.from_dict(draws))


def _simple_averages(history: History) -> dict:
    def averages(stops):
        sales = [s.gross_sales_cents for s in stops if s.gross_sales_cents is not None]
        orders = [s.transactions_count for s in stops if s.transactions_count is not None]
        return {"stops": len(stops),
                "revenue_per_stop_cents": round(sum(sales) / len(sales)) if sales else None,
                "orders_per_stop": round(sum(orders) / len(orders), 1) if orders else None}

    return {**averages(history.run_stops),
            "by_location": {l: averages([s for s in history.run_stops if s.location_id == l])
                            for l in history.location_ids}}


def shortfall(history: History) -> dict:
    """What Learning still needs before there is a forecast."""
    weeks = len({s.date.isocalendar()[:2] for s in history.run_stops})
    return {"weeks": max(0, MIN_WEEKS - weeks), "stops": max(0, MIN_STOPS - len(history.run_stops))}


def candidate_segments(history: History) -> list[str]:
    """The groups that could exist given where and when the truck has served."""
    types = {history.locations[s.location_id].type for s in history.run_stops}
    out = ["loyal_local", "occasional"]
    if any(history.locations[s.location_id].type == "office" and s.date.weekday() < 5 for s in history.run_stops):
        out.append("office_worker")
    if types & {"brewery", "event"}:
        out.append("event_goer")
    if len({s.location_id for s in history.run_stops}) >= 3:
        out.append("route_follower")
    return out


def _choose_groups(history: History) -> dict:
    names = candidate_segments(history)
    design = Design(history, history.run_stops, names)
    limit = load_priors().identification["max_share_standard_error"]

    def errors_at(mode):
        return share_standard_errors(design.params(mode[None, :]), history, history.run_stops)

    errors = errors_at(design.mode(ROUGH_ITERATIONS))
    if max(errors) <= CLEARLY_NOT * limit:
        errors = errors_at(design.mode())
    split = max(errors) <= limit
    reason = ("The history can tell the groups apart." if split else
              "Your daily totals can't tell different kinds of customers apart, so everyone is counted as one group.")
    return {"split": split, "segments": names if split else ["all_regulars"], "reason": reason,
            "candidates": names, "share_standard_errors": [round(e, 3) for e in errors], "limit": limit}


def _past_weeks(draws: np.ndarray, actual: np.ndarray, usable: np.ndarray, start: date) -> list:
    """The holdout weeks that were scored, from the same draws as coverage_p10_p90. Not widened."""
    low, mid, high = np.percentile(draws, [10, 50, 90], axis=0)
    # Each week is 7 days from start and holds one Monday, which names it. Sales are whole cents,
    # so rounding the ends inward leaves every week as much inside or outside as it was scored.
    monday = start + timedelta(days=-start.weekday() % 7)
    return [{"week": (monday + timedelta(weeks=int(i))).isoformat(), "actual_cents": int(actual[i]),
             "p10": math.ceil(low[i] - 1e-9), "p50": round(float(mid[i])), "p90": math.floor(high[i] + 1e-9)}
            for i in np.flatnonzero(usable)]


def _next_weeks(history: History, params: ParamSet, as_of: date, seed: int, widening: float) -> list:
    """The current schedule carried forward, in calendar weeks, stretched like the forecasts."""
    out = simulate(history, params, Plan.current(history, as_of), weeks=NEXT_WEEKS + 1, seed=seed)
    low, mid, high = np.percentile(widen(out.monday_revenue[:, :NEXT_WEEKS], widening), [10, 50, 90], axis=0)
    return [{"week": (out.first_monday + timedelta(weeks=i)).isoformat(),
             "p10": round(float(low[i])), "p50": round(float(mid[i])), "p90": round(float(high[i]))}
            for i in range(NEXT_WEEKS)]


def _backtest(history: History, segments: list[str], seed: int, draws: int) -> dict | None:
    train_all, holdout_all = backtest.split(history.stops)
    if sum(s.ran for s in train_all) < MIN_TRAINING_STOPS or not any(s.ran for s in holdout_all):
        return None
    training = History(list(history.locations.values()), list(history.trucks.values()), train_all)
    fitted = fit(training, training.run_stops, segments, seed=seed, draws=draws)
    last = holdout_all[-1].date
    weeks = math.ceil(((last - holdout_all[0].date).days + 1) / 7)
    start = date.fromordinal(last.toordinal() - weeks * 7 + 1)
    out = simulate(training, fitted.params, Plan.from_stops(holdout_all, start), weeks=weeks, seed=seed)
    actual = {name: np.zeros(weeks) for name in ("revenue", "stops", "orders")}
    usable = {name: np.ones(weeks, dtype=bool) for name in actual}
    for s in holdout_all:
        if s.ran:
            week = (s.date - start).days // 7
            actual["stops"][week] += 1
            for name, value in (("revenue", s.gross_sales_cents), ("orders", s.transactions_count)):
                if value is None:
                    usable[name][week] = False
                else:
                    actual[name][week] += value
    if out.revenue_only:
        usable["orders"][:] = False
    if out.no_sales:
        usable["revenue"][:] = False
    # Ranges are widened on sales, or on orders when no sales were logged.
    measure = "orders" if out.no_sales else "revenue"
    kept = usable[measure]
    factor = backtest.widening(getattr(out, measure)[:, kept], actual[measure][kept]) if kept.any() else 1.0
    scores = {name: backtest.score(getattr(out, name), actual[name], usable[name]) for name in actual}
    # The same weeks again, told the weather and which stops went ahead. The gap between this
    # and the real score is what nobody could have known in advance.
    hindsight = replace(Plan.from_stops([s for s in holdout_all if s.ran], start), cancellations=False,
                        forecast_precip_mm={s.date: s.precip_mm for s in holdout_all if s.precip_mm is not None})
    ran = simulate(training, fitted.params, hindsight, weeks=weeks, seed=seed)
    return {"weeks": weeks, "scores": scores, "widening": factor, "max_rhat": fitted.max_rhat,
            "past": _past_weeks(out.revenue, actual["revenue"], usable["revenue"], start),
            "mape_for_stops_that_ran": backtest.score(ran.revenue, actual["revenue"], usable["revenue"])["mape"]}


def _ranges(params: ParamSet, design: Design) -> dict:
    def r(values):
        low, mid, high = np.percentile(values, [10, 50, 90])
        return {"p10": round(float(low), 4), "p50": round(float(mid), 4), "p90": round(float(high), 4)}

    out = {}
    for s, name in enumerate(params.segments):
        place = params.a[:, s, None] * params.location_affinity[:, s]
        time = params.t[:, s, None] * params.schedule_affinity[:, s]
        out[name] = {
            "group_size": r(params.size[:, s]), "base": r(params.b0[:, s]),
            "location_effect": {params.location_ids[i]: r(place[:, i]) for i in design.seen_locations},
            "time_effect": {SLOT_KEYS[k]: r(time[:, k]) for k in design.seen_keys},
            "price_sensitivity": r(params.p[:, s]), "rain_sensitivity": r(params.w[:, s]),
            "rain_threshold_mm": r(params.rain_threshold_mm[:, s]), "event_effect": r(params.e[:, s]),
            "loyalty": r(params.loyalty[:, s]), "habit_half_life_days": r(params.half_life[:, s])}
    return out


def _regulars(history: History, params: ParamSet) -> dict:
    """Estimated group sizes and how many came in the last 4 weeks and the 4 before."""
    line = Timeline.from_stops(history, history.run_stops, params.location_ids)
    probability = visit_probabilities(params, line)
    end = history.run_stops[-1].date.toordinal() + 1
    span = ACTIVE_WINDOW_WEEKS * 7
    comparable = history.run_stops[0].date.toordinal() < end - span and \
        ((line.day >= end - 2 * span) & (line.day < end - span)).any()
    recent = active_people(params, probability, line.day, end - span, end)
    earlier = active_people(params, probability, line.day, end - 2 * span, end - span)

    def r(values, digits=0):
        low, mid, high = np.percentile(values, [10, 50, 90])
        return {"p10": round(float(low), digits), "p50": round(float(mid), digits), "p90": round(float(high), digits)}

    return {"estimated": r(params.size.sum(axis=1)),
            "came_last_4_weeks": r(recent.sum(axis=1)), "came_4_weeks_before": r(earlier.sum(axis=1)),
            "trend": r(recent.sum(axis=1) / earlier.sum(axis=1), 3) if comparable else None,
            "by_segment": {name: {"estimated": r(params.size[:, i]), "came_last_4_weeks": r(recent[:, i])}
                           for i, name in enumerate(params.segments)}}


ASSUMPTIONS = [
    "Every order counts as one visit. Your records can't tell a regular from a walk-up.",
    "How many people are behind your orders is a rough estimate. It rests on an assumed visit frequency.",
    "Price changes aren't recorded, so how people react to one is assumed, not measured.",
    "People who came recently are more likely to come back, and that habit fades with gaps.",
    "Future weather is drawn from days in your records.",
    "Drive time is not used.",
]


def _recent(history: History) -> History:
    """The part of the history the model is fitted on: whole days, back far enough for MAX_FIT_STOPS."""
    if len(history.run_stops) <= MAX_FIT_STOPS:
        return history
    since = history.run_stops[-MAX_FIT_STOPS].date
    return History(list(history.locations.values()), list(history.trucks.values()),
                   [s for s in history.stops if s.date >= since])


def calibrate(history: History, as_of: date, seed: int = 0, draws: int = 500) -> Calibration:
    history = history.up_to(as_of)
    run = history.run_stops
    weeks = len({s.date.isocalendar()[:2] for s in run})
    places = len({s.location_id for s in run})
    last = run[-1].date if run else None
    stale = last is not None and (as_of - last).days >= STALE_AFTER_DAYS
    record = {"run_at": as_of.isoformat(), "seed": seed, "holdout_weeks": 0, "mape_revenue": None,
              "mape_stops": None, "mape_regular_visits": None, "coverage_p10_p90": None, "bias": None,
              "data_stops_used": len(run), "data_locations_used": places, "status": "learning"}
    result = Calibration(
        data_state="learning", stale=stale, as_of=as_of.isoformat(),
        last_stop_date=None if last is None else last.isoformat(), seed=seed, record=record,
        missing=shortfall(history), simple_averages=_simple_averages(history))
    if data_state(weeks, len(run), places, None) == "learning":
        return result

    limitations = []
    revenue_only = not history.has_counts
    if places == 1:
        limitations.append("single_location")
    if revenue_only:
        limitations.append("revenue_only")
    if not history.has_sales:
        limitations.append("no_sales_figures")
    if any(s.precip_mm is None for s in run):
        limitations.append("missing_weather")
    if len(history.location_ids) > places:
        limitations.append("location_without_history")

    fitted_on = _recent(history)
    record.update(data_stops_used=len(fitted_on.run_stops),
                  data_locations_used=len({s.location_id for s in fitted_on.run_stops}))
    result.groups = _choose_groups(fitted_on)
    segments = result.groups["segments"]
    tested = _backtest(fitted_on, segments, seed, draws)
    if tested is None:
        limitations.append("no_backtest")
    else:
        revenue = tested["scores"]["revenue"]
        primary = revenue if history.has_sales else tested["scores"]["orders"]
        record.update(holdout_weeks=tested["weeks"], mape_revenue=_round(revenue["mape"]),
                      mape_stops=_round(tested["scores"]["stops"]["mape"]),
                      mape_regular_visits=_round(tested["scores"]["orders"]["mape"]),
                      coverage_p10_p90=_round(primary["coverage"]), bias=_round(primary["bias"]))
        result.range_widening = tested["widening"]
        if tested["widening"] > 1:
            limitations.append("ranges_widened")

    fitted = fit(fitted_on, fitted_on.run_stops, segments, seed=seed, draws=draws)
    result.params = fitted.params
    result.data_state = data_state(weeks, len(run), places, record["mape_revenue"])
    record["status"] = "stale" if stale else result.data_state
    result.diagnostics = {"max_rhat": round(max(fitted.max_rhat, 0 if tested is None else tested["max_rhat"]), 3),
                          "acceptance": round(fitted.acceptance, 3),
                          "mape_revenue_for_stops_that_ran":
                              None if tested is None else _round(tested["mape_for_stops_that_ran"])}
    if result.diagnostics["max_rhat"] >= 1.2:
        limitations.append("fit_not_settled")
    if record["mape_revenue"] is not None and record["mape_revenue"] >= READY_MAPE:
        limitations.append("high_error")
    result.limitations = limitations
    result.parameter_ranges = _ranges(fitted.params, Design(fitted_on, fitted_on.run_stops, segments))
    result.regulars = None if places == 1 else _regulars(fitted_on, fitted.params)
    if history.has_sales:
        result.weekly_sales = {
            "past": [] if tested is None else tested["past"],
            "next": _next_weeks(history, fitted.params, as_of, seed, result.range_widening)}
    result.assumptions = list(ASSUMPTIONS)
    if len(fitted_on.run_stops) < len(run):
        since = fitted_on.run_stops[0].date
        result.assumptions.append(
            f"To keep runs quick, the model learns from your most recent {len(fitted_on.run_stops)} stops, "
            f"back to {since:%B} {since.day}, {since.year}.")
    if not result.groups["split"]:
        result.assumptions.append(result.groups["reason"])
    if revenue_only:
        result.assumptions.append("No order counts were logged, so only revenue is forecast.")
    if not history.has_sales:
        result.assumptions.append("No sales figures were logged, so money is not forecast.")
    if "missing_weather" in limitations:
        result.assumptions.append("Some stops have no weather recorded. They are treated as dry.")
    return result


def _round(value: float | None) -> float | None:
    return None if value is None else round(float(value), 4)


def forecast(history: History, calibration: Calibration, weeks: int = 12, seed: int | None = None,
             as_of: date | None = None) -> dict:
    """The baseline: the current schedule carried forward with nothing changed.

    as_of is the day the forecast is made. It defaults to the day of the calibration.
    """
    if calibration.params is None:
        raise NotEnoughData(calibration.missing)
    seed = calibration.seed if seed is None else seed
    as_of = as_of or date.fromisoformat(calibration.as_of)
    history = history.up_to(as_of)
    last = history.run_stops[-1].date if history.run_stops else None
    stale = last is not None and (as_of - last).days >= STALE_AFTER_DAYS
    plan = Plan.current(history, as_of)
    out = simulate(history, calibration.params, plan, weeks=weeks, seed=seed)
    result = summarize(out, calibration.range_widening)
    if "single_location" in calibration.limitations:
        result["weekly"]["regular_visits"] = None
        result["retention"], result["by_location"], result["by_segment"] = {}, {}, {}
    result.update(
        data_state=calibration.data_state, stale=stale,
        stale_message=(f"Your last data is from {last}; results may be out of date." if stale else None),
        calibration=calibration.record, limitations=calibration.limitations,
        assumptions=calibration.assumptions, seed=seed)
    return result
