"""Reusable game executables: the cascade/tumble sequence.

Sits between the pure calculations and the spin orchestration, mirroring
`game_executables.py` in official Math SDK game folders.

Heat Meter timing (per game design):
  1. Evaluate wins at the CURRENT heat index.
  2. Remove winning symbols, tumble, refill.
  3. Increment the cascade counter -> heat moves to the next level.
  4. Wilds that just landed receive the NEW heat value.
In "wildAdditive" mode the heat value itself never multiplies wins directly;
it is carried into the game exclusively by the Wilds that land while the
forge is hot.
"""

from __future__ import annotations

import game_events as ev
from game_calculations import GameCalculations


class GameExecutables(GameCalculations):
    def run_tumble_sequence(self, board, rng, mode: str, game_type: str,
                            book: ev.Book, heat_index: int,
                            round_total_cents: int):
        """Run cascades until no wins remain or the max win cap is hit.

        Returns (sequence_win_cents, heat_index, new_scatters, capped,
        round_total_cents). `heat_index` persists across Free Spins; the
        base game passes 0 and discards the returned value at spin end.
        """
        cfg = self.cfg
        sequence_win = 0
        new_scatters = 0
        capped = False

        while True:
            heat_mult = cfg.heat(heat_index)
            clusters = self.find_clusters(board, heat_mult)
            if not clusters:
                break

            cascade_win = sum(c["win"] for c in clusters)
            # Max win cap: clip so the round total lands exactly on the cap,
            # then stop all further accumulation.
            if round_total_cents + cascade_win >= cfg.max_win_cents:
                cascade_win = cfg.max_win_cents - round_total_cents
                capped = True

            sequence_win += cascade_win
            round_total_cents += cascade_win

            book.add(ev.win_info(clusters, cascade_win, heat_mult, game_type))
            book.add(ev.set_total_win(round_total_cents))

            if capped:
                book.add(ev.max_win_reached(round_total_cents))
                break

            removed = {(p[0], p[1]) for c in clusters for p in c["positions"]}

            heat_index += 1
            next_heat = cfg.heat(heat_index)

            new_symbols, new_cells = self.tumble(board, removed, rng, mode)
            self.assign_wild_multipliers(new_cells, next_heat)
            new_scatters += self.count_scatters(new_cells)

            book.add(ev.tumble_board(
                sorted([c, r] for (c, r) in removed), new_symbols, board))
            book.add(ev.heat_level(heat_index, next_heat, game_type))

        return sequence_win, heat_index, new_scatters, capped, round_total_cents
