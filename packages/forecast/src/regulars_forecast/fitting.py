"""Bayesian fit of the choice model to daily order counts (build prompt 5.5).

The likelihood runs the same forward pass as the simulation. Order counts are
negative binomial, and a sold-out stop only says demand was at least that high.
The posterior is sampled with many random-walk Metropolis chains run side by side.
"""
from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize
from scipy.special import betainc, gammaln

from .data import History
from .model import SLOT_KEYS, WEEKDAYS, slot_key
from .params import PER_SEGMENT, ParamSet, Timeline, visit_probabilities
from .priors import load_priors

CHAINS = 64
WARMUP = 3000
SAMPLING = 3200
KEEP_EVERY = 50
SCALARS = ("rain_sensitivity", "rain_threshold_mm", "event_effect", "loyalty", "habit_half_life_days")
UNSEEN_SPREAD = 0.6  # log-scale spread for a place or time with no history


class Design:
    """Which parameters the history can speak to, and how they map to a ParamSet."""

    def __init__(self, history: History, stops: list, segments: list[str]):
        self.history, self.stops, self.segments = history, stops, list(segments)
        self.priors = load_priors()
        self.location_ids = list(history.location_ids)
        self.line = Timeline.from_stops(history, stops, self.location_ids)
        self.seen_locations = np.unique(self.line.location)
        self.seen_keys = np.unique(self.line.key)
        self.revenue_only = not any(s.transactions_count is not None for s in stops)
        value = self.priors.sales["default_order_value_cents"]
        if self.revenue_only:
            self.y = np.array([round(s.gross_sales_cents / value) for s in stops], dtype=float)
        else:
            counted = [(s.gross_sales_cents, s.transactions_count) for s in stops
                       if s.gross_sales_cents and s.transactions_count]
            if counted:
                value = sum(g for g, _ in counted) / sum(c for _, c in counted)
            self.y = np.array([s.transactions_count if s.transactions_count is not None
                               else round(s.gross_sales_cents / value) for s in stops], dtype=float)
        capacity = np.array([np.inf if self.revenue_only else history.capacity(s) for s in stops])
        self.censored = np.array([s.sold_out_at is not None for s in stops]) | (self.y >= capacity)
        self.typical = max(float(self.y.mean()), 1.0)
        self.mask = np.stack([self._mask(name) for name in self.segments])

        mean, sd, low, high, self.slices = [], [], [], [], []

        def add(prior, count):
            start = len(mean)
            lo, hi = prior.z_bounds()
            mean.extend([prior.mean_z] * count)
            sd.extend([prior.sd] * count)
            low.extend([lo] * count)
            high.extend([hi] * count)
            return slice(start, start + count)

        for name in self.segments:
            prior = self.priors.for_segment(name)
            entry = {"prior": prior,
                     "size_multiplier": add(prior["size_multiplier"], 1), "b0": add(prior["b0"], 1),
                     "location_effect": add(prior["location_effect"], len(self.seen_locations)),
                     "time_effect": add(prior["time_effect"], len(self.seen_keys))}
            entry.update({key: add(prior[key], 1) for key in SCALARS})
            self.slices.append(entry)
        self.dispersion_slice = add(self.priors.dispersion, 1)
        self.mean, self.sd = np.array(mean), np.array(sd)
        self.low, self.high = np.array(low), np.array(high)

    def _mask(self, segment: str) -> np.ndarray:
        spec = self.priors.segments.get(segment, {})
        days = spec.get("weekdays", WEEKDAYS)
        types = spec.get("location_types")
        by_location = np.array([types is None or self.history.locations[l].type in types for l in self.location_ids])
        by_key = np.array([k.split(":")[0] in days for k in SLOT_KEYS])
        return by_location[:, None] & by_key[None, :]

    def params(self, z: np.ndarray, rng: np.random.Generator | None = None) -> ParamSet:
        """Turns parameter vectors (M, dim) into M draws.

        Places and times with no history take the typical value of the seen ones,
        with extra spread when rng is given.
        """
        M, S, L = len(z), len(self.segments), len(self.location_ids)
        columns = {name: np.zeros((M, S)) for name in PER_SEGMENT}
        affinity = np.zeros((M, S, L))
        schedule = np.zeros((M, S, len(SLOT_KEYS)))
        for s, entry in enumerate(self.slices):
            prior = entry["prior"]
            value = lambda key: prior[key].from_z(z[:, entry[key]])

            def full(key, seen, size):
                raw = z[:, entry[key]]
                out = np.repeat(raw.mean(axis=1, keepdims=True), size, axis=1)
                if rng is not None:
                    out = out + UNSEEN_SPREAD * rng.standard_normal((M, size))
                out[:, seen] = raw
                return prior[key].from_z(out)

            beta = full("location_effect", self.seen_locations, L)
            gamma = full("time_effect", self.seen_keys, len(SLOT_KEYS))
            columns["a"][:, s] = beta.sum(axis=1)
            affinity[:, s] = beta / beta.sum(axis=1, keepdims=True)
            columns["t"][:, s] = gamma.max(axis=1)
            schedule[:, s] = gamma / gamma.max(axis=1, keepdims=True)
            columns["size"][:, s] = value("size_multiplier")[:, 0] * self.typical / S
            columns["b0"][:, s] = value("b0")[:, 0]
            columns["w"][:, s] = value("rain_sensitivity")[:, 0]
            columns["rain_threshold_mm"][:, s] = value("rain_threshold_mm")[:, 0]
            columns["e"][:, s] = value("event_effect")[:, 0]
            columns["loyalty"][:, s] = value("loyalty")[:, 0]
            columns["half_life"][:, s] = value("habit_half_life_days")[:, 0]
            # Prices never change in the history, so price sensitivity stays at its prior.
            price = prior["price_sensitivity"]
            noise = rng.standard_normal(M) if rng is not None else 0.0
            columns["p"][:, s] = price.from_z(price.mean_z + price.sd * noise)
        return ParamSet(segments=list(self.segments), location_ids=list(self.location_ids),
                        location_affinity=affinity, schedule_affinity=schedule,
                        dispersion=self.priors.dispersion.from_z(z[:, self.dispersion_slice])[:, 0],
                        mask=self.mask, **columns)

    def to_z(self, params: ParamSet) -> np.ndarray:
        """The parameter vector for one draw of a ParamSet with these segments."""
        z = self.mean.copy()
        S = len(self.segments)
        for s, entry in enumerate(self.slices):
            prior = entry["prior"]
            values = {
                "size_multiplier": params.size[0, s] * S / self.typical, "b0": params.b0[0, s],
                "location_effect": (params.a[0, s] * params.location_affinity[0, s])[self.seen_locations],
                "time_effect": (params.t[0, s] * params.schedule_affinity[0, s])[self.seen_keys],
                "rain_sensitivity": params.w[0, s], "rain_threshold_mm": params.rain_threshold_mm[0, s],
                "event_effect": params.e[0, s], "loyalty": params.loyalty[0, s],
                "habit_half_life_days": params.half_life[0, s]}
            for key, value in values.items():
                z[entry[key]] = prior[key].to_z(value)
        if np.isfinite(params.dispersion[0]):
            z[self.dispersion_slice] = self.priors.dispersion.to_z(params.dispersion[0])
        return z

    def expected(self, params: ParamSet) -> np.ndarray:
        return (params.size[..., None] * visit_probabilities(params, self.line)).sum(axis=1)

    # The search works in other coordinates, u. Base utility, place effects, time effects and
    # group size trade off along curves that random steps follow badly. u holds what the data
    # does pin down instead: the overall level, and level times size. Both changes of variable
    # have a unit Jacobian, so the priors need no correction.
    def z_from_u(self, u: np.ndarray) -> np.ndarray:
        z = u.copy()
        for entry in self.slices:
            level = u[:, entry["b0"]][:, 0]
            z[:, entry["b0"]] = (level - self._typical_effects(u, entry))[:, None]
            z[:, entry["size_multiplier"]] = u[:, entry["size_multiplier"]] + np.logaddexp(0.0, -level)[:, None]
        return z

    def u_from_z(self, z: np.ndarray) -> np.ndarray:
        u = z.copy()
        for entry in self.slices:
            level = z[:, entry["b0"]][:, 0] + self._typical_effects(z, entry)
            u[:, entry["b0"]] = level[:, None]
            u[:, entry["size_multiplier"]] = z[:, entry["size_multiplier"]] - np.logaddexp(0.0, -level)[:, None]
        return u

    def _typical_effects(self, values: np.ndarray, entry: dict) -> np.ndarray:
        return sum(entry["prior"][key].from_z(values[:, entry[key]]).mean(axis=1)
                   for key in ("location_effect", "time_effect"))

    def log_posterior(self, u: np.ndarray) -> np.ndarray:
        z = self.z_from_u(u)
        inside = ((z >= self.low) & (z <= self.high)).all(axis=1)
        params = self.params(np.clip(z, self.low, self.high))
        mu = np.maximum(self.expected(params), 1e-9)
        phi = params.dispersion[:, None]
        y = self.y
        log_total = np.log(phi + mu)
        exact = (gammaln(y + phi) - gammaln(phi) - gammaln(y + 1)
                 + phi * (np.log(phi) - log_total) + y * (np.log(mu) - log_total))
        total = exact[:, ~self.censored].sum(axis=1)
        sold_out = self.censored & (y > 0)
        if sold_out.any():
            at_least = betainc(y[sold_out], phi, (mu / (mu + phi))[:, sold_out])
            total += np.log(np.maximum(at_least, 1e-300)).sum(axis=1)
        prior = -0.5 * (((z - self.mean) / self.sd) ** 2).sum(axis=1)
        return np.where(inside, total + prior, -np.inf)

    def mode(self, iterations: int = 500) -> np.ndarray:
        """Most probable parameter vector. Fewer iterations give a rough one, much sooner."""
        dim, step = len(self.mean), 1e-4
        offsets = np.vstack([np.zeros(dim), step * np.eye(dim), -step * np.eye(dim)])

        def negative(x):
            f = self.log_posterior(x + offsets)
            # A point past a hard limit scores -inf. Treat it as flat and very unlikely.
            f = np.maximum(np.where(np.isfinite(f), f, -1e10), -1e10)
            return -f[0], -(f[1:dim + 1] - f[dim + 1:]) / (2 * step)

        start = self.u_from_z(self.mean[None, :])[0]
        found = minimize(negative, start, jac=True, method="L-BFGS-B", options={"maxiter": iterations})
        return found.x

    def covariance_at(self, x: np.ndarray) -> np.ndarray:
        """Inverse of the curvature at x, used to shape the first proposals."""
        dim, step = len(x), 1e-3
        pairs = [(i, j) for i in range(dim) for j in range(i, dim)]
        points = []
        for i, j in pairs:
            for si, sj in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
                point = x.copy()
                point[i] += si * step
                point[j] += sj * step
                points.append(point)
        f = self.log_posterior(np.array(points))
        f = np.where(np.isfinite(f), f, -1e10).reshape(-1, 4)
        hessian = np.zeros((dim, dim))
        for (i, j), (pp, pm, mp, mm) in zip(pairs, f):
            hessian[i, j] = hessian[j, i] = (pp - pm - mp + mm) / (4 * step * step)
        values, vectors = np.linalg.eigh(-hessian)
        floor = 1.0 / self.sd.max() ** 2
        return (vectors / np.maximum(values, floor)) @ vectors.T


