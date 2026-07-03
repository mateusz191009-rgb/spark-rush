"""Publish-file writers for Stake Engine upload.

Produces, per game mode, the three files the RGS requires
(https://stakeengine.github.io/math-sdk/rgs_docs/data_format/):

  books_<mode>.jsonl.zst   game-logic file: one JSON book per line,
                           zStandard-compressed; each book is
                           {"id": int, "payoutMultiplier": int, "events": [...]}
  lookUpTable_<mode>.csv   3 columns of uint64: simulation number,
                           round probability weight, payout multiplier.
                           Column 3 must exactly match the book's
                           payoutMultiplier (the RGS hash-verifies this).
  index.json               {"modes": [{"name", "cost", "events", "weights"}]}

Plus non-publish extras: lookUpTableIdToCriteria_<mode>.csv and a stats
report used for RTP/volatility tuning.
"""

from __future__ import annotations

import csv
import json
import os

try:
    import zstandard  # type: ignore
    HAS_ZSTD = True
except ImportError:  # pragma: no cover
    HAS_ZSTD = False


def ensure_dirs(out_dir: str) -> dict:
    paths = {
        "books": os.path.join(out_dir, "books"),
        "lookup": os.path.join(out_dir, "lookup_tables"),
        "publish": out_dir,
    }
    for path in paths.values():
        os.makedirs(path, exist_ok=True)
    return paths


class BookWriter:
    """Streams books to books_<mode>.jsonl as they are simulated (books are
    never held in memory), then optionally zstd-compresses at the end."""

    def __init__(self, out_dir: str, mode: str, compress: bool):
        paths = ensure_dirs(out_dir)
        self.jsonl_path = os.path.join(paths["books"], f"books_{mode}.jsonl")
        self.compress = compress
        self._fh = open(self.jsonl_path, "w", encoding="utf-8", newline="\n")

    def write(self, book: dict) -> None:
        self._fh.write(json.dumps(book, separators=(",", ":")))
        self._fh.write("\n")

    def close(self) -> str:
        self._fh.close()
        if self.compress and HAS_ZSTD:
            zst_path = self.jsonl_path + ".zst"
            cctx = zstandard.ZstdCompressor(level=10)
            with open(self.jsonl_path, "rb") as src, open(zst_path, "wb") as dst:
                cctx.copy_stream(src, dst)
            return zst_path
        return self.jsonl_path


def write_lookup_table(stats_per_sim, out_dir: str, mode: str,
                       weights=None) -> str:
    """3-column uint64 lookup table: sim id, selection weight, payout.
    `weights` (from optimizer.optimize_weights) shapes the published RTP;
    falls back to uniform weight 1 when not supplied."""
    paths = ensure_dirs(out_dir)
    path = os.path.join(paths["lookup"], f"lookUpTable_{mode}.csv")
    with open(path, "w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        for i, stat in enumerate(stats_per_sim):
            weight = weights[i] if weights is not None else 1
            writer.writerow([i + 1, weight, stat["payout"]])
    return path


def write_criteria_table(stats_per_sim, out_dir: str, mode: str) -> str:
    paths = ensure_dirs(out_dir)
    path = os.path.join(paths["lookup"], f"lookUpTableIdToCriteria_{mode}.csv")
    with open(path, "w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        for sim_id, stat in enumerate(stats_per_sim, start=1):
            writer.writerow([sim_id, stat["criteria"]])
    return path


def write_index(out_dir: str, mode: str, cost: float, compressed: bool) -> str:
    """Adds/updates this mode's entry in index.json, preserving entries of
    other modes so base/ante/bonus can be generated in separate runs."""
    ext = ".jsonl.zst" if compressed else ".jsonl"
    path = os.path.join(out_dir, "index.json")
    modes: list[dict] = []
    if os.path.isfile(path):
        with open(path, "r", encoding="utf-8") as fh:
            modes = json.load(fh).get("modes", [])
    modes = [m for m in modes if m["name"] != mode]
    modes.append({
        "name": mode,
        "cost": cost,
        "events": f"books_{mode}{ext}",
        "weights": f"lookUpTable_{mode}.csv",
    })
    modes.sort(key=lambda m: m["cost"])
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"modes": modes}, fh, indent=2)
    return path


