"""Loads priors.yaml. Each prior is a normal distribution on a transformed scale."""
from dataclasses import dataclass, replace
from functools import lru_cache
from pathlib import Path

import numpy as np
import yaml

PRIORS_PATH = Path(__file__).resolve().parents[2] / "priors.yaml"


@dataclass(frozen=True)
class Prior:
    transform: str  # log, logit or identity
    median: float
    sd: float
    bounds: tuple[float, float]

    def to_z(self, value):
        lo, hi = self.bounds
        if self.transform == "identity":
            return np.asarray(value, dtype=float)
        if self.transform == "log":
            return np.log(np.clip(value, lo if lo > 0 else 1e-9, hi))
        share = np.clip((np.asarray(value, dtype=float) - lo) / (hi - lo), 1e-6, 1 - 1e-6)
        return np.log(share / (1 - share))

    def from_z(self, z):
        lo, hi = self.bounds
        if self.transform == "logit":
            return lo + (hi - lo) / (1.0 + np.exp(-np.clip(z, -50, 50)))
        value = np.exp(np.clip(z, -50, 50)) if self.transform == "log" else np.asarray(z, dtype=float)
        return np.clip(value, lo, hi)

    @property
    def mean_z(self) -> float:
        return float(self.to_z(self.median))

    def z_bounds(self) -> tuple[float, float]:
        if self.transform == "logit":
            return (-12.0, 12.0)
        return (float(self.to_z(self.bounds[0])), float(self.to_z(self.bounds[1])))


@dataclass(frozen=True)
class Priors:
    parameters: dict[str, Prior]
    dispersion: Prior
    segments: dict[str, dict]
    identification: dict
    sales: dict
    cancellations: dict
    cards: dict

    def for_segment(self, segment: str) -> dict[str, Prior]:
        overrides = self.segments.get(segment, {})
        return {name: replace(prior, **{k: v for k, v in overrides.get(name, {}).items()})
                if isinstance(overrides.get(name), dict) else prior
                for name, prior in self.parameters.items()}


def _prior(raw: dict) -> Prior:
    return Prior(raw["transform"], float(raw["median"]), float(raw["sd"]), tuple(float(v) for v in raw["bounds"]))


@lru_cache(maxsize=4)
def load_priors(path: Path = PRIORS_PATH) -> Priors:
    raw = yaml.safe_load(Path(path).read_text())
    return Priors(
        parameters={name: _prior(value) for name, value in raw["parameters"].items()},
        dispersion=_prior(raw["observation"]["dispersion"]),
        segments=raw["segments"], identification=raw["identification"],
        sales=raw["sales"], cancellations=raw["cancellations"], cards=raw["cards"])
