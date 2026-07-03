"""Spark Rush — game configuration loader.

Loads the shared JSON configs from /config (single source of truth for math
AND frontend) and builds fast lookup structures for simulation.

Mirrors the role of `game_config.py` in a Stake Engine Math SDK game folder
(see games/0_0_cluster in the official SDK). When porting into the official
SDK, this class becomes the subclass of `src.config.config.Config`.
"""

from __future__ import annotations

import json
import os
from bisect import bisect_right

DEFAULT_CONFIG_DIR = os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "config")
)


def _load(config_dir: str, name: str) -> dict:
    with open(os.path.join(config_dir, name), "r", encoding="utf-8") as fh:
        return json.load(fh)


class WeightTable:
    """Cumulative weight table for O(log n) weighted draws."""

    def __init__(self, ids: list[str], weights: list[int]):
        self.ids: list[str] = []
        self.cumulative: list[int] = []
        total = 0
        for sym_id, weight in zip(ids, weights):
            if weight <= 0:
                continue
            total += weight
            self.ids.append(sym_id)
            self.cumulative.append(total)
        self.total = total
        if self.total <= 0:
            raise ValueError("Weight table has no positive weights")

    def draw(self, rng) -> str:
        roll = rng.randrange(self.total)
        return self.ids[bisect_right(self.cumulative, roll)]


class GameConfig:
    def __init__(self, config_dir: str | None = None):
        config_dir = config_dir or DEFAULT_CONFIG_DIR
        self.config_dir = config_dir

        game = _load(config_dir, "gameConfig.json")
        symbols = _load(config_dir, "symbols.json")
        paytable = _load(config_dir, "paytable.json")
        heat = _load(config_dir, "heatMeter.json")
        free_spins = _load(config_dir, "freeSpins.json")
        self.sim_defaults = _load(config_dir, "mathSimulation.json")

        self.game_id: str = game["gameId"]
        self.cols: int = game["gridColumns"]
        self.rows: int = game["gridRows"]
        self.min_cluster: int = game["minClusterSize"]
        self.max_win_x: int = game["maxWinCapX"]
        self.max_win_cents: int = self.max_win_x * 100
        self.rtp_target: float = game["rtpTarget"]
        self.win_multiplier_mode: str = game["winMultiplierMode"]

        # --- symbols ---
        self.symbols: dict[str, dict] = {s["id"]: s for s in symbols["symbols"]}
        self.paying_ids: list[str] = [
            s["id"] for s in symbols["symbols"] if s["canPay"]
        ]
        self.wild_id: str = next(
            s["id"] for s in symbols["symbols"] if s["type"] == "wild"
        )
        self.scatter_id: str = next(
            s["id"] for s in symbols["symbols"] if s["type"] == "scatter"
        )

        # weight tables keyed by (mode, phase): mode in {base, ante,
        # freeSpins}, phase in {initial, refill}. "ante" = base weights with
        # the Scatter weight multiplied (Forge Boost).
        ante_cfg = game.get("anteBet", {})
        self.ante_enabled: bool = ante_cfg.get("enabled", False)
        self.ante_cost: float = ante_cfg.get("costMultiplier", 1.25)
        ante_scatter_mult: float = ante_cfg.get("scatterWeightMultiplier", 2.0)
        scatter_id = next(
            s["id"] for s in symbols["symbols"] if s["type"] == "scatter")
        self.weight_tables: dict[tuple[str, str], WeightTable] = {}
        for mode, source, scatter_mult in (
                ("base", "base", 1.0),
                ("ante", "base", ante_scatter_mult),
                ("freeSpins", "freeSpins", 1.0)):
            for phase in ("initial", "refill"):
                ids, weights = [], []
                for s in symbols["symbols"]:
                    weight = int(s["weights"][source][phase])
                    if s["id"] == scatter_id:
                        weight = round(weight * scatter_mult)
                    ids.append(s["id"])
                    weights.append(weight)
                self.weight_tables[(mode, phase)] = WeightTable(ids, weights)

        # --- paytable: symbol -> list of (min_size, max_size, pay_cents) ---
        self.paytable: dict[str, list[tuple[int, int, int]]] = {}
        for entry in paytable["pays"]:
            tiers = [
                (t["minSize"], t["maxSize"], round(t["payX"] * 100))
                for t in entry["tiers"]
            ]
            self.paytable[entry["symbolId"]] = sorted(tiers)

        # --- heat meter ---
        levels = sorted(heat["levels"], key=lambda l: l["cascadeIndex"])
        self.heat_multipliers: list[int] = [l["multiplier"] for l in levels]

        # --- free spins ---
        self.fs_awards: list[tuple[int, int]] = sorted(
            (a["scatterCount"], a["spinsAwarded"]) for a in free_spins["awards"]
        )
        self.fs_min_scatters: int = self.fs_awards[0][0]
        self.fs_persistent_heat: bool = free_spins["persistentHeatEnabled"]
        self.fs_start_heat_index: int = free_spins["startHeatCascadeIndex"]
        self.fs_retrigger: bool = free_spins["retriggerEnabled"]

        buy_cfg = free_spins.get("buyFeature", {})
        self.buy_enabled: bool = buy_cfg.get("enabled", False)
        self.buy_cost_x: float = buy_cfg.get("costX", 100.0)

    def mode_cost(self, mode: str) -> float:
        return {"base": 1.0, "ante": self.ante_cost,
                "bonus": self.buy_cost_x}[mode]

    # ------------------------------------------------------------------
    def heat(self, cascade_index: int) -> int:
        """Heat multiplier for a cascade index, clamping at the top level."""
        idx = min(cascade_index, len(self.heat_multipliers) - 1)
        return self.heat_multipliers[max(0, idx)]

    def cluster_pay_cents(self, symbol_id: str, size: int) -> int:
        """Base pay (in cents of total bet) for a cluster, 0 if below min."""
        for min_size, max_size, cents in self.paytable.get(symbol_id, []):
            if min_size <= size <= max_size:
                return cents
        return 0

    def fs_spins_awarded(self, scatter_count: int) -> int:
        """Spins for a scatter count; counts above the table clamp to max."""
        if scatter_count < self.fs_min_scatters:
            return 0
        awarded = 0
        for needed, spins in self.fs_awards:
            if scatter_count >= needed:
                awarded = spins
        return awarded
