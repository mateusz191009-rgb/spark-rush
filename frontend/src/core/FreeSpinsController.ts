/** Forge Free Spins presentation: intro panel, spins-remaining counter,
 *  outro with feature total. Paced deliberately — a beat between spins so
 *  the feature never feels rushed. */

import { Text } from "pixi.js";
import { sfx } from "../audio/SoundEngine";
import { delay, tween } from "../tween";
import type { FreeSpinsIntro } from "../ui/FreeSpinsIntro";
import type { GameState } from "./GameState";
import type { BookEvent } from "../types";

export class FreeSpinsController {
  constructor(
    private overlay: FreeSpinsIntro,
    private counterText: Text,
    private state: GameState,
  ) {
    this.counterText.visible = false;
  }

  async onTrigger(event: Extract<BookEvent, { type: "freeSpinTrigger" }>): Promise<void> {
    this.state.set({
      inFreeSpins: true,
      freeSpinCurrent: 0,
      freeSpinTotal: event.totalFs,
    });
    sfx.featureTrigger();
    await this.overlay.showIntro(event.scatterCount, event.totalFs);
    this.counterText.visible = true;
    this.render();
  }

  async onUpdate(event: Extract<BookEvent, { type: "updateFreeSpin" }>): Promise<void> {
    this.state.set({ freeSpinCurrent: event.amount, freeSpinTotal: event.total });
    this.render();
    // counter punch + breathing room before the next board drops in
    await tween(260, (t) => {
      this.counterText.scale.set(1 + Math.sin(t * Math.PI) * 0.3);
    });
    this.counterText.scale.set(1);
    await delay(430);
  }

  async onEnd(event: Extract<BookEvent, { type: "freeSpinEnd" }>): Promise<void> {
    sfx.featureEnd();
    const amount = this.state.centsToCurrency(event.amount);
    await this.overlay.showOutro(
      `${amount.toFixed(2)} ${this.state.get().currency}`);
    this.counterText.visible = false;
    this.state.set({ inFreeSpins: false });
  }

  private render(): void {
    const { freeSpinCurrent, freeSpinTotal } = this.state.get();
    this.counterText.text = `FORGE FREE SPINS  ${freeSpinCurrent} / ${freeSpinTotal}`;
  }
}
