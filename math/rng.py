"""Deterministic RNG streams for reproducible simulations.

Every simulation id gets its own independent stream derived from
(master_seed, sim_id), so a single simulation can be replayed in isolation
and results are identical regardless of thread count or run order.

For production on Stake Engine the RNG question disappears: the RGS selects
pre-simulated rounds from the published lookup table, so no runtime RNG is
shipped with the game. This module only drives offline simulation.
"""

from __future__ import annotations

import random


def make_rng(master_seed: int, sim_id: int) -> random.Random:
    # Mix the two values so consecutive sim ids do not produce correlated
    # Mersenne-Twister seeds.
    mixed = (master_seed * 0x9E3779B97F4A7C15 + sim_id * 0xBF58476D1CE4E5B9) % (2**63)
    return random.Random(mixed)
