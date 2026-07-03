/** Shared game types — the book/event model mirrors the Stake Engine
 *  Math SDK output and Web SDK bookEvent pattern. All monetary "amount"
 *  fields inside books are integers in cents-of-total-bet (11.5x -> 1150),
 *  identical to the RGS payoutMultiplier format. */

export interface SymbolCell {
  name: string;
  /** Present on Wilds: heat value received when the Wild landed. */
  multiplier?: number;
}

/** board[col][row], row 0 = top. */
export type Board = SymbolCell[][];

export interface ClusterWin {
  symbol: string;
  positions: [number, number][];
  size: number;
  basePay: number;
  wildMultipliers: number[];
  clusterMultiplier: number;
  win: number;
}

export type GameType = "basegame" | "freegame";

export type BookEvent =
  | { index?: number; type: "reveal"; board: Board; gameType: GameType }
  | { index?: number; type: "winInfo"; wins: ClusterWin[]; totalWin: number;
      heatMultiplier: number; gameType: GameType }
  | { index?: number; type: "setTotalWin"; amount: number }
  | { index?: number; type: "tumbleBoard"; explodingPositions: [number, number][];
      newSymbols: SymbolCell[][]; board: Board }
  | { index?: number; type: "heatLevel"; cascadeIndex: number; multiplier: number;
      gameType: GameType }
  | { index?: number; type: "freeSpinTrigger"; scatterCount: number; totalFs: number }
  | { index?: number; type: "updateFreeSpin"; amount: number; total: number }
  | { index?: number; type: "freeSpinEnd"; amount: number }
  | { index?: number; type: "maxWinReached"; amount: number }
  | { index?: number; type: "finalWin"; amount: number };

export interface Book {
  id: number;
  payoutMultiplier: number;
  events: BookEvent[];
}
