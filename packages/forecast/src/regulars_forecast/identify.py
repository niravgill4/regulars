"""Can this history tell groups apart? (build prompt 5.5)

The test is the Cramer-Rao bound on each group's share of visits: the smallest
standard error any unbiased fit could reach with these stops.
"""
import numpy as np

from .data import History
from .fitting import Design
from .params import ParamSet, expected_orders, visit_probabilities

WEAK_PRIOR = 10.0  # a prior this many times wider than ours keeps the matrix invertible


def share_standard_errors(params: ParamSet, history: History, stops: list) -> list[float]:
    """One standard error per group, evaluated at the first draw of params."""
    point = params.take(np.array([0]))
    design = Design(history, stops, point.segments)
    design.mask = point.mask
    x = design.to_z(point)
    dim, step = len(x), 1e-4
    points = np.vstack([x + step * np.eye(dim), x - step * np.eye(dim)])
    moved = design.params(points)
    visits = moved.size[..., None] * visit_probabilities(moved, design.line)  # (2 dim, S, n)
    totals = visits.sum(axis=1)
    shares = visits.sum(axis=2) / totals.sum(axis=1, keepdims=True)
    jacobian = (totals[:dim] - totals[dim:]).T / (2 * step)       # (n, dim)
    gradient = (shares[:dim] - shares[dim:]).T / (2 * step)       # (S, dim)
    _, variance = expected_orders(point, history, stops, return_variance=True)
    usable = ~design.censored
    weighted = jacobian[usable] / np.sqrt(np.maximum(variance[0, usable], 1e-9))[:, None]
    information = weighted.T @ weighted + np.diag(1.0 / (WEAK_PRIOR * design.sd) ** 2)
    covariance = np.linalg.pinv(information, hermitian=True)
    return [float(np.sqrt(max(g @ covariance @ g, 0.0))) for g in gradient]
