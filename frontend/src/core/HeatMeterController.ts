/** Binds heatLevel book events + spin lifecycle to the HeatMeterView.
 *  Base game: heat resets to x1 at the start of every paid spin.
 *  Free Spins: heat persists — the view is only updated, never reset. */

import { sfx } from "../audio/SoundEngine";
import { heatMultiplier } from "../config";
import type { GameState } from "./GameState";
import type { HeatMeterView } from "../ui/HeatMeterView";
import type { BookEvent } from "../types";

export class HeatMeterController {
  constructor(private view: HeatMeterView, private state: GameState) {}

  resetForBaseSpin(): void {
    this.state.set({ heatCascadeIndex: 0, heatMultiplier: heatMultiplier(0) });
    this.view.reset();
  }

  onHeatLevel(event: Extract<BookEvent, { type: "heatLevel" }>): void {
    const rising = event.multiplier > this.state.get().heatMultiplier;
    this.state.set({
      heatCascadeIndex: event.cascadeIndex,
      heatMultiplier: event.multiplier,
    });
    this.view.setLevel(event.cascadeIndex);
    if (rising) sfx.heatUp(event.multiplier);
  }
}
