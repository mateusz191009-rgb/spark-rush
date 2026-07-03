"""Spark Rush math simulation entry point.

Usage (from the repo root or the math/ folder):

    python math/run.py                     # defaults from config/mathSimulation.json
    python math/run.py --sims 1000000      # bigger run
    python math/run.py --sims 50000 --seed 7 --no-compress

Outputs (math/library/ by default):
    books/books_base.jsonl[.zst]        game-logic file (publish)
    lookup_tables/lookUpTable_base.csv  weights/payouts (publish)
    lookup_tables/lookUpTableIdToCriteria_base.csv
    index.json                          mode manifest (publish)
    stats_base.json                     tuning report
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from game_config import GameConfig
from gamestate import GameState
import write_data


def main() -> None:
    parser = argparse.ArgumentParser(description="Spark Rush math simulation")
    parser.add_argument("--sims", type=int, default=None,
                        help="number of simulations (default from config)")
    parser.add_argument("--mode", type=str, default=None,
                        choices=["base", "ante", "bonus"],
                        help="game mode: base, ante (Forge Boost), bonus (Buy)")
    parser.add_argument("--seed", type=int, default=None)
    parser.add_argument("--out", type=str, default=None,
                        help="output directory (default from config)")
    parser.add_argument("--config-dir", type=str, default=None)
    parser.add_argument("--no-compress", action="store_true")
    parser.add_argument("--stats-only", action="store_true",
                        help="skip writing books (fast tuning loop)")
    parser.add_argument("--no-optimize", action="store_true",
                        help="write uniform lookup weights (skip RTP optimizer)")
    parser.add_argument("--rtp", type=float, default=None,
                        help="override published RTP target (default config)")
    args = parser.parse_args()

    cfg = GameConfig(args.config_dir)
    sim_cfg = cfg.sim_defaults
    num_sims = args.sims or sim_cfg["numSimulations"]
    seed = args.seed if args.seed is not None else sim_cfg["seed"]
    mode = args.mode or sim_cfg.get("mode", "base")
    cost = cfg.mode_cost(mode)
    compress = sim_cfg.get("compression", True) and not args.no_compress
    print_every = sim_cfg["reporting"].get("printEvery", 20000)

    repo_root = os.path.normpath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    out_dir = os.path.join(repo_root, args.out or sim_cfg["outputDir"]) \
        if not os.path.isabs(args.out or sim_cfg["outputDir"]) \
        else (args.out or sim_cfg["outputDir"])

    state = GameState(cfg)
    stats_per_sim: list[dict] = []
    book_writer = None if args.stats_only else \
        write_data.BookWriter(out_dir, mode, compress)

    print(f"Spark Rush math — {num_sims:,} sims, seed {seed}, "
          f"mode '{mode}', win mode '{cfg.win_multiplier_mode}'")
    started = time.time()
    for sim_id in range(1, num_sims + 1):
        book, stat = state.run_spin(sim_id, seed, mode)
        stats_per_sim.append(stat)
        if book_writer:
            book_writer.write(book)
        if print_every and sim_id % print_every == 0:
            rtp = sum(s["payout"] for s in stats_per_sim) / sim_id / (cost * 100)
            print(f"  {sim_id:>9,} sims  running RTP {rtp * 100:6.2f}%  "
                  f"({time.time() - started:5.1f}s)")

    # --- optimize lookup weights so published RTP is exact + consistent ---
    payouts = [s["payout"] for s in stats_per_sim]
    rtp_target = args.rtp if args.rtp is not None else cfg.rtp_target
    weights = None
    if not args.no_optimize:
        import optimizer
        target_cents = rtp_target * cost * 100
        try:
            weights, lam = optimizer.optimize_weights(payouts, target_cents)
            achieved = optimizer.weighted_rtp(payouts, weights, cost)
            print(f"\n  optimizer: raw RTP {sum(payouts)/len(payouts)/(cost*100)*100:.2f}%"
                  f" -> published {achieved * 100:.3f}%  (target "
                  f"{rtp_target * 100:.2f}%, lambda {lam:+.3f})")
        except ValueError as exc:
            print(f"\n  OPTIMIZER SKIPPED: {exc}")
            weights = None

    stats = write_data.compute_stats(
        stats_per_sim, sim_cfg["reporting"]["winBucketsX"], cost, weights)
    write_data.print_report(stats)

    # --- mode price calibration hints -------------------------------------
    triggered_payouts = [s["payout"] for s in stats_per_sim if s["triggered"]]
    if mode == "base" and triggered_payouts:
        avg_triggered = sum(triggered_payouts) / len(triggered_payouts) / 100
        print(f"\n  calibration: avg triggered-round payout {avg_triggered:.1f}x"
              f" -> suggested buyFeature.costX ~= "
              f"{avg_triggered / cfg.rtp_target:.1f}"
              f" (current {cfg.buy_cost_x})")
    if mode == "ante":
        raw_rtp = sum(s['payout'] for s in stats_per_sim) / len(stats_per_sim) / 100
        print(f"\n  calibration: raw payout per base bet {raw_rtp * 100:.2f}%"
              f" -> suggested anteBet.costMultiplier ~= "
              f"{raw_rtp / cfg.rtp_target:.3f} (current {cfg.ante_cost})")
    if mode == "bonus":
        print(f"\n  bonus mode RTP at costX {cfg.buy_cost_x}: "
              f"{stats['rtp'] * 100:.2f}%")

    if book_writer:
        books_path = book_writer.close()
        lookup_path = write_data.write_lookup_table(
            stats_per_sim, out_dir, mode, weights)
        if sim_cfg["reporting"].get("writeCriteriaTable", True):
            write_data.write_criteria_table(stats_per_sim, out_dir, mode)
        index_path = write_data.write_index(
            out_dir, mode, cost, books_path.endswith(".zst"))
        publish_dir = write_data.assemble_publish_files(
            out_dir, books_path, lookup_path, index_path)
        print(f"\n  books   -> {books_path}")
        print(f"  lookup  -> {lookup_path}")
        print(f"  index   -> {index_path}")
        print(f"  publish -> {publish_dir}  (upload THIS folder to the ACP)")
        if compress and not books_path.endswith(".zst"):
            print("  NOTE: 'zstandard' not installed — wrote plain .jsonl. "
                  "Stake Engine upload requires .jsonl.zst "
                  "(pip install zstandard).")

    if sim_cfg["reporting"].get("writeStatsJson", True):
        os.makedirs(out_dir, exist_ok=True)
        stats_path = os.path.join(out_dir, f"stats_{mode}.json")
        with open(stats_path, "w", encoding="utf-8") as fh:
            json.dump(stats, fh, indent=2)
        print(f"  stats   -> {stats_path}")

    print(f"\nDone in {time.time() - started:.1f}s")


if __name__ == "__main__":
    main()