def assemble_publish_files(out_dir: str, books_path: str, lookup_path: str,
                           index_path: str) -> str:
    """Copies this mode's books + lookup table + index.json into a flat
    library/publish_files/ folder — the exact directory the Stake Engine
    ACP math upload expects (index.json references bare filenames, so
    everything must sit side by side)."""
    import shutil
    publish_dir = os.path.join(out_dir, "publish_files")
    os.makedirs(publish_dir, exist_ok=True)
    for src in (books_path, lookup_path, index_path):
        shutil.copy2(src, os.path.join(publish_dir, os.path.basename(src)))
    return publish_dir


def compute_stats(stats_per_sim, buckets_x, cost: float, weights=None) -> dict:
    """Statistics as the RGS will see them: when `weights` are supplied,
    every frequency/RTP is weighted by selection probability (what actually
    gets published), so the printed RTP matches the ACP."""
    n = len(stats_per_sim)
    w = weights if weights is not None else [1] * n
    total_w = sum(w)
    cost_cents = cost * 100

    def wsum(key):
        return sum(wi * s[key] for wi, s in zip(w, stats_per_sim))

    total = wsum("payout")
    base = wsum("base")
    fs = wsum("freeSpins")
    hits = sum(wi for wi, s in zip(w, stats_per_sim) if s["payout"] > 0)
    triggers = sum(wi for wi, s in zip(w, stats_per_sim) if s["triggered"])
    caps = sum(wi for wi, s in zip(w, stats_per_sim) if s["capped"])
    trigger_count = sum(1 for s in stats_per_sim if s["triggered"])

    dist = []
    edges = list(buckets_x) + [float("inf")]
    for lo, hi in zip(edges, edges[1:]):
        count = sum(wi for wi, s in zip(w, stats_per_sim)
                    if lo * 100 <= s["payout"] < hi * 100)
        label = f"[{lo}x, {'inf' if hi == float('inf') else str(hi) + 'x'})"
        dist.append({"bucket": label, "count": count, "share": count / total_w})

    # weighted mean/variance/percentiles
    pairs = sorted((s["payout"], wi) for wi, s in zip(w, stats_per_sim))
    mean = total / total_w
    variance = sum(wi * (p - mean) ** 2 for p, wi in pairs) / total_w

    def wpercentile(q):
        threshold = total_w * q
        acc = 0
        for p, wi in pairs:
            acc += wi
            if acc >= threshold:
                return p
        return pairs[-1][0]

    return {
        "simulations": n,
        "weighted": weights is not None,
        "rtp": total / total_w / cost_cents,
        "rtpBase": base / total_w / cost_cents,
        "rtpFreeSpins": fs / total_w / cost_cents,
        "hitFrequency": hits / total_w,
        "bonusFrequency": (total_w / triggers) if triggers else None,
        "bonusTriggerRate": triggers / total_w,
        "bonusTriggerSamples": trigger_count,
        "avgBonusWinX": (fs / triggers / 100) if triggers else 0,
        "maxWinCount": caps,
        "maxWinFrequency": (total_w / caps) if caps else None,
        "stdDevX": (variance ** 0.5) / 100,
        "medianX": wpercentile(0.5) / 100,
        "p99X": wpercentile(0.99) / 100,
        "top5WinsX": [p / 100 for p, _ in pairs[-5:]],
        "distribution": dist,
    }


def print_report(stats: dict) -> None:
    def pct(x):
        return f"{x * 100:.2f}%"

    print()
    print("=" * 62)
    print("  SPARK RUSH — simulation report")
    print("=" * 62)
    print(f"  simulations        {stats['simulations']:,}")
    print(f"  RTP total          {pct(stats['rtp'])}")
    print(f"    base game        {pct(stats['rtpBase'])}")
    print(f"    free spins       {pct(stats['rtpFreeSpins'])}")
    print(f"  hit frequency      {pct(stats['hitFrequency'])}"
          f"  (1 in {1 / stats['hitFrequency']:.2f})" if stats["hitFrequency"] else "")
    if stats["bonusFrequency"]:
        print(f"  bonus frequency    1 in {stats['bonusFrequency']:.1f} spins")
        print(f"  avg bonus win      {stats['avgBonusWinX']:.1f}x")
    print(f"  max win (10000x)   {stats['maxWinCount']} hits"
          + (f"  (1 in {stats['maxWinFrequency']:,.0f})"
             if stats["maxWinFrequency"] else ""))
    print(f"  std dev            {stats['stdDevX']:.1f}x")
    print(f"  p99 win            {stats['p99X']:.2f}x")
    print(f"  top wins           {stats['top5WinsX']}")
    print("-" * 62)
    for row in stats["distribution"]:
        if row["count"]:
            print(f"  {row['bucket']:<18} {row['count']:>9,}  {pct(row['share'])}")
    print("=" * 62)
