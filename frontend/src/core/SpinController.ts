/** Orchestrates a full round: debit via the adapter, replay the book's
 *  events through the handler map (the Web SDK bookEvent pattern), settle
 *  via end-round. The frontend never computes an outcome. */

import { sfx } from "../audio/SoundEngine";
import type { PlayMode } from "../math/LocalSimulator";
import { modeCost, type StakeEngineAdapter } from "../stakeEngine/StakeEngineAdapter";
import type { Book, BookEvent } from "../types";
import { BigWinView, winTier } from "../ui/BigWinView";
import type { WinCounterView } from "../ui/WinCounterView";
import type { CascadeController } from "./CascadeController";
import type { FreeSpinsController } from "./FreeSpinsController";
import type { GameState } from "./GameState";
import type { HeatMeterController } from "./HeatMeterController";
import type { MaxWinController } from "./MaxWinController";

export interface SpinControllerDeps {
  adapter: StakeEngineAdapter;
  state: GameState;
  cascade: CascadeController;
  heat: HeatMeterController;
  freeSpins: FreeSpinsController;
  maxWin: MaxWinController;
  winCounter: WinCounterView;
  bigWin: BigWinView;
  onError: (message: string) => void;
  /** grid-local point the scatters fly to on a Free Spins trigger */
  scatterCollectTarget?: () => { x: number; y: number };
}

export class SpinController {
  constructor(private deps: SpinControllerDeps) {}

  get busy(): boolean {
    return this.deps.state.get().phase !== "idle";
  }

  async spin(explicitMode?: PlayMode): Promise<void> {
    const { adapter, state, winCounter, onError } = this.deps;
    if (this.busy) return;
    const playMode: PlayMode =
      explicitMode ?? (state.get().ante ? "ante" : "base");
    const bet = state.get().bet;
    if (bet * modeCost(playMode) > state.get().balance) {
      onError("Insufficient balance");
      return;
    }

    state.set({ phase: "spinning", roundWin: 0, maxWinReached: false });
    winCounter.setInstant(0);
    sfx.spinStart();

    let book: Book;
    try {
      const result = await adapter.play(bet, playMode);
      state.set({ balance: result.balanceAfterBet });
      book = result.book;
    } catch (error) {
      onError(error instanceof Error ? error.message : "Connection error");
      state.set({ phase: "idle" });
      return;
    }

    for (const event of book.events) {
      await this.handle(event);
    }

    state.set({ phase: "settling" });
    try {
      const balance = await adapter.endRound();
      state.set({ balance });
      await adapter.reportEvent?.(book.events.length - 1);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Settlement error");
    }

    // Big/Mega win celebration (max win already celebrated by its event).
    const winX = book.payoutMultiplier / 100;
    const tier = winTier(winX, false);
    if (tier && !state.get().maxWinReached) {
      const amount = state.centsToCurrency(book.payoutMultiplier);
      await this.deps.bigWin.show(tier, amount, state.get().currency);
    }

    state.set({ phase: "idle", inFreeSpins: false });
  }

  private async handle(event: BookEvent): Promise<void> {
    const { cascade, heat, freeSpins, maxWin, winCounter, state } = this.deps;
    switch (event.type) {
      case "reveal":
        if (event.gameType === "basegame") heat.resetForBaseSpin();
        await cascade.onReveal(event);
        break;
      case "winInfo":
        await cascade.onWinInfo(event);
        break;
      case "setTotalWin": {
        const amount = state.centsToCurrency(event.amount);
        state.set({ roundWin: amount });
        await winCounter.countTo(amount);
        break;
      }
      case "tumbleBoard":
        await cascade.onTumble(event);
        break;
      case "heatLevel":
        heat.onHeatLevel(event);
        break;
      case "freeSpinTrigger":
        if (this.deps.scatterCollectTarget) {
          await cascade.collectScatters(this.deps.scatterCollectTarget());
        }
        await freeSpins.onTrigger(event);
        break;
      case "updateFreeSpin":
        await freeSpins.onUpdate(event);
        break;
      case "freeSpinEnd":
        await freeSpins.onEnd(event);
        break;
      case "maxWinReached":
        await maxWin.onMaxWin(event);
        break;
      case "finalWin":
        // amounts already presented via setTotalWin; end-of-round shimmer
        cascade.onRoundEnd();
        break;
    }
  }
}
