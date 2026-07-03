/** Central observable game state. UI views subscribe to changes; controllers
 *  mutate it while replaying book events. Presentation state only — outcomes
 *  always come from the book. */

export type SpinPhase = "idle" | "spinning" | "settling";

export interface StateShape {
  balance: number;
  currency: string;
  bet: number;
  /** Forge Boost (ante bet) active: boosted scatters at higher spin cost */
  ante: boolean;
  /** auto spin engaged (spins repeat until toggled off / balance runs out) */
  autoSpin: boolean;
  /** turbo mode: all animations run ~2x faster */
  turbo: boolean;
  /** accumulated win of the current round, currency units */
  roundWin: number;
  phase: SpinPhase;
  heatCascadeIndex: number;
  heatMultiplier: number;
  inFreeSpins: boolean;
  freeSpinCurrent: number;
  freeSpinTotal: number;
  maxWinReached: boolean;
}

type Listener = (state: StateShape) => void;

export class GameState {
  private state: StateShape = {
    balance: 0,
    currency: "FUN",
    bet: 1,
    ante: false,
    autoSpin: false,
    turbo: false,
    roundWin: 0,
    phase: "idle",
    heatCascadeIndex: 0,
    heatMultiplier: 1,
    inFreeSpins: false,
    freeSpinCurrent: 0,
    freeSpinTotal: 0,
    maxWinReached: false,
  };
  private listeners = new Set<Listener>();

  get(): Readonly<StateShape> {
    return this.state;
  }

  set(patch: Partial<StateShape>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  /** book amounts are cents-of-bet; convert to currency units */
  centsToCurrency(cents: number): number {
    return (cents / 100) * this.state.bet;
  }
}
