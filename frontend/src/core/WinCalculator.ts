/** Cluster win scoring — mirror of _score_cluster in the Python model.
 *  wildAdditive mode: cluster multiplier = SUM of Wild multipliers in the
 *  cluster (x1 if none). Heat feeds Wilds, not wins, in this mode. */

import { WILD_ID, gameConfig } from "../config";
import { clusterPayCents } from "../math/Paytable";
import type { Board, ClusterWin } from "../types";

export function scoreCluster(
  board: Board,
  symbolId: string,
  positions: [number, number][],
  heatMultiplier: number,
): ClusterWin {
  const basePay = clusterPayCents(symbolId, positions.length);
  const wildMultipliers = positions
    .filter(([c, r]) => board[c][r].name === WILD_ID)
    .map(([c, r]) => board[c][r].multiplier ?? 1);
  let clusterMultiplier = wildMultipliers.length
    ? wildMultipliers.reduce((a, b) => a + b, 0)
    : 1;
  if (gameConfig.winMultiplierMode === "heatOnAllWins") {
    clusterMultiplier *= heatMultiplier;
  }
  return {
    symbol: symbolId,
    positions,
    size: positions.length,
    basePay,
    wildMultipliers,
    clusterMultiplier,
    win: basePay * clusterMultiplier,
  };
}
