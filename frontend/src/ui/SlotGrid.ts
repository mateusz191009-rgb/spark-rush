/** The 6x5 grid, sized to sit EXACTLY on the Play_Grid frame's lava
 *  lattice (rectangular cells). Purely presentational — every board it
 *  shows comes from book events.
 *
 *  Reveal: columns free-fall under gravity with motion blur and vertical
 *  stretch, land with a squash, a spark kick and a small screen thud.
 *  Hit: white-hot flash → staggered explosions + spark shower → 60ms
 *  hit-stop → shake → gravity refill. Wild/Scatter landings flare. */

import { BlurFilter, Container, Graphics, Ticker } from "pixi.js";
import { getTexture } from "../assets/AssetManifest";
import { sfx } from "../audio/SoundEngine";
import { GRID_COLS, GRID_ROWS } from "../config";
import { delay, easeInCubic, tween } from "../tween";
import type { Board, SymbolCell } from "../types";
import type { EffectsLayer } from "./EffectsLayer";
import { SymbolView } from "./SymbolView";

const REVEAL_MS = 430;
const COLUMN_STAGGER_MS = 95;
const EXPLODE_MS = 200;
const TUMBLE_MS = 300;
const HIT_STOP_MS = 60;
const gravity = (t: number) => t * t; // accelerate downwards

export interface GridHooks {
  effects?: EffectsLayer;
  onImpact?: (intensity: number) => void;
  /** Sweat mode engaged/released — drives camera push-in + audio duck. */
  onSweat?: (active: boolean) => void;
  /** Local x centers per column, measured from the frame's lava lattice
   *  (defaults to uniform cells when absent). */
  columnCenters?: number[];
}

const SWEAT_COLUMN_DELAY_MS = 900;
const SWEAT_DROP_FACTOR = 1.7;

export class SlotGrid extends Container {
  private views: (SymbolView | null)[][] = [];
  private field: Container;
  private hooks: GridHooks;
  private sparkleTime = 0;

  constructor(readonly cellW: number, readonly cellH: number,
              hooks: GridHooks = {}) {
    super();
    this.hooks = hooks;
    const width = GRID_COLS * cellW;
    const height = GRID_ROWS * cellH;

    // Fallback slots only when the frame art (which brings its own lattice)
    // is missing.
    if (!getTexture("grid_frame_6x5")) {
      const lattice = new Graphics();
      for (let col = 0; col < GRID_COLS; col++) {
        for (let row = 0; row < GRID_ROWS; row++) {
          lattice.roundRect(col * cellW + 3, row * cellH + 3,
                            cellW - 6, cellH - 6, cellW * 0.12)
            .fill({ color: 0x131318, alpha: 0.85 })
            .stroke({ color: 0xff6a1a, width: 1.5, alpha: 0.38 });
        }
      }
      this.addChild(lattice);
    }

    this.field = new Container();
    this.addChild(this.field);
    const mask = new Graphics()
      .rect(-4, -cellH * 0.35, width + 8, height + cellH * 0.35 + 4)
      .fill(0xffffff);
    this.addChild(mask);
    this.field.mask = mask;

    for (let col = 0; col < GRID_COLS; col++) {
      this.views.push(new Array(GRID_ROWS).fill(null));
    }
    Ticker.shared.add(this.onTick, this);
  }

  destroy(options?: Parameters<Container["destroy"]>[0]): void {
    Ticker.shared.remove(this.onTick, this);
    super.destroy(options);
  }

  cellX(col: number): number {
    return this.hooks.columnCenters?.[col] ?? col * this.cellW + this.cellW / 2;
  }

  cellY(row: number): number {
    return row * this.cellH + this.cellH / 2;
  }

  get symbolSize(): number {
    return Math.min(this.cellW, this.cellH);
  }

