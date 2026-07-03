/** The Heat Meter — the full Heat_Bar asset driven by book events.
 *
 *  The art contains the lava tube and all level badges (x1…x50). State is
 *  expressed by: a dark "cold" overlay covering the tube above the current
 *  level, a pulsing additive glow on the active badge, and spark bursts on
 *  every level-up. Badge positions were measured from the sliced texture
 *  (normalized y, index 0 = x1 at the bottom … 8 = x50 at the top). */

import { Container, Graphics, Sprite, Text, Ticker } from "pixi.js";
import { getTexture } from "../assets/AssetManifest";
import { HEAT_LEVELS, heatLevelInfo } from "../config";
import { tween } from "../tween";
import type { EffectsLayer } from "./EffectsLayer";

/** normalized y of badge centers in heat_meter_full.png, index = level */
const BADGE_Y = [0.8512, 0.7692, 0.6898, 0.6104, 0.5271, 0.4464,
                 0.3618, 0.2791, 0.1938];
const BADGE_X = 0.789;
const TUBE_X0 = 0.20;
const TUBE_X1 = 0.62;
const TUBE_TOP = 0.155;

export class HeatMeterView extends Container {
  private coldOverlay: Graphics | null = null;
  private badgeDim: Graphics | null = null;
  private badgeGlow: Sprite | null = null;
  private fallbackText: Text | null = null;
  private currentLevel = 0;
  private pulseTime = 0;
  private intensity = 0;
  private barWidth = 0;
  private fx: EffectsLayer | null = null;
  private onImpact?: (intensity: number) => void;

