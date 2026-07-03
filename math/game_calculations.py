"""Pure game calculations: board generation, cluster detection, tumbles.

Board representation: `board[col][row]` with row 0 at the TOP of the grid.
A cell is a dict: `{"name": "H1"}`; Wild cells additionally carry
`{"name": "W", "multiplier": <heat value at landing>}`.

Cluster rules (Spark Rush):
  * 5+ identical paying symbols connected horizontally/vertically.
  * Wilds substitute for every paying symbol; a cluster must contain at
    least one real (non-Wild) symbol.
  * Cluster multiplier = SUM of the multiplier values of Wilds inside the
    cluster, or x1 if no Wild participates ("wildAdditive" mode).
  * A Wild that could join clusters of several symbol types is resolved
    greedily to the highest-paying interpretation: lock in the best cluster,
    consume its cells, re-evaluate the rest (documented MVP decision).
"""

from __future__ import annotations

from game_config import GameConfig


class GameCalculations:
    def __init__(self, cfg: GameConfig):
        self.cfg = cfg

    # ------------------------------------------------------------ boards
    def generate_board(self, rng, mode: str) -> list[list[dict]]:
        """Fresh initial board for a spin. Wild multipliers are assigned by
        the caller (they depend on the current heat level)."""
        table = self.cfg.weight_tables[(mode, "initial")]
        return [
            [{"name": table.draw(rng)} for _ in range(self.cfg.rows)]
            for _ in range(self.cfg.cols)
        ]

    def assign_wild_multipliers(self, cells: list[dict], heat_multiplier: int) -> None:
        for cell in cells:
            if cell["name"] == self.cfg.wild_id and "multiplier" not in cell:
                cell["multiplier"] = heat_multiplier

    def count_scatters(self, cells: list[dict]) -> int:
        return sum(1 for cell in cells if cell["name"] == self.cfg.scatter_id)

    def all_cells(self, board: list[list[dict]]) -> list[dict]:
        return [cell for col in board for cell in col]

    # ---------------------------------------------------------- clusters
    def find_clusters(self, board: list[list[dict]], heat_multiplier: int) -> list[dict]:
        """All winning clusters after greedy wild-conflict resolution.

        Returns cluster dicts:
          {symbol, positions [[col,row],...], size, basePay, wildMultipliers,
           clusterMultiplier, win}   (pays in cents of total bet)
        """
        consumed: set[tuple[int, int]] = set()
        results: list[dict] = []
        while True:
            candidates = self._candidate_clusters(board, consumed, heat_multiplier)
            if not candidates:
                break
            # Highest win first; deterministic tie-break on size then symbol.
            best = max(candidates, key=lambda c: (c["win"], c["size"], c["symbol"]))
            results.append(best)
            consumed.update((p[0], p[1]) for p in best["positions"])
        return results

    def _candidate_clusters(self, board, consumed: set[tuple[int, int]],
                            heat_multiplier: int) -> list[dict]:
        cfg = self.cfg
        candidates: list[dict] = []
        for symbol_id in cfg.paying_ids:
            visited: set[tuple[int, int]] = set()
            for col in range(cfg.cols):
                for row in range(cfg.rows):
                    pos = (col, row)
                    if pos in visited or pos in consumed:
                        continue
                    name = board[col][row]["name"]
                    if name != symbol_id:
                        continue  # BFS only seeds from real symbols
                    cluster = self._flood_fill(board, symbol_id, pos, consumed)
                    visited.update(cluster)
                    real = [p for p in cluster
                            if board[p[0]][p[1]]["name"] == symbol_id]
                    if len(cluster) < cfg.min_cluster or not real:
                        continue
                    candidates.append(
                        self._score_cluster(board, symbol_id, cluster, heat_multiplier)
                    )
        return candidates

    def _flood_fill(self, board, symbol_id: str, start: tuple[int, int],
                    consumed: set[tuple[int, int]]) -> set[tuple[int, int]]:
        cfg = self.cfg
        wild = cfg.wild_id
        stack = [start]
        cluster = {start}
        while stack:
            col, row = stack.pop()
            for ncol, nrow in ((col + 1, row), (col - 1, row),
                               (col, row + 1), (col, row - 1)):
                npos = (ncol, nrow)
                if not (0 <= ncol < cfg.cols and 0 <= nrow < cfg.rows):
                    continue
                if npos in cluster or npos in consumed:
                    continue
                name = board[ncol][nrow]["name"]
                if name == symbol_id or name == wild:
                    cluster.add(npos)
                    stack.append(npos)
        return cluster

    def _score_cluster(self, board, symbol_id: str,
                       cluster: set[tuple[int, int]], heat_multiplier: int) -> dict:
        cfg = self.cfg
        size = len(cluster)
        base_cents = cfg.cluster_pay_cents(symbol_id, size)
        wild_mults = [
            board[c][r].get("multiplier", 1)
            for (c, r) in cluster
            if board[c][r]["name"] == cfg.wild_id
        ]
        cluster_mult = sum(wild_mults) if wild_mults else 1
        if cfg.win_multiplier_mode == "heatOnAllWins":
            cluster_mult *= heat_multiplier
        return {
            "symbol": symbol_id,
            "positions": sorted([c, r] for (c, r) in cluster),
            "size": size,
            "basePay": base_cents,
            "wildMultipliers": wild_mults,
            "clusterMultiplier": cluster_mult,
            "win": base_cents * cluster_mult,
        }

    # ------------------------------------------------------------ tumble
    def tumble(self, board, removed: set[tuple[int, int]], rng, mode: str):
        """Remove `removed` cells, apply gravity, refill from the top.

        Returns (new_symbols_per_column, new_cells): live references to the
        cell dicts just added, so the caller can assign wild multipliers and
        count scatters BEFORE the tumbleBoard event serializes them.
        Scatters are never in `removed`; they fall with gravity like
        everything else.
        """
        cfg = self.cfg
        table = cfg.weight_tables[(mode, "refill")]
        new_symbols: list[list[dict]] = []
        new_cells: list[dict] = []
        for col in range(cfg.cols):
            kept = [board[col][row] for row in range(cfg.rows)
                    if (col, row) not in removed]
            fresh = [{"name": table.draw(rng)} for _ in range(cfg.rows - len(kept))]
            board[col] = fresh + kept
            new_symbols.append(fresh)
            new_cells.extend(fresh)
        return new_symbols, new_cells
