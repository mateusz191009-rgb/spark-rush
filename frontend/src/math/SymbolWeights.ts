/** Weighted symbol draws built from config/symbols.json.
 *  Modes mirror the Python model: "ante" (Forge Boost) uses the base-game
 *  tables with the Scatter weight multiplied per config/gameConfig.json. */

import { gameConfig, symbolDefs } from "../config";
import type { Rng } from "./Rng";

export type WeightMode = "base" | "ante" | "freeSpins";
export type Phase = "initial" | "refill";

class WeightTable {
  private ids: string[] = [];
  private cumulative: number[] = [];
  private total = 0;

  constructor(source: "base" | "freeSpins", phase: Phase, scatterMult: number) {
    for (const def of symbolDefs) {
      let weight = def.weights[source][phase];
      if (def.type === "scatter") weight = Math.round(weight * scatterMult);
      if (weight > 0) {
        this.total += weight;
        this.ids.push(def.id);
        this.cumulative.push(this.total);
      }
    }
  }

  draw(rng: Rng): string {
    const roll = rng.int(this.total);
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid] <= roll) lo = mid + 1;
      else hi = mid;
    }
    return this.ids[lo];
  }
}

const anteScatterMult: number =
  (gameConfig as { anteBet?: { scatterWeightMultiplier?: number } })
    .anteBet?.scatterWeightMultiplier ?? 1;

const tables = new Map<string, WeightTable>();

export function drawSymbol(rng: Rng, mode: WeightMode, phase: Phase): string {
  const key = `${mode}:${phase}`;
  let table = tables.get(key);
  if (!table) {
    const source = mode === "freeSpins" ? "freeSpins" : "base";
    const scatterMult = mode === "ante" ? anteScatterMult : 1;
    table = new WeightTable(source, phase, scatterMult);
    tables.set(key, table);
  }
  return table.draw(rng);
}
