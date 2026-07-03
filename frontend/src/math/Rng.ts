/** Seeded RNG (mulberry32) for the LOCAL DEMO simulator only.
 *  On Stake Engine no client RNG decides outcomes — the RGS picks
 *  pre-simulated rounds from the published lookup tables. */

export class Rng {
  private state: number;

  constructor(seed?: number) {
    this.state = (seed ?? (Date.now() ^ (Math.random() * 0xffffffff))) >>> 0;
  }

  /** float in [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** integer in [0, n) */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
}
