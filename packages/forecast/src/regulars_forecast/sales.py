"""Order value and cancellations, taken straight from the history (build prompt 5.6)."""
from dataclasses import dataclass

import numpy as np

from .data import History
from .priors import Priors


@dataclass(frozen=True, eq=False)
class OrderValue:
    mean: np.ndarray  # (L, 7) cents per order by location and weekday
    se: np.ndarray    # (L,) relative uncertainty of the location's mean
    noise: float      # relative stop-to-stop spread
    revenue_only: bool

    @classmethod
    def fit(cls, history: History, location_ids: list[str], priors: Priors) -> "OrderValue":
        cfg = priors.sales
        seen = [(s.location_id, s.date.weekday(), s.gross_sales_cents / s.transactions_count)
                for s in history.run_stops if s.gross_sales_cents and s.transactions_count]
        L = len(location_ids)
        if not seen:
            value = float(cfg["default_order_value_cents"])
            return cls(np.full((L, 7), value), np.zeros(L), 0.0, revenue_only=not history.has_counts)
        values = np.array([v for *_, v in seen])
        overall = values.mean()
        spread = values.std() / overall if len(values) > 1 else 0.1
        mean, se, residual = np.full((L, 7), overall), np.full(L, max(spread, 0.15)), []
        k = cfg["location_shrinkage_stops"]
        for i, lid in enumerate(location_ids):
            here = np.array([v for l, _, v in seen if l == lid])
            if not len(here):
                continue
            centre = (here.sum() + k * overall) / (len(here) + k)
            mean[i] = centre
            se[i] = spread / np.sqrt(len(here))
            for wd in range(7):
                day = [v for l, d, v in seen if l == lid and d == wd]
                if len(day) >= cfg["weekday_min_stops"]:
                    mean[i, wd] = np.mean(day)
            residual += [v / mean[i, wd] - 1 for l, wd, v in seen if l == lid]
        return cls(mean, se, float(np.std(residual)), revenue_only=not history.has_counts)


@dataclass(frozen=True, eq=False)
class Cancellations:
    other: np.ndarray   # (L,) chance of cancelling for a reason other than heavy rain
    weather: float      # extra chance on a heavy-rain day
    heavy_rain_mm: float

    @classmethod
    def fit(cls, history: History, location_ids: list[str], priors: Priors) -> "Cancellations":
        cfg = priors.cancellations
        heavy = cfg["heavy_rain_mm"]
        wet = [s for s in history.stops if (s.precip_mm or 0) >= heavy]
        alpha, beta = cfg["weather_prior"]
        weather = (sum(s.cancel_reason == "weather" for s in wet) + alpha) / (len(wet) + alpha + beta)
        # Only a heavy-rain weather cancellation is explained by the weather term.
        other = [s for s in history.stops
                 if not (s.cancel_reason == "weather" and (s.precip_mm or 0) >= heavy)]
        alpha, beta = cfg["base_prior"]
        overall = (sum(s.cancelled for s in other) + alpha) / (len(other) + alpha + beta)
        k = cfg["location_shrinkage_stops"]
        rates = []
        for lid in location_ids:
            here = [s for s in other if s.location_id == lid]
            rates.append((sum(s.cancelled for s in here) + k * overall) / (len(here) + k))
        return cls(np.array(rates), float(weather), float(heavy))