@dataclass(frozen=True, eq=False)
class Fit:
    params: ParamSet
    max_rhat: float
    acceptance: float


def _rhat(chains: np.ndarray) -> np.ndarray:
    """Gelman-Rubin statistic per parameter from samples shaped (n, chains, dim)."""
    n = len(chains)
    within = chains.var(axis=0, ddof=1).mean(axis=0)
    between = n * chains.mean(axis=0).var(axis=0, ddof=1)
    return np.sqrt(((n - 1) / n * within + between / n) / np.maximum(within, 1e-12))


def fit(history: History, stops: list, segments: list[str], seed: int = 0, draws: int = 500) -> Fit:
    design = Design(history, stops, segments)
    rng = np.random.default_rng([seed, 10])
    dim = len(design.mean)
    start = design.mode()
    root = np.linalg.cholesky(design.covariance_at(start) + 1e-8 * np.eye(dim))
    u = start + 0.3 * rng.standard_normal((CHAINS, dim)) @ root.T
    logp = design.log_posterior(u)
    outside = ~np.isfinite(logp)
    u[outside], logp[outside] = start, design.log_posterior(start[None, :])[0]
    scale, accepted, history_u, kept, archive = 2.38 / np.sqrt(dim), 0.0, [], [], None
    random_walk = 0.0
    for step in range(1, WARMUP + SAMPLING + 1):
        if step % 2 and len(history_u) >= 10:
            # Differential evolution from past states: follows curved ridges that a fixed
            # ellipse does not. The archive stops growing after warmup, so it is symmetric.
            if archive is None or step <= WARMUP:
                archive = np.concatenate(history_u[len(history_u) // 2:])
            a, b = rng.integers(0, len(archive), (2, CHAINS))
            jump = 1.0 if step % 10 == 9 else 2.38 / np.sqrt(2 * dim)
            proposal = u + jump * (archive[a] - archive[b]) + 1e-4 * rng.standard_normal((CHAINS, dim))
        else:
            proposal = u + scale * rng.standard_normal((CHAINS, dim)) @ root.T
        proposed = design.log_posterior(proposal)
        take = np.log(rng.random(CHAINS)) < proposed - logp
        u = np.where(take[:, None], proposal, u)
        logp = np.where(take, proposed, logp)
        accepted += take.mean()
        if step <= WARMUP:
            random_walk += 0.0 if step % 2 and len(history_u) >= 10 else take.mean()
            if step % 10 == 0:
                history_u.append(u)
            if step % 50 == 0:
                rate = random_walk / (25 if len(history_u) > 10 else 50)
                scale *= 0.8 if rate < 0.18 else 1.25 if rate > 0.35 else 1.0
                random_walk = 0.0
            if step in (750, 1500, 2250):
                pooled = np.concatenate(history_u[len(history_u) // 2:])
                root = np.linalg.cholesky(np.cov(pooled.T) + 1e-8 * np.eye(dim))
                scale = 2.38 / np.sqrt(dim)
            if step == WARMUP:
                accepted = 0.0
        elif step % KEEP_EVERY == 0:
            kept.append(u)
    chains = np.array(kept)
    flat = design.z_from_u(chains.reshape(-1, dim))
    pick = np.linspace(0, len(flat) - 1, draws).astype(int)
    return Fit(design.params(flat[pick], np.random.default_rng([seed, 11])),
               float(_rhat(chains).max()), float(accepted / SAMPLING))
