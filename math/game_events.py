"""Book event builders.

Events follow the Stake Engine Math SDK / Web SDK event model: each
simulated round is a "book" `{id, payoutMultiplier, events: [...]}` and the
frontend replays the events. Standard event names used by the official SDKs
(reveal, winInfo, setTotalWin, tumbleBoard, updateFreeSpin, finalWin) are
kept; Spark-Rush-specific state travels in the custom `heatLevel` and
`maxWinReached` events, which is the supported pattern for custom mechanics
(games register their own bookEventHandlers on the frontend).

All monetary amounts are integers in "cents of total bet" (11.5x -> 1150),
matching the payoutMultiplier format required by the RGS lookup tables.
"""

from __future__ import annotations


class Book:
    def __init__(self, sim_id: int):
        self.id = sim_id
        self.events: list[dict] = []

    def add(self, event: dict) -> None:
        event["index"] = len(self.events)
        self.events.append(event)

    def to_dict(self, payout_cents: int) -> dict:
        return {
            "id": self.id,
            "payoutMultiplier": payout_cents,
            "events": self.events,
        }


def serialize_board(board: list[list[dict]]) -> list[list[dict]]:
    """Deep-copy the board into plain JSON (columns of cells, row 0 = top)."""
    out = []
    for col in board:
        out.append([dict(cell) for cell in col])
    return out


def reveal(board, game_type: str) -> dict:
    return {"type": "reveal", "board": serialize_board(board), "gameType": game_type}


def win_info(clusters: list[dict], cascade_win_cents: int, heat_multiplier: int,
             game_type: str) -> dict:
    return {
        "type": "winInfo",
        "wins": clusters,
        "totalWin": cascade_win_cents,
        "heatMultiplier": heat_multiplier,
        "gameType": game_type,
    }


def set_total_win(total_cents: int) -> dict:
    return {"type": "setTotalWin", "amount": total_cents}


def tumble_board(exploding_positions: list[list[int]],
                 new_symbols: list[list[dict]], board) -> dict:
    return {
        "type": "tumbleBoard",
        "explodingPositions": exploding_positions,
        "newSymbols": [[dict(cell) for cell in col] for col in new_symbols],
        "board": serialize_board(board),
    }


def heat_level(cascade_index: int, multiplier: int, game_type: str) -> dict:
    return {
        "type": "heatLevel",
        "cascadeIndex": cascade_index,
        "multiplier": multiplier,
        "gameType": game_type,
    }


def free_spin_trigger(scatter_count: int, total_free_spins: int) -> dict:
    return {
        "type": "freeSpinTrigger",
        "scatterCount": scatter_count,
        "totalFs": total_free_spins,
    }


def update_free_spin(current: int, total: int) -> dict:
    return {"type": "updateFreeSpin", "amount": current, "total": total}


def free_spin_end(fs_total_cents: int) -> dict:
    return {"type": "freeSpinEnd", "amount": fs_total_cents}


def max_win_reached(total_cents: int) -> dict:
    return {"type": "maxWinReached", "amount": total_cents}


def final_win(total_cents: int) -> dict:
    return {"type": "finalWin", "amount": total_cents}
