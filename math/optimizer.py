"""Lookup-table weight optimizer.

The RGS selects a simulation from the lookup table with probability
proportional to its weight, and pays that book's payout. So a mode's
PUBLISHED RTP is the weight-averaged payout:

    RTP = sum(weight_i * payout_i) / sum(weight_i) / (cost * 100)

With uniform weights (weight = 1) that is just the raw sample mean, which
for a heavy-tailed 10,000x game (a) drifts far from target on any finite
sample and (b) differs between modes — exactly the "NOT COMPLIANT" and
"cross-mode variance" failures the ACP reports.

This module reshapes the weights so each mode's published RTP lands EXACTLY
on target, with minimal distortion of the natural win distribution. It uses
exponential tilting  w_i ∝ exp(λ · payout_i)  — the maximum-entropy (minimum
KL-divergence from uniform) reweighting that hits a target mean, which is
the same principle the official Rust optimizer applies. λ is found by
bisection; the closer the raw sample already is to target, the gentler the
tilt (near-uniform weights).
"""

from __future__ import annotations

import math

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:  # pragma: no cover
    HAS_NUMPY = False

# largest integer weight before rounding — high enough that the ratio
# between weights survives rounding to full precision
INT_SCALE = 10_000_000


def optimize_weights(payouts_cents: list[int], target_cents: float,
                     max_ratio: float = 1e9) -> tuple[list[int], float]:
    """Integer weights (uint64-safe) so the weighted mean payout equals
    `target_cents`. Returns (weights, lambda).

    Raises ValueError if the target is not strictly inside the sampled
    payout range (can't reweight past the min/max present in the books —
    the remedy there is more simulations, not weighting).
    """
    if HAS_NUMPY:
        return _optimize_numpy(payouts_cents, target_cents, max_ratio)
    return _optimize_pure(payouts_cents, target_cents, max_ratio)


def _check(lo: float, hi: float, target: float) -> None:
    if not (lo < target < hi):
        raise ValueError(
            f"target mean {target:.1f} cents is outside the sampled payout "
            f"range [{lo:.0f}, {hi:.0f}] — generate more simulations so the "
            f"books span the target (heavy tail undersampled).")


def _optimize_numpy(payouts_cents, target_cents, max_ratio):
    p = np.asarray(payouts_cents, dtype=np.float64)
    _check(float(p.min()), float(p.max()), target_cents)
    scale = float(p.max()) or 1.0
    x = p / scale  # normalized to [0, 1] for numerical stability

    def weighted_mean(lam: float) -> float:
        shift = max(0.0, lam)                 # max of lam*x over x in [0,1]
        w = np.exp(lam * x - shift)           # exponents <= 0, no overflow
        return float((w * p).sum() / w.sum())

    lam_lo, lam_hi = -300.0, 300.0
    for _ in range(120):                      # ~1e-88 precision on lambda
        mid = 0.5 * (lam_lo + lam_hi)
        if weighted_mean(mid) < target_cents:
            lam_lo = mid
        else:
            lam_hi = mid
    lam = 0.5 * (lam_lo + lam_hi)

    shift = max(0.0, lam)
    w = np.exp(lam * x - shift)
    # scale so the LARGEST weight ≈ 1e7 before rounding: this preserves the
    # ratio between weights to ~7 significant digits, so the fractional tilt
    # across mid-payout sims survives integer rounding (normalizing by the
    # minimum then rounding would flatten them all to 1 and undershoot).
    peak = float(w.max()) or 1.0
    w = np.clip(np.round(w / peak * INT_SCALE), 1, max_ratio).astype(np.uint64)
    return w.tolist(), lam


def _optimize_pure(payouts_cents, target_cents, max_ratio):  # pragma: no cover
    p = payouts_cents
    _check(min(p), max(p), target_cents)
    scale = max(p) or 1.0
    x = [pi / scale for pi in p]

    def weighted_mean(lam: float) -> float:
        shift = max(0.0, lam)
        num = den = 0.0
        for xi, pi in zip(x, p):
            w = math.exp(lam * xi - shift)
            num += w * pi
            den += w
        return num / den

    lam_lo, lam_hi = -300.0, 300.0
    for _ in range(120):
        mid = 0.5 * (lam_lo + lam_hi)
        if weighted_mean(mid) < target_cents:
            lam_lo = mid
        else:
            lam_hi = mid
    lam = 0.5 * (lam_lo + lam_hi)

    shift = max(0.0, lam)
    raw = [math.exp(lam * xi - shift) for xi in x]
    peak = max(raw) or 1.0
    weights = [min(max_ratio, max(1, round(w / peak * INT_SCALE))) for w in raw]
    return [int(w) for w in weights], lam


def weighted_rtp(payouts_cents: list[int], weights: list[int],
                 cost: float) -> float:
    total_w = sum(weights)
    total_wp = sum(w * p for w, p in zip(weights, payouts_cents))
    return (total_wp / total_w) / (cost * 100)
