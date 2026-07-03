/** Replays board-related book events (reveal / winInfo / tumbleBoard) on
 *  the SlotGrid — plus the presentation extras: cluster glow, floating win
 *  amounts, wild-multiplier merge flights, CHAIN combo slams, camera
 *  punches on big hits, and the near-miss shimmer at round end. */

import { sfx } from "../audio/SoundEngine";
import type { SlotGrid } from "../ui/SlotGrid";
import type { EffectsLayer } from "../ui/EffectsLayer";
import type { BookEvent } from "../types";
import { delay } from "../tween";

export interface CascadeExtras {
  formatCents?: (cents: number) => string;
  /** camera punch, amount ≈ 0.02..0.05 */
  onBigHit?: (amount: number) => void;
}

export class CascadeController {
  private chain = 0;

  constructor(
    private grid: SlotGrid,
    private effects?: EffectsLayer,
    private extras: CascadeExtras = {},
  ) {}

  async onReveal(event: Extract<BookEvent, { type: "reveal" }>): Promise<void> {
    this.chain = 0;
    // free spins breathe a little slower — the feature should never rush
    await this.grid.reveal(event.board, event.gameType === "freegame" ? 1.22 : 1);
  }

  async onWinInfo(event: Extract<BookEvent, { type: "winInfo" }>): Promise<void> {
    sfx.winChime(event.heatMultiplier);
    this.chain += 1;

    // CHAIN slam from the 2nd consecutive cascade hit
    if (this.chain >= 2 && this.effects) {
      sfx.comboSlam(this.chain);
      void this.effects.comboSlam(
        this.grid.pixelWidth / 2, -this.grid.cellH * 0.05, this.chain);
    }

    const biggest = Math.max(...event.wins.map((w) => w.win));
    if (biggest >= 500 || event.wins.some((w) => w.size >= 8)) {
      this.extras.onBigHit?.(Math.min(0.05, 0.02 + biggest / 40000));
    }

    const positions = event.wins.flatMap((w) => w.positions);
    const jobs: Promise<void>[] = [this.grid.highlight(positions)];
    if (this.effects) {
      for (const win of event.wins) {
        const cx = win.positions.reduce((s, p) => s + this.grid.cellX(p[0]), 0)
          / win.positions.length;
        const cy = win.positions.reduce((s, p) => s + this.grid.cellY(p[1]), 0)
          / win.positions.length;
        jobs.push(this.effects.glowPulse(
          cx, cy, this.grid.symbolSize * (2 + win.size * 0.18), 0xff8a2a, 480));
        if (win.clusterMultiplier > 1) {
          jobs.push(this.effects.slash(
            cx, cy, this.grid.symbolSize * (3 + win.size * 0.25)));
          // wild badges fly to the cluster center and add up visibly
          const wildSources = win.positions
            .filter(([c, r]) => this.grid.symbolNameAt(c, r) === "W")
            .map(([c, r], i) => ({
              x: this.grid.cellX(c),
              y: this.grid.cellY(r),
              label: `x${win.wildMultipliers[i] ?? win.wildMultipliers[0]}`,
            }));
          if (wildSources.length) {
            jobs.push(this.effects.mergeMultipliers(
              wildSources, { x: cx, y: cy - this.grid.cellH * 0.2 },
              `x${win.clusterMultiplier}`));
          }
        }
        if (this.extras.formatCents) {
          const big = win.clusterMultiplier > 1 || win.win >= 500;
          jobs.push(this.effects.winPopup(
            cx, cy - this.grid.symbolSize * 0.3,
            `+${this.extras.formatCents(win.win)}`
            + (win.clusterMultiplier > 1 ? `  x${win.clusterMultiplier}` : ""),
            big ? 38 : 28));
        }
      }
    }
    await Promise.all(jobs);
    await delay(40);
  }

  async onTumble(event: Extract<BookEvent, { type: "tumbleBoard" }>): Promise<void> {
    await this.grid.explodeAndTumble(event.explodingPositions, event.newSymbols);
  }

  /** Scatters fly home before the Free Spins intro. */
  async collectScatters(target: { x: number; y: number }): Promise<void> {
    await this.grid.collectScatters(target);
  }

  /** Round settled — shimmer any 4-symbol groups (one short of a cluster). */
  onRoundEnd(): void {
    this.grid.shimmerNearMisses();
  }
}
