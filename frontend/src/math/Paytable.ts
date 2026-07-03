/** Cluster pay lookup from config/paytable.json (integer cents of bet). */

import { paytableConfig } from "../config";

interface Tier {
  minSize: number;
  maxSize: number;
  payCents: number;
}

const tiersBySymbol = new Map<string, Tier[]>();
for (const entry of paytableConfig.pays) {
  tiersBySymbol.set(
    entry.symbolId,
    entry.tiers.map((t) => ({
      minSize: t.minSize,
      maxSize: t.maxSize,
      payCents: Math.round(t.payX * 100),
    })),
  );
}

export function clusterPayCents(symbolId: string, size: number): number {
  const tiers = tiersBySymbol.get(symbolId);
  if (!tiers) return 0;
  for (const tier of tiers) {
    if (size >= tier.minSize && size <= tier.maxSize) return tier.payCents;
  }
  return 0;
}
