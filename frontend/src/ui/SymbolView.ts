/** One grid cell symbol. Uses the sliced PNG when available, otherwise a
 *  procedural placeholder tile. Wilds carry their multiplier badge and a
 *  gold shimmer; Scatters breathe with a fire aura so they always draw the
 *  eye. Also provides the white-hot win flash used on cluster hits. */

import { Container, Graphics, Sprite, Text, Ticker } from "pixi.js";
import { getTexture, symbolTextureName } from "../assets/AssetManifest";
import { symbolById } from "../config";
import { tween } from "../tween";
import type { SymbolCell } from "../types";

const TILE_STYLE: Record<string, { fill: number; label: string; labelColor: number }> = {
  H1: { fill: 0x99260a, label: "◆", labelColor: 0xff6b2b },
  H2: { fill: 0x8a6b00, label: "■", labelColor: 0xffd34d },
  H3: { fill: 0x3d4453, label: "⚒", labelColor: 0xd7dde8 },
  H4: { fill: 0x7a1e00, label: "●", labelColor: 0xff9e3d },
  H5: { fill: 0x2b3140, label: "⬢", labelColor: 0x9aa6ba },
  L1: { fill: 0x191920, label: "A", labelColor: 0xff9d3d },
  L2: { fill: 0x191920, label: "K", labelColor: 0xffd166 },
  L3: { fill: 0x191920, label: "Q", labelColor: 0xe8e8f0 },
  L4: { fill: 0x191920, label: "J", labelColor: 0xb7bfd0 },
  L5: { fill: 0x191920, label: "10", labelColor: 0x8d97a8 },
  W: { fill: 0xcc8400, label: "W", labelColor: 0x140a00 },
  S: { fill: 0x2a1105, label: "✹", labelColor: 0xff7a1a },
};

export class SymbolView extends Container {
  cell: SymbolCell = { name: "" };
  private badge: Container | null = null;
  private glow: Graphics;
  private body: Container;
  private aura: Sprite | null = null;
  private auraTime = Math.random() * 1000;
  private hasAura = false;

  constructor(readonly cellSize: number) {
    super();
    this.glow = new Graphics()
      .roundRect(-cellSize / 2, -cellSize / 2, cellSize, cellSize, cellSize * 0.18)
      .fill({ color: 0xff7a1a, alpha: 0.55 });
    this.glow.visible = false;
    this.addChild(this.glow);
    this.body = new Container();
    this.addChild(this.body);
    Ticker.shared.add(this.onTick, this);
  }

  destroy(options?: Parameters<Container["destroy"]>[0]): void {
    Ticker.shared.remove(this.onTick, this);
    super.destroy(options);
  }

  setSymbol(cell: SymbolCell): void {
    this.cell = { ...cell };
    this.body.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (this.badge) {
      this.badge.destroy({ children: true });
      this.badge = null;
    }
    if (this.aura) {
      this.aura.destroy();
      this.aura = null;
    }

    const size = this.cellSize;

    // fire aura tiers: Scatter (dominant) > Wild > premium symbols > lows.
    const isHigh = symbolById.get(cell.name)?.type === "high";
    this.hasAura = cell.name === "W" || cell.name === "S" || isHigh;
    if (this.hasAura) {
      const glowTexture = getTexture("fire_glow");
      if (glowTexture) {
        this.aura = new Sprite(glowTexture);
        this.aura.anchor.set(0.5);
        this.aura.blendMode = "add";
        this.aura.scale.set(
          (size * (cell.name === "S" ? 1.65 : isHigh ? 1.35 : 1.55))
          / glowTexture.width);
        this.aura.alpha = cell.name === "S" ? 0.5 : isHigh ? 0.15 : 0.32;
        this.aura.tint = cell.name === "S" ? 0xff7a1a
          : isHigh ? 0xff8a2a : 0xffd34d;
        this.body.addChild(this.aura);
      }
    }

    const texture = getTexture(symbolTextureName(cell.name));
    if (texture) {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      const symbolScale = cell.name === "S" || cell.name === "W" ? 1.0
        : isHigh ? 0.98 : 0.92;
      sprite.scale.set((size * symbolScale) /
        Math.max(sprite.texture.width, sprite.texture.height));
      this.body.addChild(sprite);
    } else {
      const style = TILE_STYLE[cell.name] ?? TILE_STYLE.L5;
      const pad = size * 0.06;
      const tile = new Graphics()
        .roundRect(-size / 2 + pad, -size / 2 + pad, size - pad * 2, size - pad * 2,
                   size * 0.14)
        .fill({ color: style.fill })
        .stroke({ color: 0x000000, width: 2, alpha: 0.6 });
      this.body.addChild(tile);
      const label = new Text({
        text: style.label,
        style: {
          fontFamily: "Segoe UI, sans-serif",
          fontWeight: "900",
          fontSize: size * (style.label.length > 1 ? 0.34 : 0.44),
          fill: style.labelColor,
        },
      });
      label.anchor.set(0.5);
      this.body.addChild(label);
    }

    if (cell.name === "W" && cell.multiplier && cell.multiplier > 1) {
      this.badge = this.buildBadge(cell.multiplier);
      this.addChild(this.badge);
    }
    const def = symbolById.get(cell.name);
    this.accessibleTitle = def ? def.name : cell.name;
  }

  private onTick(ticker: Ticker): void {
    if (!this.aura) return;
    this.auraTime += ticker.deltaMS;
    const isSpecial = this.cell.name === "S" || this.cell.name === "W";
    const breathe = Math.sin(
      this.auraTime / (this.cell.name === "S" ? 260 : isSpecial ? 420 : 640));
    this.aura.alpha = (this.cell.name === "S" ? 0.5 : isSpecial ? 0.32 : 0.15)
      + breathe * (isSpecial ? 0.16 : 0.06);
    if (this.cell.name === "S") {
      this.body.scale.set(1 + breathe * 0.035);
    }
  }

  private buildBadge(multiplier: number): Container {
    const size = this.cellSize;
    const badge = new Container();
    const bg = new Graphics()
      .roundRect(-size * 0.22, -size * 0.13, size * 0.44, size * 0.26, size * 0.08)
      .fill({ color: 0x050505 })
      .stroke({ color: 0xffd34d, width: 2 });
    const text = new Text({
      text: `x${multiplier}`,
      style: {
        fontFamily: "Segoe UI, sans-serif",
        fontWeight: "900",
        fontSize: size * 0.17,
        fill: 0xffd34d,
      },
    });
    text.anchor.set(0.5);
    badge.addChild(bg, text);
    badge.position.set(0, -size * 0.34);
    return badge;
  }

  setHighlight(on: boolean): void {
    this.glow.visible = on;
  }

  get isWild(): boolean {
    return this.cell.name === "W";
  }

  get isScatter(): boolean {
    return this.cell.name === "S";
  }

  /** Quick white-hot punch used the instant a cluster is confirmed. */
  async flashWin(): Promise<void> {
    const size = this.cellSize;
    const flash = new Graphics()
      .roundRect(-size / 2, -size / 2, size, size, size * 0.16)
      .fill({ color: 0xffe9c2 });
    flash.blendMode = "add";
    flash.alpha = 0;
    this.addChild(flash);
    await tween(150, (t) => {
      flash.alpha = t < 0.4 ? t / 0.4 * 0.85 : 0.85 * (1 - (t - 0.4) / 0.6);
      this.scale.set(1 + Math.sin(t * Math.PI) * 0.12);
    });
    this.removeChild(flash);
    flash.destroy();
    this.scale.set(1);
  }
}
