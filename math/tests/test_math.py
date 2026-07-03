"""Sanity tests for Spark Rush math. Run:  python -m pytest math/tests -q
(or: python math/tests/test_math.py)"""

import os
import sys

sys.path.insert(0, os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")))

from game_config import GameConfig
from gamestate import GameState


def make_state() -> GameState:
    return GameState(GameConfig())


def board_from_rows(rows: list[list[str]]) -> list[list[dict]]:
    """Build board[col][row] from a row-major list of symbol names (row 0 top)."""
    cols = len(rows[0])
    return [[{"name": rows[r][c]} for r in range(len(rows))] for c in range(cols)]


F = "H1"  # Flame Gem
X = "L1"
Y = "L2"
Z = "L3"
Q4 = "L4"
Q5 = "L5"


def test_horizontal_cluster_of_five_pays():
    state = make_state()
    board = board_from_rows([
        [F, F, F, F, F, X],
        [Y, X, Y, X, Y, X],
        [X, Y, Z, Y, X, Y],
        [Y, X, Y, X, Y, X],
        [X, Y, X, Q4, Q5, Y],
    ])
    clusters = state.find_clusters(board, 1)
    assert len(clusters) == 1
    cluster = clusters[0]
    assert cluster["symbol"] == F and cluster["size"] == 5
    assert cluster["clusterMultiplier"] == 1
    expected = state.cfg.cluster_pay_cents(F, 5)
    assert expected > 0 and cluster["win"] == expected


def test_diagonals_do_not_connect():
    state = make_state()
    board = board_from_rows([
        [F, X, Y, X, Y, X],
        [Y, F, Z, Q4, Z, Y],
        [Z, Q4, F, Q5, X, Z],
        [Y, Q5, Z, F, Z, Y],
        [X, Y, Q4, Q5, F, X],
    ])
    assert state.find_clusters(board, 1) == []


def test_wild_multipliers_are_additive():
    state = make_state()
    board = board_from_rows([
        [F, F, F, "W", "W", X],
        [Y, X, Y, X, Y, Z],
        [X, Y, Z, Y, X, Y],
        [Y, X, Y, X, Y, X],
        [X, Y, X, Q4, Q5, Y],
    ])
    board[3][0]["multiplier"] = 5
    board[4][0]["multiplier"] = 8
    clusters = state.find_clusters(board, 1)
    assert len(clusters) == 1
    cluster = clusters[0]
    assert cluster["size"] == 5
    assert cluster["clusterMultiplier"] == 13  # x5 + x8
    assert cluster["win"] == state.cfg.cluster_pay_cents(F, 5) * 13


def test_wild_conflict_resolves_to_highest_paying_cluster():
    state = make_state()
    # A wild bridges an H1 (higher pay) and an L1 cluster; H1 must win it.
    board = board_from_rows([
        [F, F, F, F, "W", X, ],
        [Y, X, Z, Q4, X, X, ],
        [Q5, Y, Q4, Z, X, Z, ],
        [Y, X, Y, X, Y, X, ],
        [X, Y, X, Q4, Q5, Y, ],
    ])
    board[4][0]["multiplier"] = 2
    clusters = state.find_clusters(board, 1)
    h1 = [c for c in clusters if c["symbol"] == F]
    assert len(h1) == 1 and h1[0]["size"] == 5
    assert [4, 0] in h1[0]["positions"]
    # L1 loses the wild: its remaining connected run (x@1,4 x@1,5 x@2,4) plus
    # (x@0,5)... must NOT include the consumed wild cell.
    for c in clusters:
        if c["symbol"] != F:
            assert [4, 0] not in c["positions"]


def test_wild_only_group_never_pays():
    state = make_state()
    board = board_from_rows([
        ["W", "W", "W", "W", "W", X],
        [Y, X, Y, X, Y, Z],
        [X, Y, Z, Y, X, Y],
        [Y, X, Y, X, Y, X],
        [X, Y, X, Q4, Q5, Y],
    ])
    for col in range(5):
        board[col][0]["multiplier"] = 1
    # Wilds alone must not form a cluster; they may still join the L-symbol
    # clusters around them only via a real seed symbol.
    for cluster in state.find_clusters(board, 1):
        assert cluster["symbol"] != "W"


def test_heat_table_clamps():
    cfg = GameConfig()
    assert cfg.heat(0) == 1
    assert cfg.heat(4) == 8
    assert cfg.heat(8) == 50
    assert cfg.heat(25) == 50


def test_free_spin_awards_clamp():
    cfg = GameConfig()
    assert cfg.fs_spins_awarded(3) == 0
    assert cfg.fs_spins_awarded(4) == 10
    assert cfg.fs_spins_awarded(5) == 12
    assert cfg.fs_spins_awarded(6) == 15
    assert cfg.fs_spins_awarded(9) == 15


def test_books_are_reproducible_and_capped():
    state = make_state()
    book_a, stat_a = state.run_spin(123, 4242)
    book_b, stat_b = state.run_spin(123, 4242)
    assert book_a == book_b and stat_a == stat_b
    for sim_id in range(1, 300):
        book, stat = state.run_spin(sim_id, 99)
        assert stat["payout"] <= state.cfg.max_win_cents
        assert book["payoutMultiplier"] == stat["payout"]
        assert book["events"][-1]["type"] == "finalWin"
        assert book["events"][-1]["amount"] == stat["payout"]


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"  ok  {name}")
    print("All tests passed.")
