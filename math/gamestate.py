"""Spin orchestration: base game + Forge Free Spins.

`run_spin(sim_id)` simulates one complete paid round and returns
(book_dict, stats) where the book follows the Stake Engine publish format:
{id, payoutMultiplier, events}. Mirrors `gamestate.py` of an official Math
SDK game folder; when porting, this logic moves into the SDK's
`GameState.run_spin()` override.
"""

from __future__ import annotations

import game_events as ev
from game_executables import GameExecutables
from rng import make_rng


class GameState(GameExecutables):
    def run_spin(self, sim_id: int, master_seed: int, mode: str = "base"):
        """One paid round in the given mode.

        base   — normal weights.
        ante   — Forge Boost: base-game weight tables with boosted Scatter
                 weight (cost multiplier handled by index.json / RGS).
        bonus  — Bonus Buy: fair rounds are acceptance-resampled until one
                 triggers Forge Free Spins; only the triggering round is
                 kept. No pays or weights are altered.
        """
        rng = make_rng(master_seed, sim_id)
        weights_mode = "ante" if mode == "ante" else "base"
        if mode == "bonus":
            for _ in range(100_000):
                book, stats = self._play_round(sim_id, rng, weights_mode)
                if stats["triggered"]:
                    return book, stats
            raise RuntimeError("bonus mode: no trigger in 100k attempts")
        return self._play_round(sim_id, rng, weights_mode)

    def _play_round(self, sim_id: int, rng, weights_mode: str):
        cfg = self.cfg
        book = ev.Book(sim_id)

        total_cents = 0
        base_cents = 0
        fs_cents = 0
        capped = False

        # ----------------------------------------------------- base game
        # Heat resets to x1 at the start of every paid spin.
        heat_index = 0
        board = self.generate_board(rng, weights_mode)
        self.assign_wild_multipliers(self.all_cells(board), cfg.heat(heat_index))
        scatters = self.count_scatters(self.all_cells(board))
        book.add(ev.reveal(board, "basegame"))

        base_cents, _, tumble_scatters, capped, total_cents = \
            self.run_tumble_sequence(board, rng, weights_mode, "basegame",
                                     book, heat_index, total_cents)
        scatters += tumble_scatters

        # ----------------------------------------------- forge free spins
        fs_awarded = cfg.fs_spins_awarded(scatters)
        fs_triggered = fs_awarded > 0 and not capped
        if fs_triggered:
            book.add(ev.free_spin_trigger(scatters, fs_awarded))
            # Persistent heat: the cascade index carries across ALL free
            # spins and never resets inside the feature.
            fs_heat_index = cfg.fs_start_heat_index
            for spin_number in range(1, fs_awarded + 1):
                book.add(ev.update_free_spin(spin_number, fs_awarded))
                board = self.generate_board(rng, "freeSpins")
                self.assign_wild_multipliers(
                    self.all_cells(board), cfg.heat(fs_heat_index))
                book.add(ev.reveal(board, "freegame"))

                spin_win, fs_heat_index, _, capped, total_cents = \
                    self.run_tumble_sequence(board, rng, "freeSpins",
                                             "freegame", book,
                                             fs_heat_index, total_cents)
                fs_cents += spin_win
                if not cfg.fs_persistent_heat:
                    fs_heat_index = cfg.fs_start_heat_index
                if capped:
                    break
            book.add(ev.free_spin_end(fs_cents))

        book.add(ev.final_win(total_cents))

        if capped:
            criteria = "wincap"
        elif fs_triggered:
            criteria = "freegame"
        elif total_cents > 0:
            criteria = "basegame"
        else:
            criteria = "0"

        stats = {
            "payout": total_cents,
            "base": base_cents,
            "freeSpins": fs_cents,
            "triggered": fs_triggered,
            "capped": capped,
            "criteria": criteria,
        }
        return book.to_dict(total_cents), stats
