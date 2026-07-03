/** Cluster detection — exact TS mirror of math/game_calculations.py.
 *  5+ identical paying symbols connected horizontally/vertically; Wilds
 *  substitute; wild conflicts resolve greedily to the highest-paying
 *  interpretation (lock best cluster, consume cells, re-evaluate). */

import { GRID_COLS, GRID_ROWS, MIN_CLUSTER, PAYING_IDS, WILD_ID } from "../config";
import type { Board, ClusterWin } from "../types";
import { scoreCluster } from "./WinCalculator";

const key = (col: number, row: number) => col * 100 + row;

export function findClusters(board: Board, heatMultiplier: number): ClusterWin[] {
  const consumed = new Set<number>();
  const results: ClusterWin[] = [];
  for (;;) {
    const candidates = candidateClusters(board, consumed, heatMultiplier);
    if (candidates.length === 0) break;
    candidates.sort(
      (a, b) => b.win - a.win || b.size - a.size || a.symbol.localeCompare(b.symbol),
    );
    const best = candidates[0];
    results.push(best);
    for (const [col, row] of best.positions) consumed.add(key(col, row));
  }
  return results;
}

function candidateClusters(
  board: Board,
  consumed: Set<number>,
  heatMultiplier: number,
): ClusterWin[] {
  const candidates: ClusterWin[] = [];
  for (const symbolId of PAYING_IDS) {
    const visited = new Set<number>();
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const k = key(col, row);
        if (visited.has(k) || consumed.has(k)) continue;
        if (board[col][row].name !== symbolId) continue; // seed on real symbols
        const cluster = floodFill(board, symbolId, col, row, consumed);
        for (const c of cluster) visited.add(c);
        if (cluster.size < MIN_CLUSTER) continue;
        const positions: [number, number][] = [...cluster]
          .map((c) => [Math.floor(c / 100), c % 100] as [number, number])
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const hasReal = positions.some(([c, r]) => board[c][r].name === symbolId);
        if (!hasReal) continue;
        candidates.push(scoreCluster(board, symbolId, positions, heatMultiplier));
      }
    }
  }
  return candidates;
}

function floodFill(
  board: Board,
  symbolId: string,
  startCol: number,
  startRow: number,
  consumed: Set<number>,
): Set<number> {
  const cluster = new Set<number>([key(startCol, startRow)]);
  const stack: [number, number][] = [[startCol, startRow]];
  while (stack.length) {
    const [col, row] = stack.pop()!;
    for (const [nc, nr] of [
      [col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1],
    ] as [number, number][]) {
      if (nc < 0 || nc >= GRID_COLS || nr < 0 || nr >= GRID_ROWS) continue;
      const nk = key(nc, nr);
      if (cluster.has(nk) || consumed.has(nk)) continue;
      const name = board[nc][nr].name;
      if (name === symbolId || name === WILD_ID) {
        cluster.add(nk);
        stack.push([nc, nr]);
      }
    }
  }
  return cluster;
}
