/** Local demo simulator — TS mirror of math/gamestate.py.
 *
 *  Produces books identical in shape to the published math (reveal /
 *  winInfo / tumbleBoard / heatLevel / freeSpin* / finalWin events) so the
 *  frontend replay pipeline is EXACTLY the same in demo mode and on the
 *  real RGS. Never used when a Stake Engine session is present. */

import {
  GRID_COLS, GRID_ROWS, MAX_WIN_CENTS, SCATTER_ID, WILD_ID,
  freeSpinsAwarded, freeSpinsConfig, heatMultiplier,
} from "../config";
import { findClusters } from "../core/ClusterDetector";
import type { Board, Book, BookEvent, GameType, SymbolCell } from "../types";
import { Rng } from "./Rng";
import { drawSymbol, type WeightMode } from "./SymbolWeights";

export type PlayMode = "base" | "ante" | "bonus";

export class LocalSimulator {
  private rng: Rng;
  private nextId = 1;

  /** One round in the given mode. "ante" boosts scatter weights (Forge
   *  Boost); "bonus" acceptance-resamples fair rounds until Free Spins
   *  trigger (Bonus Buy) — identical to the Python math. */
  play(mode: PlayMode = "base"): Book {
    if (mode === "bonus") {
      for (let i = 0; i < 100000; i++) {
        const book = this.playRound("base");
        if (book.events.some((e) => e.type === "freeSpinTrigger")) return book;
      }
      throw new Error("bonus mode: no trigger found");
    }
    return this.playRound(mode === "ante" ? "ante" : "base");
  }

  constructor(seed?: number) {
    this.rng = new Rng(seed);
  }

  private playRound(baseMode: Exclude<WeightMode, "freeSpins">): Book {
    const events: BookEvent[] = [];
    let totalCents = 0;
    let capped = false;

    // ------------------------------------------------------- base game
    const board = this.generateBoard(baseMode);
    this.assignWildMultipliers(allCells(board), heatMultiplier(0));
    let scatters = countScatters(allCells(board));
    events.push({ type: "reveal", board: cloneBoard(board), gameType: "basegame" });

    const base = this.runTumbleSequence(board, baseMode, "basegame", events, 0, totalCents);
    totalCents = base.roundTotal;
    capped = base.capped;
    scatters += base.newScatters;

    // ------------------------------------------------ forge free spins
    const awarded = freeSpinsAwarded(scatters);
    if (awarded > 0 && !capped) {
      events.push({ type: "freeSpinTrigger", scatterCount: scatters, totalFs: awarded });
      let fsHeatIndex = freeSpinsConfig.startHeatCascadeIndex;
      let fsTotal = 0;
      for (let spin = 1; spin <= awarded; spin++) {
        events.push({ type: "updateFreeSpin", amount: spin, total: awarded });
        const fsBoard = this.generateBoard("freeSpins");
        this.assignWildMultipliers(allCells(fsBoard), heatMultiplier(fsHeatIndex));
        events.push({ type: "reveal", board: cloneBoard(fsBoard), gameType: "freegame" });
        const fs = this.runTumbleSequence(
          fsBoard, "freeSpins", "freegame", events, fsHeatIndex, totalCents);
        totalCents = fs.roundTotal;
        fsTotal += fs.sequenceWin;
        fsHeatIndex = freeSpinsConfig.persistentHeatEnabled
          ? fs.heatIndex
          : freeSpinsConfig.startHeatCascadeIndex;
        if (fs.capped) { capped = true; break; }
      }
      events.push({ type: "freeSpinEnd", amount: fsTotal });
    }

    events.push({ type: "finalWin", amount: totalCents });
    events.forEach((e, i) => (e.index = i));
    return { id: this.nextId++, payoutMultiplier: totalCents, events };
  }

  // ---------------------------------------------------------- internals
  private runTumbleSequence(
    board: Board, mode: WeightMode, gameType: GameType, events: BookEvent[],
    heatIndex: number, roundTotal: number,
  ) {
    let sequenceWin = 0;
    let newScatters = 0;
    let capped = false;

    for (;;) {
      const heat = heatMultiplier(heatIndex);
      const clusters = findClusters(board, heat);
      if (clusters.length === 0) break;

      let cascadeWin = clusters.reduce((sum, c) => sum + c.win, 0);
      if (roundTotal + cascadeWin >= MAX_WIN_CENTS) {
        cascadeWin = MAX_WIN_CENTS - roundTotal;
        capped = true;
      }
      sequenceWin += cascadeWin;
      roundTotal += cascadeWin;

      events.push({ type: "winInfo", wins: clusters, totalWin: cascadeWin,
                    heatMultiplier: heat, gameType });
      events.push({ type: "setTotalWin", amount: roundTotal });
      if (capped) {
        events.push({ type: "maxWinReached", amount: roundTotal });
        break;
      }

      const removed = new Set<number>();
      for (const cluster of clusters) {
        for (const [c, r] of cluster.positions) removed.add(c * 100 + r);
      }

      heatIndex += 1;
      const nextHeat = heatMultiplier(heatIndex);
      const { newSymbols, newCells } = this.tumble(board, removed, mode);
      this.assignWildMultipliers(newCells, nextHeat);
      newScatters += countScatters(newCells);

      events.push({
        type: "tumbleBoard",
        explodingPositions: [...removed]
          .map((k) => [Math.floor(k / 100), k % 100] as [number, number])
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]),
        newSymbols: newSymbols.map((col) => col.map((cell) => ({ ...cell }))),
        board: cloneBoard(board),
      });
      events.push({ type: "heatLevel", cascadeIndex: heatIndex,
                    multiplier: nextHeat, gameType });
    }
    return { sequenceWin, heatIndex, newScatters, capped, roundTotal };
  }

  private generateBoard(mode: WeightMode): Board {
    const board: Board = [];
    for (let col = 0; col < GRID_COLS; col++) {
      const column: SymbolCell[] = [];
      for (let row = 0; row < GRID_ROWS; row++) {
        column.push({ name: drawSymbol(this.rng, mode, "initial") });
      }
      board.push(column);
    }
    return board;
  }

  private tumble(board: Board, removed: Set<number>, mode: WeightMode) {
    const newSymbols: SymbolCell[][] = [];
    const newCells: SymbolCell[] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      const kept = board[col].filter((_, row) => !removed.has(col * 100 + row));
      const fresh: SymbolCell[] = [];
      for (let i = 0; i < GRID_ROWS - kept.length; i++) {
        fresh.push({ name: drawSymbol(this.rng, mode, "refill") });
      }
      board[col] = [...fresh, ...kept];
      newSymbols.push(fresh);
      newCells.push(...fresh);
    }
    return { newSymbols, newCells };
  }

  private assignWildMultipliers(cells: SymbolCell[], heat: number): void {
    for (const cell of cells) {
      if (cell.name === WILD_ID && cell.multiplier === undefined) {
        cell.multiplier = heat;
      }
    }
  }
}

function allCells(board: Board): SymbolCell[] {
  return board.flat();
}

function countScatters(cells: SymbolCell[]): number {
  return cells.filter((c) => c.name === SCATTER_ID).length;
}

function cloneBoard(board: Board): Board {
  return board.map((col) => col.map((cell) => ({ ...cell })));
}
