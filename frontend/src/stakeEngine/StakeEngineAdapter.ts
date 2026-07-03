/** Round provider abstraction.
 *
 *  The game core never talks to the RGS or the simulator directly — it asks
 *  the adapter for a Book and replays it. Two implementations:
 *
 *  DemoAdapter  — offline/demo: LocalSimulator + a fake wallet. Active when
 *                 the page is loaded without a sessionID query param.
 *  RgsAdapter   — Stake Engine: /wallet/play returns the round selected by
 *                 the RGS from the published books; balance comes from the
 *                 operator wallet. /wallet/end-round settles the payout and
 *                 MUST be called after presenting a winning round.
 */

import { LocalSimulator, type PlayMode } from "../math/LocalSimulator";
import { freeSpinsConfig, gameConfig } from "../config";
import type { Book, BookEvent } from "../types";
import { fromMicro, readSessionParams, RgsClient, toMicro } from "./RgsClient";

export interface WalletState {
  /** balance in currency units (display) */
  balance: number;
  currency: string;
}

export interface RoundResult {
  book: Book;
  /** balance AFTER the bet was debited (currency units) */
  balanceAfterBet: number;
}

/** Cost multiplier of a game mode relative to the base bet — must match
 *  index.json / the RGS mode configuration. */
export function modeCost(mode: PlayMode): number {
  switch (mode) {
    case "ante":
      return (gameConfig as { anteBet?: { costMultiplier?: number } })
        .anteBet?.costMultiplier ?? 1;
    case "bonus":
      return (freeSpinsConfig as { buyFeature?: { costX?: number } })
        .buyFeature?.costX ?? 100;
    default:
      return 1;
  }
}

export interface StakeEngineAdapter {
  readonly mode: "demo" | "rgs";
  authenticate(): Promise<WalletState & { betLevels?: number[] }>;
  /** Debit bet × modeCost, return the round's book. bet in currency units;
   *  book payouts stay relative to the BASE bet. */
  play(bet: number, playMode?: PlayMode): Promise<RoundResult>;
  /** Settle the round (credits payout). Returns the new balance. */
  endRound(): Promise<number>;
  /** Optional replay-progress reporting (resume support). */
  reportEvent?(lastEventIndex: number): Promise<void>;
}

// --------------------------------------------------------------- demo mode
const DEMO_START_BALANCE = 1000;

export class DemoAdapter implements StakeEngineAdapter {
  readonly mode = "demo";
  private simulator = new LocalSimulator();
  private balance = DEMO_START_BALANCE;
  private pendingWin = 0;
  /** DEMO-ONLY presentation testing: `?force=fs|bigwin|win` re-rolls the
   *  simulator until a matching book appears. Never affects odds or wins —
   *  it only picks which fair simulation to present. Unavailable in RGS
   *  mode, where outcomes come exclusively from the server. */
  private force = new URLSearchParams(window.location.search).get("force");

  async authenticate() {
    return { balance: this.balance, currency: "FUN" };
  }

  async play(bet: number, playMode: PlayMode = "base"): Promise<RoundResult> {
    const cost = round2(bet * modeCost(playMode));
    if (cost > this.balance) throw new Error("ERR_IPB: insufficient balance");
    this.balance = round2(this.balance - cost);
    let book = this.simulator.play(playMode);
    if (this.force && playMode !== "bonus") {
      for (let i = 0; i < 20000; i++) {
        if (this.matchesForce(book)) break;
        book = this.simulator.play(playMode);
      }
    }
    this.pendingWin = (book.payoutMultiplier / 100) * bet;
    return { book, balanceAfterBet: this.balance };
  }

  private matchesForce(book: Book): boolean {
    switch (this.force) {
      case "fs":
        return book.events.some((e) => e.type === "freeSpinTrigger");
      case "bigwin":
        return book.payoutMultiplier >= 1500;
      case "win":
        return book.payoutMultiplier > 0;
      default:
        return true;
    }
  }

  async endRound(): Promise<number> {
    this.balance = round2(this.balance + this.pendingWin);
    this.pendingWin = 0;
    return this.balance;
  }
}

// ---------------------------------------------------------------- RGS mode
export class RgsAdapter implements StakeEngineAdapter {
  readonly mode = "rgs";
  private client: RgsClient;
  private currency = "USD";

  constructor() {
    const session = readSessionParams();
    if (!session) throw new Error("RgsAdapter requires sessionID and rgs_url params");
    this.client = new RgsClient(session);
  }

  async authenticate() {
    const auth = await this.client.authenticate();
    this.currency = auth.balance.currency;
    const config = auth.config;
    return {
      balance: fromMicro(auth.balance.amount),
      currency: auth.balance.currency,
      betLevels: config?.betLevels?.map(fromMicro),
    };
  }

  async play(bet: number, playMode: PlayMode = "base"): Promise<RoundResult> {
    const response = await this.client.play(toMicro(bet), this.currency, playMode);
    const events = (response.round.state ?? response.round.events ?? []) as BookEvent[];
    const book: Book = {
      id: 0,
      payoutMultiplier: response.round.payoutMultiplier ?? 0,
      events,
    };
    return { book, balanceAfterBet: fromMicro(response.balance.amount) };
  }

  async endRound(): Promise<number> {
    const response = await this.client.endRound();
    return fromMicro(response.balance.amount);
  }

  async reportEvent(lastEventIndex: number): Promise<void> {
    await this.client.betEvent(lastEventIndex);
  }
}

export function createAdapter(): StakeEngineAdapter {
  return readSessionParams() ? new RgsAdapter() : new DemoAdapter();
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