  /** Ambient fire sparkles on special/high symbols while idle. */
  private onTick(ticker: Ticker): void {
    const fx = this.hooks.effects;
    if (!fx) return;
    this.sparkleTime += ticker.deltaMS;
    if (this.sparkleTime < 340) return;
    this.sparkleTime = 0;
    const candidates = this.allViews().filter(
      (v) => v.isWild || v.isScatter || v.cell.name === "H1" || v.cell.name === "H4");
    if (!candidates.length) return;
    const view = candidates[Math.floor(Math.random() * candidates.length)];
    fx.spawnSparks(view.x + (Math.random() - 0.5) * this.cellW * 0.5,
                   view.y + (Math.random() - 0.5) * this.cellH * 0.5,
                   2, 0.28, -0.4);
  }

  /** Old column accelerates down and out through the grid floor. */
  private async dropOutColumn(views: SymbolView[]): Promise<void> {
    if (!views.length) return;
    const blur = new BlurFilter({ strength: 0, quality: 2 });
    const startYs = views.map((v) => v.position.y);
    const distance = this.pixelHeight + this.cellH * 1.6;
    views.forEach((v) => (v.filters = [blur]));
    await tween(300, (t) => {
      const d = distance * gravity(t);
      views.forEach((v, i) => {
        v.position.y = startYs[i] + d;
        v.scale.set(1 - 0.04 * t, 1 + 0.2 * t);
      });
      blur.strength = 10 * t;
    }, (t) => t);
    for (const view of views) {
      this.field.removeChild(view);
      view.destroy({ children: true });
    }
  }

  /** One symbol falling into place with blur + stretch + squash landing.
   *  `trailChance` leaves fire sparks behind while falling. */
  private async dropIn(view: SymbolView, targetY: number,
                       durationMs: number, trailChance = 0): Promise<void> {
    const startY = view.position.y;
    const distance = targetY - startY;
    if (Math.abs(distance) < 1) return;
    const blur = new BlurFilter({ strength: 0, quality: 2 });
    const fx = this.hooks.effects;
    view.filters = [blur];
    await tween(durationMs, (t) => {
      view.position.y = startY + distance * gravity(t);
      const speed = t; // velocity of t^2 ramps linearly
      blur.strength = 9 * speed;
      view.scale.set(1 - 0.05 * speed, 1 + 0.16 * speed);
      if (fx && trailChance > 0 && view.position.y > -this.cellH * 0.3
          && Math.random() < trailChance * speed) {
        fx.spawnSparks(view.position.x + (Math.random() - 0.5) * 12,
                       view.position.y - this.cellH * 0.45, 1, 0.16, -0.15);
      }
    }, (t) => t);
    view.filters = [];
    // impact squash
    await tween(110, (t) => {
      const s = Math.sin(t * Math.PI);
      view.scale.set(1 + 0.1 * s, 1 - 0.14 * s);
    });
    view.scale.set(1, 1);
  }

  /** Full board reveal: columns free-fall in with a stagger.
   *
   *  SWEAT MODE: once 3+ scatters have LANDED, every remaining column goes
   *  into suspense — long pause, a flame burning above the column, a deep
   *  glow, a rumble, and a slowed drop. Purely presentational and
   *  outcome-independent: the pacing reacts only to what is already on the
   *  board, never to what is about to land. */
  async reveal(board: Board, pace = 1): Promise<void> {
    // hand the old board to the exit animation instead of hard-clearing
    const oldColumns: SymbolView[][] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      oldColumns.push(this.views[col].filter((v): v is SymbolView => v !== null));
      this.views[col].fill(null);
    }
    const fx = this.hooks.effects;

    const scattersPerColumn = board.map(
      (col) => col.filter((c) => c.name === "S").length);
    const startDelays: number[] = [];
    const sweatColumns: boolean[] = [];
    let cursor = 0;
    let landedScatters = 0;
    for (let col = 0; col < GRID_COLS; col++) {
      const sweat = landedScatters >= 3;
      sweatColumns.push(sweat);
      if (col > 0) {
        cursor += (sweat ? SWEAT_COLUMN_DELAY_MS : COLUMN_STAGGER_MS) * pace;
      }
      startDelays.push(cursor);
      landedScatters += scattersPerColumn[col];
    }

