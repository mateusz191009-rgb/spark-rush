/** Single access point for the shared /config JSONs (same files the Python
 *  math model reads — never duplicate values in code). */

import gameConfig from "../../../config/gameConfig.json";
import symbolsConfig from "../../../config/symbols.json";
import paytableConfig from "../../../config/paytable.json";
import heatMeterConfig from "../../../config/heatMeter.json";
import freeSpinsConfig from "../../../config/freeSpins.json";

export { gameConfig, symbolsConfig, paytableConfig, heatMeterConfig, freeSpinsConfig };

export interface SymbolDef {
  id: string;
  name: string;
  type: "high" | "low" | "wild" | "scatter";
  assetPath: string;
  canPay: boolean;
  canSubstitute: boolean;
  canTriggerBonus: boolean;
  weights: Record<"base" | "freeSpins", Record<"initial" | "refill", number>>;
}

export const symbolDefs: SymbolDef[] = symbolsConfig.symbols as SymbolDef[];
export const symbolById = new Map(symbolDefs.map((s) => [s.id, s]));
export const WILD_ID = symbolDefs.find((s) => s.type === "wild")!.id;
export const SCATTER_ID = symbolDefs.find((s) => s.type === "scatter")!.id;
export const PAYING_IDS = symbolDefs.filter((s) => s.canPay).map((s) => s.id);

export const GRID_COLS: number = gameConfig.gridColumns;
export const GRID_ROWS: number = gameConfig.gridRows;
export const MIN_CLUSTER: number = gameConfig.minClusterSize;
export const MAX_WIN_CENTS: number = gameConfig.maxWinCapX * 100;

const heatLevels = [...heatMeterConfig.levels].sort(
  (a, b) => a.cascadeIndex - b.cascadeIndex,
);

export function heatMultiplier(cascadeIndex: number): number {
  const idx = Math.max(0, Math.min(cascadeIndex, heatLevels.length - 1));
  return heatLevels[idx].multiplier;
}

export function heatLevelInfo(cascadeIndex: number) {
  const idx = Math.max(0, Math.min(cascadeIndex, heatLevels.length - 1));
  return heatLevels[idx];
}

export const HEAT_LEVELS = heatLevels;

export function freeSpinsAwarded(scatterCount: number): number {
  const awards = [...freeSpinsConfig.awards].sort(
    (a, b) => a.scatterCount - b.scatterCount,
  );
  if (scatterCount < awards[0].scatterCount) return 0;
  let spins = 0;
  for (const award of awards) {
    if (scatterCount >= award.scatterCount) spins = award.spinsAwarded;
  }
  return spins;
}
