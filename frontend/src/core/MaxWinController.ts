/** Max win (10,000x) handling: flags the state so no further win
 *  presentation runs, and plays the max win celebration. The math already
 *  guarantees the book stops at the cap — this mirrors it visually. */

import type { BigWinView } from "../ui/BigWinView";
import type { GameState } from "./GameState";
import type { BookEvent } from "../types";

export class MaxWinController {
  constructor(private bigWin: BigWinView, private state: GameState) {}

  async onMaxWin(event: Extract<BookEvent, { type: "maxWinReached" }>): Promise<void> {
    this.state.set({ maxWinReached: true });
    const amount = this.state.centsToCurrency(event.amount);
    await this.bigWin.show("max", amount, this.state.get().currency);
  }
}
