/** EffectsLayer — all the fire.
 *
 *  Uses the provided Hit_Effects sprites (spark_burst, fire_glow,
 *  cascade_explosion) plus a lightweight particle pool for sparks, embers
 *  and shockwaves. One instance sits in grid space (cell-accurate bursts),
 *  a second in screen space (ambient embers, flashes).
 *
 *  Everything is presentation-only and driven by book events upstream. */

import { Container, Graphics, Sprite, Text, Texture, Ticker } from "pixi.js";
import { getTexture } from "../assets/AssetManifest";
import { delay, easeOutCubic, tween } from "../tween";

interface Particle {
  view: Sprite | Graphics;
  vx: number;
  vy: number;
  gravity: number;
  life: number;
  maxLife: number;
  spin: number;
  shrink: boolean;
  /** alpha at spawn; fade is computed absolutely from this */
  alpha0: number;
}

export class EffectsLayer extends Container {
  private particles: Particle[] = [];
  private emberRect: { x: number; y: number; w: number; h: number } | null = null;
  private emberRate = 0; // particles per second
  private emberCarry = 0;

  constructor() {
    super();
    this.eventMode = "none";
    Ticker.shared.add(this.update, this);
  }

  destroy(options?: Parameters<Container["destroy"]>[0]): void {
    Ticker.shared.remove(this.update, this);
    super.destroy(options);
  }

  // ------------------------------------------------------------- bursts
  /** Full hit: explosion sprite (random variant) + spark burst + debris. */
  async explosionAt(x: number, y: number, size: number, intensity = 1): Promise<void> {
    const variants = ["cascade_explosion", "explosion_rocks_big", "ground_burst"];
    const pick = variants[Math.floor(Math.random() * variants.length)];
    const explosion = this.addSprite(
      getTexture(pick) ? pick : "cascade_explosion", x, y, 0xffffff);
    const burst = this.addSprite(
      Math.random() < 0.35 && getTexture("spark_star") ? "spark_star"
        : "spark_burst", x, y, 0xffffff);
    this.spawnSparks(x, y, Math.round(10 * intensity), size * 0.011);
    const rot = Math.random() * Math.PI * 2;
    const promises: Promise<void>[] = [];
    if (burst) {
      burst.blendMode = "add";
      burst.rotation = rot + 0.6;
      promises.push(tween(240, (t) => {
        burst.scale.set((size / 512) * (0.4 + t * 1.9));
        burst.alpha = 1 - t;
      }).then(() => this.remove(burst)));
    }
    if (explosion) {
      explosion.rotation = rot;
      promises.push(tween(330, (t) => {
        explosion.scale.set((size / 512) * (0.45 + t * 1.35));
        explosion.alpha = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
      }).then(() => this.remove(explosion)));
    }
    if (!burst && !explosion) {
      // fallback: pure particles
      this.spawnSparks(x, y, 18, size * 0.012);
    }
    await Promise.all(promises);
  }

  /** Soft glow flash (wild landing, cluster glow). */
  async glowPulse(x: number, y: number, size: number, tint = 0xffb347,
                  durationMs = 420): Promise<void> {
    const glow = this.addSprite("fire_glow", x, y, tint);
    if (!glow) return;
    glow.blendMode = "add";
    await tween(durationMs, (t) => {
      glow.scale.set((size / 512) * (0.5 + t * 1.3));
      glow.alpha = 0.95 * (t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7);
    });
    this.remove(glow);
  }

  /** Expanding ring shockwave — uses the fire_ring art when available. */
  async shockwave(x: number, y: number, radius: number,
                  color = 0xff8a2a): Promise<void> {
    const ringSprite = this.addSprite("fire_ring", x, y, 0xffffff);
    if (ringSprite) {
      ringSprite.blendMode = "add";
      ringSprite.rotation = Math.random() * Math.PI * 2;
      await tween(460, (t) => {
        ringSprite.scale.set(((radius * 2.4) / 512) * (0.2 + t * 0.8));
        ringSprite.alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
        ringSprite.rotation += 0.004;
      }, easeOutCubic);
      this.remove(ringSprite);
      return;
    }
    const ring = new Graphics();
    ring.position.set(x, y);
    this.addChild(ring);
    await tween(430, (t) => {
      ring.clear()
        .circle(0, 0, radius * (0.15 + t * 0.85))
        .stroke({ color, width: 10 * (1 - t) + 2, alpha: (1 - t) * 0.9 });
    }, easeOutCubic);
    this.remove(ring);
  }