  constructor(readonly meterHeight: number) {
    super();
    const texture = getTexture("heat_meter_full");
    if (texture) {
      const bar = new Sprite(texture);
      const scale = meterHeight / texture.height;
      bar.scale.set(scale);
      this.barWidth = texture.width * scale;
      this.addChild(bar);

      this.coldOverlay = new Graphics();
      this.addChild(this.coldOverlay);
      this.badgeDim = new Graphics();
      this.addChild(this.badgeDim);

      const glowTexture = getTexture("fire_glow");
      if (glowTexture) {
        this.badgeGlow = new Sprite(glowTexture);
        this.badgeGlow.anchor.set(0.5);
        this.badgeGlow.blendMode = "add";
        this.badgeGlow.scale.set((this.barWidth * 0.62) / glowTexture.width);
        this.addChild(this.badgeGlow);
      }
    } else {
      // minimal procedural fallback
      this.barWidth = 90;
      const bar = new Graphics()
        .roundRect(0, 0, 70, meterHeight, 12)
        .fill({ color: 0x17171d })
        .stroke({ color: 0xff7a1a, width: 2 });
      this.addChild(bar);
      this.fallbackText = new Text({
        text: "x1",
        style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
                 fontSize: 26, fill: 0xffffff },
      });
      this.fallbackText.anchor.set(0.5);
      this.fallbackText.position.set(35, meterHeight / 2);
      this.addChild(this.fallbackText);
    }
    this.applyLevel(0);
    Ticker.shared.add(this.onTick, this);
  }

  attachEffects(effects: EffectsLayer,
                onImpact?: (intensity: number) => void): void {
    this.fx = effects;
    this.onImpact = onImpact;
  }

  get meterPixelWidth(): number {
    return this.barWidth;
  }

  private badgePos(level: number): { x: number; y: number } {
    return {
      x: this.barWidth * BADGE_X,
      y: this.meterHeight * BADGE_Y[Math.min(level, BADGE_Y.length - 1)],
    };
  }

  private applyLevel(level: number): void {
    this.currentLevel = Math.min(level, HEAT_LEVELS.length - 1);
    const info = heatLevelInfo(level);
    this.intensity = info.animationIntensity;

    if (this.coldOverlay) {
      const badge = this.badgePos(this.currentLevel);
      const top = this.meterHeight * TUBE_TOP;
      const bottom = Math.max(top, badge.y - this.meterHeight * 0.028);
      this.coldOverlay.clear();
      if (bottom > top + 2) {
        this.coldOverlay
          .roundRect(this.barWidth * TUBE_X0, top,
                     this.barWidth * (TUBE_X1 - TUBE_X0), bottom - top, 8)
          .fill({ color: 0x0a0507, alpha: 0.72 });
      }
    }
    if (this.badgeDim) {
      // badges above the current level go dark so the lit ladder always
      // matches the actual heat state
      this.badgeDim.clear();
      const halfW = this.barWidth * 0.165;
      const halfH = this.meterHeight * 0.031;
      for (let i = this.currentLevel + 1; i < BADGE_Y.length; i++) {
        const pos = this.badgePos(i);
        this.badgeDim
          .roundRect(pos.x - halfW, pos.y - halfH, halfW * 2, halfH * 2, 7)
          .fill({ color: 0x08050a, alpha: 0.66 });
      }
    }
    if (this.badgeGlow) {
      const badge = this.badgePos(this.currentLevel);
      this.badgeGlow.position.set(badge.x, badge.y);
      this.badgeGlow.alpha = 0.25 + this.intensity * 0.5;
    }
    if (this.fallbackText) {
      this.fallbackText.text = `x${info.multiplier}`;
      this.fallbackText.style.fill = info.multiplier >= 8 ? 0xffd34d : 0xffffff;
    }
  }

  setLevel(cascadeIndex: number): void {
    const rising = cascadeIndex > this.currentLevel;
    this.applyLevel(cascadeIndex);
    if (!rising) return;

    const multiplier = heatLevelInfo(cascadeIndex).multiplier;
    const badge = this.badgePos(this.currentLevel);
    if (this.fx) {
      const local = this.fx.toLocal(this.toGlobal({ x: badge.x, y: badge.y }));
      void this.fx.glowPulse(local.x, local.y, this.barWidth * 1.5,
                             0xffd34d, 380);
      this.fx.spawnSparks(local.x, local.y, 9, 0.55);

      // the forge ROARS at high heat
      if (multiplier >= 12) {
        const base = this.fx.toLocal(this.toGlobal(
          { x: this.barWidth * 0.42, y: this.meterHeight * 0.92 }));
        void this.fx.eruption(base.x, base.y, this.barWidth * 2.6);
        void this.fx.shockwave(local.x, local.y, this.barWidth * 1.4);
        this.onImpact?.(multiplier >= 30 ? 10 : 6);
      }
      if (multiplier >= 30) {
        const mid = this.fx.toLocal(this.toGlobal(
          { x: this.barWidth * 0.45, y: this.meterHeight * 0.5 }));
        void this.fx.starPop(mid.x, mid.y, this.barWidth * 2.2);
      }
      if (multiplier >= 50) {
        // MAX HEAT — full eruption stack + popup
        const center = this.fx.toLocal(this.toGlobal(
          { x: this.barWidth * 0.45, y: this.meterHeight * 0.45 }));
        void this.fx.shockwave(center.x, center.y, this.barWidth * 3.2, 0xffd34d);
        void this.fx.eruption(center.x, center.y + this.meterHeight * 0.4,
                              this.barWidth * 4);
        void this.fx.winPopup(center.x, center.y - this.meterHeight * 0.18,
                              "MAX HEAT x50", 34);
        this.fx.spawnSparks(center.x, center.y, 30, 1.3);
        this.onImpact?.(16);
      }
    }
    if (this.badgeGlow) {
      void tween(300, (t) => {
        this.badgeGlow!.scale.set(
          ((this.barWidth * 0.62) / this.badgeGlow!.texture.width) *
          (1 + Math.sin(t * Math.PI) * 0.5));
      });
    }
  }

  reset(): void {
    this.applyLevel(0);
  }

  private onTick(ticker: Ticker): void {
    if (!this.badgeGlow) return;
    this.pulseTime += ticker.deltaMS;
    const pulse = 0.25 + this.intensity * 0.5 +
      Math.sin(this.pulseTime / (240 - this.intensity * 120)) *
      (0.12 + this.intensity * 0.3);
    this.badgeGlow.alpha = Math.max(0.15, pulse);
  }

  destroy(options?: Parameters<Container["destroy"]>[0]): void {
    Ticker.shared.remove(this.onTick, this);
    super.destroy(options);
  }
}