    const anySweat = sweatColumns.some(Boolean);
    let sweatEngaged = false;
    const trailChance = pace > 1 ? 0.3 : 0.12;
    const columns: Promise<void>[] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const view = new SymbolView(this.symbolSize);
        view.setSymbol(board[col][row]);
        view.position.set(this.cellX(col),
                          this.cellY(row) - this.cellH * (GRID_ROWS + 1.6));
        this.field.addChild(view);
        this.views[col][row] = view;
      }
      const sweat = sweatColumns[col];
      columns.push(delay(startDelays[col]).then(async () => {
        await this.dropOutColumn(oldColumns[col]);
        if (sweat && fx) {
          // suspense spotlight on the incoming column
          if (!sweatEngaged) {
            sweatEngaged = true;
            this.hooks.onSweat?.(true); // camera push + audio duck
          }
          sfx.sweatRise();
          this.hooks.onImpact?.(2.6);
          void fx.flameCandle(this.cellX(col), -this.cellH * 0.12,
                              this.symbolSize * 1.5, SWEAT_COLUMN_DELAY_MS * 0.9);
          void fx.glowPulse(this.cellX(col), this.pixelHeight / 2,
                            this.symbolSize * 3.8, 0xff5a1f,
                            SWEAT_COLUMN_DELAY_MS * 0.85);
        }
        const dropMs = REVEAL_MS * pace * (sweat ? SWEAT_DROP_FACTOR : 1);
        const drops: Promise<void>[] = [];
        for (let row = 0; row < GRID_ROWS; row++) {
          drops.push(this.dropIn(this.views[col][row]!, this.cellY(row), dropMs,
                                 sweat ? 0.35 : trailChance));
        }
        await Promise.all(drops);
        // column touchdown: dust kick + tiny thud
        if (fx) {
          fx.spawnSparks(this.cellX(col),
                         this.cellY(GRID_ROWS - 1) + this.cellH * 0.42,
                         sweat ? 8 : 4, 0.42, -0.5);
        }
        sfx.reelLand(sweat);
        this.hooks.onImpact?.(sweat ? 3.2 : 1.4);
      }));
    }
    await Promise.all(columns);
    if (anySweat) this.hooks.onSweat?.(false); // release: camera + audio
    await this.flareSpecialLandings(
      Array.from({ length: GRID_COLS }, (_, c) =>
        Array.from({ length: GRID_ROWS }, (_, r) => [c, r] as [number, number]),
      ).flat());
  }

  /** Symbol name at a cell (null when empty). */
  symbolNameAt(col: number, row: number): string | null {
    return this.views[col][row]?.cell.name ?? null;
  }

  /** Scatters rip out of the board and fly home (Free Spins trigger). */
  async collectScatters(target: { x: number; y: number }): Promise<void> {
    const fx = this.hooks.effects;
    const scatters: SymbolView[] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const view = this.views[col][row];
        if (view?.isScatter) scatters.push(view);
      }
    }
    if (!scatters.length) return;
    const flights = scatters.map((view, i) =>
      delay(i * 110).then(async () => {
        sfx.collectTick(i + 1);
        const startX = view.position.x;
        const startY = view.position.y;
        view.zIndex = 100;
        await tween(430, (t) => {
          view.position.set(
            startX + (target.x - startX) * t * t,
            startY + (target.y - startY) * t * t
              - Math.sin(t * Math.PI) * this.cellH * 0.8);
          view.scale.set(1 + Math.sin(t * Math.PI) * 0.35 - t * 0.55);
          if (fx && Math.random() < 0.5) {
            fx.spawnSparks(view.position.x, view.position.y, 1, 0.25);
          }
        });
        view.visible = false;
        if (fx) {
          void fx.glowPulse(target.x, target.y, this.symbolSize * 2.4,
                            0xffd34d, 320);
          fx.spawnSparks(target.x, target.y, 6, 0.6);
        }
        this.hooks.onImpact?.(2);
      }));
    await Promise.all(flights);
  }

  /** Subtle shimmer on groups exactly ONE symbol short of a cluster.
   *  Cosmetic presentation of real board state — never fabricated. */
  shimmerNearMisses(): void {
    const seen = new Set<number>();
    let shown = 0;
    for (let col = 0; col < GRID_COLS && shown < 2; col++) {
      for (let row = 0; row < GRID_ROWS && shown < 2; row++) {
        const key = col * 100 + row;
        if (seen.has(key)) continue;
        const name = this.symbolNameAt(col, row);
        if (!name || name === "W" || name === "S") continue;
        // flood same-name (+wild) group
        const group: [number, number][] = [];
        const stack: [number, number][] = [[col, row]];
        const local = new Set<number>([key]);
        while (stack.length) {
          const [c, r] = stack.pop()!;
          group.push([c, r]);
          for (const [nc, nr] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]] as
               [number, number][]) {
            if (nc < 0 || nc >= GRID_COLS || nr < 0 || nr >= GRID_ROWS) continue;
            const nk = nc * 100 + nr;
            if (local.has(nk)) continue;
            const nn = this.symbolNameAt(nc, nr);
            if (nn === name || nn === "W") {
              local.add(nk);
              stack.push([nc, nr]);
            }
          }
        }
        local.forEach((k) => seen.add(k));
        if (group.length === 4) {
          shown++;
          for (const [c, r] of group) {
            const view = this.views[c][r];
            if (!view) continue;
            void tween(900, (t) => {
              view.scale.set(1 + Math.sin(t * Math.PI * 2) * 0.045);
            }).then(() => {
              view.scale.set(1);
            });
          }
        }
      }
    }
  }

  /** Fire flares on Wilds/Scatters among the given positions; anticipation
   *  pulse when 3+ scatters sit on the board. */
  private async flareSpecialLandings(positions: [number, number][]): Promise<void> {
    const fx = this.hooks.effects;
    if (!fx) return;
    const wilds: SymbolView[] = [];
    const scatters: SymbolView[] = [];
    for (const [col, row] of positions) {
      const view = this.views[col][row];
      if (!view) continue;
      if (view.isWild) wilds.push(view);
      if (view.isScatter) scatters.push(view);
    }
    const jobs: Promise<void>[] = [];
    for (const view of wilds) {
      sfx.wildZap();
      jobs.push(fx.boltFlash(view.x, view.y, this.symbolSize * 2.6));
      jobs.push(fx.glowPulse(view.x, view.y, this.symbolSize * 2.2, 0xffd34d, 460));
      fx.spawnSparks(view.x, view.y, 7, this.symbolSize * 0.008);
    }
    const boardScatters = this.allViews().filter((v) => v.isScatter).length;
    scatters.forEach((view, i) => {
      // gongs climb with the running scatter count on the board
      sfx.scatterHit(boardScatters - scatters.length + i + 1);
      jobs.push(fx.scatterFlare(view.x, view.y, this.symbolSize * 1.9));
      jobs.push(fx.shockwave(view.x, view.y, this.symbolSize * 1.15, 0xff7a1a));
      this.hooks.onImpact?.(2.5);
    });
    // scatter anticipation: 3+ on board → heavy pulsing + board rumble
    const allScatters = this.allViews().filter((v) => v.isScatter);
    if (allScatters.length >= 3) {
      for (const view of allScatters) {
        jobs.push(fx.glowPulse(view.x, view.y, this.symbolSize * 3.2, 0xff5a1f, 700));
        jobs.push(
          tween(640, (t) => {
            view.scale.set(1 + Math.sin(t * Math.PI * 3) * 0.1);
          }).then(() => {
            view.scale.set(1);
          }),
        );
      }
      this.hooks.onImpact?.(5);
    }
    await Promise.all(jobs);
  }

  async highlight(positions: [number, number][], durationMs = 380): Promise<void> {
    const views = positions
      .map(([c, r]) => this.views[c][r])
      .filter((v): v is SymbolView => v !== null);
    views.forEach((v) => v.setHighlight(true));
    await Promise.all(views.map((v) => v.flashWin()));
    await tween(durationMs, (t) => {
      const pulse = 1 + Math.sin(t * Math.PI * 2) * 0.07;
      views.forEach((v) => v.scale.set(pulse));
    });
    views.forEach((v) => {
      v.setHighlight(false);
      v.scale.set(1);
    });
  }

  /** Explode winning cells (hard), then tumble survivors and drop refills. */
  async explodeAndTumble(
    exploding: [number, number][],
    newSymbols: SymbolCell[][],
  ): Promise<void> {
    const fx = this.hooks.effects;
    const explodingViews = exploding
      .map(([c, r]) => this.views[c][r])
      .filter((v): v is SymbolView => v !== null);

    if (fx) {
      explodingViews.forEach((view, i) => {
        void delay(i * 16).then(() => {
          void fx.explosionAt(view.x, view.y, this.symbolSize * 1.9,
                              Math.min(2, 0.8 + explodingViews.length * 0.08));
        });
      });
    }
    sfx.explosion(Math.min(2, 0.7 + explodingViews.length * 0.1));
    this.hooks.onImpact?.(Math.min(14, 3 + explodingViews.length * 0.9));

    await tween(EXPLODE_MS, (t) => {
      for (const view of explodingViews) {
        view.scale.set(1 + t * 0.4);
        view.alpha = 1 - t;
        view.rotation = (Math.random() - 0.5) * 0.06 + t * 0.25;
      }
    }, easeInCubic);

    const explodedKeys = new Set(exploding.map(([c, r]) => c * 100 + r));
    for (const view of explodingViews) {
      this.field.removeChild(view);
      view.destroy({ children: true });
    }

    // hit-stop: a beat of silence before gravity slams in
    await delay(HIT_STOP_MS);

    const moves: Promise<void>[] = [];
    const landed: [number, number][] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      const kept: SymbolView[] = [];
      for (let row = 0; row < GRID_ROWS; row++) {
        const view = this.views[col][row];
        if (view && !explodedKeys.has(col * 100 + row)) kept.push(view);
        this.views[col][row] = null;
      }
      const fresh = newSymbols[col] ?? [];
      fresh.forEach((cell, i) => {
        const view = new SymbolView(this.symbolSize);
        view.setSymbol(cell);
        view.position.set(this.cellX(col),
                          this.cellY(i) - this.cellH * (fresh.length + 1.4));
        this.field.addChild(view);
        this.views[col][i] = view;
        landed.push([col, i]);
        moves.push(this.dropIn(view, this.cellY(i), TUMBLE_MS, 0.15));
      });
      kept.forEach((view, i) => {
        const row = fresh.length + i;
        this.views[col][row] = view;
        moves.push(this.dropIn(view, this.cellY(row), TUMBLE_MS, 0.15));
      });
    }
    await Promise.all(moves);
    await this.flareSpecialLandings(landed);
  }

  /** Set a board instantly (session resume). */
  setBoard(board: Board): void {
    this.clear();
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const view = new SymbolView(this.symbolSize);
        view.setSymbol(board[col][row]);
        view.position.set(this.cellX(col), this.cellY(row));
        this.field.addChild(view);
        this.views[col][row] = view;
      }
    }
  }

  private allViews(): SymbolView[] {
    const result: SymbolView[] = [];
    for (const col of this.views) {
      for (const view of col) if (view) result.push(view);
    }
    return result;
  }

  clear(): void {
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        this.views[col][row]?.destroy({ children: true });
        this.views[col][row] = null;
      }
    }
    this.field.removeChildren();
  }

  get pixelWidth(): number {
    return GRID_COLS * this.cellW;
  }

  get pixelHeight(): number {
    return GRID_ROWS * this.cellH;
  }
}