  /** Fire geyser erupting from a point (heat level-ups, feature moments). */
  async eruption(x: number, y: number, size: number): Promise<void> {
    const jet = this.addSprite("fire_eruption", x, y, 0xffffff);
    if (!jet) {
      this.spawnSparks(x, y, 16, size * 0.01, -0.9);
      return;
    }
    jet.anchor.set(0.5, 1);
    jet.position.set(x, y + size * 0.2);
    jet.blendMode = "add";
    this.spawnSparks(x, y, 10, size * 0.008, -0.8);
    await tween(560, (t) => {
      const grow = t < 0.35 ? t / 0.35 : 1;
      jet.scale.set((size / 512) * (0.6 + grow * 0.5),
                    (size / 512) * grow * (1 + t * 0.25));
      jet.alpha = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
    });
    this.remove(jet);
  }

  /** Lightning strike flash (Spark Wild landings). */
  async boltFlash(x: number, y: number, size: number): Promise<void> {
    const bolt = this.addSprite("lightning_bolt", x, y - size * 0.3, 0xffffff);
    if (!bolt) return;
    bolt.blendMode = "add";
    bolt.rotation = (Math.random() - 0.5) * 0.5;
    bolt.scale.set(size / 512);
    await tween(240, (t) => {
      // flicker: 3 pulses while fading
      bolt.alpha = (1 - t) * (0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 3)));
    });
    this.remove(bolt);
  }

  /** Fire slash swipe across a cluster (multiplier hits). */
  async slash(x: number, y: number, size: number): Promise<void> {
    const swipe = this.addSprite("fire_slash", x, y, 0xffffff);
    if (!swipe) return;
    swipe.blendMode = "add";
    swipe.rotation = Math.random() < 0.5 ? -0.5 : 0.6;
    await tween(300, (t) => {
      swipe.scale.set((size / 512) * (0.5 + t * 1.1));
      swipe.alpha = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
    });
    this.remove(swipe);
  }

  /** Star flare pop (celebrations, big numbers). */
  async starPop(x: number, y: number, size: number): Promise<void> {
    const star = this.addSprite(
      Math.random() < 0.5 && getTexture("star_flare") ? "star_flare"
        : "spark_star", x, y, 0xffffff);
    if (!star) return;
    star.blendMode = "add";
    star.rotation = Math.random() * Math.PI;
    await tween(380, (t) => {
      star.scale.set((size / 512) * (0.3 + t * 1.1));
      star.alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      star.rotation += 0.01;
    });
    this.remove(star);
  }

  /** "CHAIN xN" slam for consecutive cascades. */
  async comboSlam(x: number, y: number, chain: number): Promise<void> {
    const label = new Text({
      text: `CHAIN x${chain}`,
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize: Math.min(64, 34 + chain * 5), fill: 0xffd34d,
        letterSpacing: 3,
        stroke: { color: 0x2a0e00, width: 6 },
        dropShadow: { color: 0xff6b00, blur: 16, distance: 0, alpha: 0.95 },
      },
    });
    label.anchor.set(0.5);
    label.position.set(x, y);
    label.rotation = (Math.random() - 0.5) * 0.12;
    this.addChild(label);
    void this.slash(x, y, 220 + chain * 30);
    this.spawnSparks(x, y, 6 + chain * 2, 0.7);
    await tween(700, (t) => {
      label.scale.set(t < 0.16 ? (t / 0.16) * 1.35 : 1.35 - (t - 0.16) * 0.3);
      label.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    });
    this.remove(label);
  }

  /** Wild multiplier merge: badge values fly from the Wilds to the target
   *  and visibly add up before the win pops. */
  async mergeMultipliers(
    sources: { x: number; y: number; label: string }[],
    target: { x: number; y: number },
    finalLabel: string,
  ): Promise<void> {
    const flights = sources.map((source, i) => {
      const chip = new Text({
        text: source.label,
        style: {
          fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
          fontSize: 26, fill: 0xffd34d,
          stroke: { color: 0x2a0e00, width: 4 },
        },
      });
      chip.anchor.set(0.5);
      chip.position.set(source.x, source.y);
      this.addChild(chip);
      const startX = source.x;
      const startY = source.y;
      return tween(340, (t) => {
        chip.position.set(
          startX + (target.x - startX) * t,
          startY + (target.y - startY) * t - Math.sin(t * Math.PI) * 34);
        chip.scale.set(1 - t * 0.35);
        if (Math.random() < 0.4) {
          this.spawnSparks(chip.position.x, chip.position.y, 1, 0.2);
        }
      }).then(() => {
        this.remove(chip);
        void this.starPop(target.x, target.y, 130 + i * 20);
      });
    });
    await Promise.all(flights);
    const total = new Text({
      text: finalLabel,
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize: 42, fill: 0xffe9a8,
        stroke: { color: 0x2a0e00, width: 6 },
        dropShadow: { color: 0xffd34d, blur: 14, distance: 0, alpha: 0.9 },
      },
    });
    total.anchor.set(0.5);
    total.position.set(target.x, target.y);
    this.addChild(total);
    await tween(480, (t) => {
      total.scale.set(t < 0.2 ? (t / 0.2) * 1.3 : 1.3 - (t - 0.2) * 0.25);
      total.alpha = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
    });
    this.remove(total);
  }

  /** A gold ingot tumbling down with physics (big-win coin rain). */
  spawnCoin(x: number, y: number): void {
    const texture = getTexture("gold_ingot");
    if (!texture) {
      this.spawnSparks(x, y, 3, 0.6);
      return;
    }
    const coin = new Sprite(texture);
    coin.anchor.set(0.5);
    coin.position.set(x, y);
    coin.scale.set(0.09 + Math.random() * 0.08);
    this.addChild(coin);
    this.particles.push({
      view: coin,
      vx: (Math.random() - 0.5) * 160,
      vy: 60 + Math.random() * 120,
      gravity: 760,
      life: 0,
      maxLife: 2.4,
      spin: (Math.random() - 0.5) * 6,
      shrink: false,
      alpha0: 1,
    });
  }

  /** Flame burning at a spot for a duration (scatter-sweat spotlight). */
  async flameCandle(x: number, y: number, size: number,
                    durationMs: number): Promise<void> {
    const flame = this.addSprite("flame_wisp", x, y, 0xffffff);
    if (!flame) {
      await this.glowPulse(x, y, size, 0xff5a1f, durationMs);
      return;
    }
    flame.anchor.set(0.5, 1);
    flame.position.set(x, y);
    flame.blendMode = "add";
    await tween(durationMs, (t) => {
      const flicker = 0.9 + Math.sin(t * durationMs / 42) * 0.12;
      flame.scale.set((size / 512) * flicker, (size / 512) * (2 - flicker));
      flame.alpha = (t < 0.15 ? t / 0.15 : t > 0.85 ? (1 - t) / 0.15 : 1) * 0.95;
    });
    this.remove(flame);
  }

  /** Floating win amount text that rises and fades. */
  async winPopup(x: number, y: number, text: string, fontSize = 30): Promise<void> {
    const popup = new Text({
      text,
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize, fill: 0xffd34d, letterSpacing: 1,
        stroke: { color: 0x2a0e00, width: Math.max(3, fontSize * 0.14) },
        dropShadow: { color: 0xff6b00, blur: 10, distance: 0, alpha: 0.85 },
      },
    });
    popup.anchor.set(0.5);
    popup.position.set(x, y);
    this.addChild(popup);
    await tween(820, (t) => {
      popup.position.y = y - t * 46;
      popup.scale.set(t < 0.18 ? 0.4 + (t / 0.18) * 0.75 : 1.15 - (t - 0.18) * 0.1);
      popup.alpha = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
    });
    this.remove(popup);
  }

  /** Fire pillar flare for scatters (landing + anticipation). */
  async scatterFlare(x: number, y: number, size: number): Promise<void> {
    this.spawnSparks(x, y, 8, size * 0.008, -0.28);
    await this.glowPulse(x, y, size * 1.5, 0xff7a1a, 520);
  }

  // ---------------------------------------------------------- particles
  /** Radial spark shower. */
  spawnSparks(x: number, y: number, count: number, speed = 1,
              upBias = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = (0.55 + Math.random() * 0.9) * speed * 340;
      const spark = new Graphics()
        .roundRect(-7, -1.6, 14, 3.2, 1.6)
        .fill({ color: Math.random() < 0.4 ? 0xffd34d : 0xff7a1a });
      spark.position.set(x, y);
      spark.rotation = angle;
      spark.blendMode = "add";
      this.addChild(spark);
      this.particles.push({
        view: spark,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity + upBias * velocity,
        gravity: 640,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.45,
        spin: 0,
        shrink: true,
        alpha0: 1,
      });
    }
  }

  /** Continuous rising embers inside a rectangle (screen-space ambience). */
  setEmberField(rect: { x: number; y: number; w: number; h: number },
                perSecond: number): void {
    this.emberRect = rect;
    this.emberRate = perSecond;
  }

  private spawnEmber(): void {
    if (!this.emberRect) return;
    const { x, y, w, h } = this.emberRect;
    const glowTexture = getTexture("fire_glow");
    let view: Sprite | Graphics;
    if (glowTexture && Math.random() < 0.25) {
      const sprite = new Sprite(glowTexture);
      sprite.anchor.set(0.5);
      sprite.scale.set(0.012 + Math.random() * 0.02);
      view = sprite;
    } else {
      view = new Graphics()
        .circle(0, 0, 1.2 + Math.random() * 2.2)
        .fill({ color: Math.random() < 0.5 ? 0xff9d3d : 0xff6a1a });
    }
    view.position.set(x + Math.random() * w, y + h * (0.7 + Math.random() * 0.3));
    view.alpha = 0.35 + Math.random() * 0.5;
    view.blendMode = "add";
    this.addChild(view);
    this.particles.push({
      view,
      vx: (Math.random() - 0.5) * 26,
      vy: -(26 + Math.random() * 55),
      gravity: -14,
      life: 0,
      maxLife: 2.6 + Math.random() * 2.8,
      spin: 0,
      shrink: false,
      alpha0: view.alpha,
    });
  }

  private update(ticker: Ticker): void {
    const dt = ticker.deltaMS / 1000;
    // ember spawning
    if (this.emberRate > 0 && this.emberRect) {
      this.emberCarry += this.emberRate * dt;
      while (this.emberCarry >= 1) {
        this.emberCarry -= 1;
        this.spawnEmber();
      }
    }
    // particle integration
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.life += dt;
      const t = particle.life / particle.maxLife;
      if (t >= 1) {
        this.remove(particle.view);
        this.particles.splice(i, 1);
        continue;
      }
      particle.vy += particle.gravity * dt;
      particle.view.position.x += particle.vx * dt;
      particle.view.position.y += particle.vy * dt;
      particle.view.alpha = particle.alpha0 * (1 - t * t);
      if (particle.spin) particle.view.rotation += particle.spin * dt;
      if (particle.shrink) particle.view.scale.set(1 - t * 0.6);
    }
  }

  // ------------------------------------------------------------ helpers
  private addSprite(name: string, x: number, y: number,
                    tint: number): Sprite | null {
    const texture: Texture | undefined = getTexture(name);
    if (!texture) return null;
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.position.set(x, y);
    sprite.tint = tint;
    sprite.alpha = 0;
    this.addChild(sprite);
    return sprite;
  }

  private remove(view: Container): void {
    if (view.parent) view.parent.removeChild(view);
    view.destroy({ children: true });
  }
}

/** Screen shake helper: decaying random offsets applied via callback so the
 *  owner (main.ts) keeps authority over the base position. */
export class ScreenShake {
  private amplitude = 0;

  constructor(private apply: (dx: number, dy: number) => void) {
    Ticker.shared.add(this.update, this);
  }

  shake(strength: number): void {
    this.amplitude = Math.min(26, Math.max(this.amplitude, strength));
  }

  private update(ticker: Ticker): void {
    if (this.amplitude <= 0.15) {
      if (this.amplitude !== 0) {
        this.amplitude = 0;
        this.apply(0, 0);
      }
      return;
    }
    this.apply(
      (Math.random() - 0.5) * 2 * this.amplitude,
      (Math.random() - 0.5) * 2 * this.amplitude,
    );
    this.amplitude *= Math.pow(0.0025, ticker.deltaMS / 1000); // fast decay
  }
}

export { delay as fxDelay };
