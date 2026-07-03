/** BIG WIN / MEGA WIN / MAX WIN celebration: gold flash, shockwave, the
 *  provided win typography, numeric count-up and continuous spark
 *  fountains. Tap to skip the count-up. Thresholds in multiples of bet. */

import { Container, Graphics, Sprite, Text } from "pixi.js";
import { getTexture } from "../assets/AssetManifest";
import { sfx } from "../audio/SoundEngine";
import { gameConfig } from "../config";
import { delay, easeOutBack, tween } from "../tween";
import { EffectsLayer } from "./EffectsLayer";

const BIG_WIN_X = 15;
const MEGA_WIN_X = 50;

export type WinTier = "big" | "mega" | "max" | null;

export function winTier(winX: number, maxWinReached: boolean): WinTier {
  if (maxWinReached) return "max";
  if (winX >= MEGA_WIN_X) return "mega";
  if (winX >= BIG_WIN_X) return "big";
  return null;
}

export class BigWinView extends Container {
  constructor(private screenWidth: number, private screenHeight: number) {
    super();
    this.visible = false;
    this.eventMode = "static";
  }

  async show(tier: Exclude<WinTier, null>, amount: number,
             currency: string): Promise<void> {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    const centerX = this.screenWidth / 2;
    const centerY = this.screenHeight / 2;

    const dim = new Graphics()
      .rect(0, 0, this.screenWidth, this.screenHeight)
      .fill({ color: 0x000000, alpha: 0.85 });
    this.addChild(dim);

    const fx = new EffectsLayer();
    this.addChild(fx);

    // gold flash frame
    const flash = new Graphics()
      .rect(0, 0, this.screenWidth, this.screenHeight)
      .fill({ color: 0xffc766 });
    flash.blendMode = "add";
    flash.alpha = 0;
    this.addChild(flash);

    const panel = new Container();

    // headline: provided typography (mega art doubles for max win)
    const textureName = tier === "big" ? "big_win" : "mega_win";
    const headlineTexture = getTexture(textureName);
    let headlineBottom = -20;
    if (headlineTexture) {
      const headline = new Sprite(headlineTexture);
      headline.anchor.set(0.5);
      const scale = Math.min(1, (this.screenWidth * 0.56) / headlineTexture.width);
      headline.scale.set(scale);
      headline.position.set(0, -70);
      panel.addChild(headline);
      headlineBottom = -70 + (headlineTexture.height * scale) / 2;
    } else {
      const headline = new Text({
        text: tier === "big" ? "BIG WIN" : "MEGA WIN",
        style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
                 fontSize: 64, fill: 0xffd34d, letterSpacing: 6 },
      });
      headline.anchor.set(0.5);
      headline.position.set(0, -70);
      panel.addChild(headline);
      headlineBottom = -30;
    }

    if (tier === "max") {
      const maxLabel = new Text({
        text: `MAX WIN — ${gameConfig.maxWinCapX.toLocaleString()}x`,
        style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
                 fontSize: 30, fill: 0xffffff, letterSpacing: 4 },
      });
      maxLabel.anchor.set(0.5);
      maxLabel.position.set(0, headlineBottom + 30);
      panel.addChild(maxLabel);
      headlineBottom += 40;
    }

    const amountText = new Text({
      text: `0.00 ${currency}`,
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize: 46, fill: 0xffffff,
        dropShadow: { color: 0xff7a1a, blur: 16, distance: 0, alpha: 0.9 },
      },
    });
    amountText.anchor.set(0.5);
    amountText.position.set(0, headlineBottom + 66);
    panel.addChild(amountText);

    panel.position.set(centerX, centerY);
    this.addChild(panel);
    this.visible = true;

    // entrance: flash + shockwave + slam
    sfx.bigWin(tier);
    void tween(500, (t) => (flash.alpha = 0.55 * (1 - t)));
    void fx.shockwave(centerX, centerY, this.screenWidth * 0.3, 0xffd34d);
    fx.spawnSparks(centerX, centerY, 26, 1.4);
    panel.scale.set(0.3);
    await tween(340, (t) => panel.scale.set(0.3 + 0.7 * t), easeOutBack);

    // count-up with spark fountains; tap skips to full amount
    let skipped = false;
    this.once("pointertap", () => (skipped = true));
    const countMs = tier === "big" ? 1300 : 2000;
    const start = performance.now();
    while (!skipped) {
      const t = Math.min(1, (performance.now() - start) / countMs);
      amountText.text = `${(amount * t * t).toFixed(2)} ${currency}`;
      sfx.coinCount();
      if (Math.random() < 0.3) {
        fx.spawnSparks(
          centerX + (Math.random() - 0.5) * this.screenWidth * 0.42,
          centerY + 90 + Math.random() * 40, 6, 0.9, -0.55);
      }
      if (Math.random() < 0.08) {
        void fx.starPop(
          centerX + (Math.random() - 0.5) * this.screenWidth * 0.5,
          centerY + (Math.random() - 0.5) * 260, 200 + Math.random() * 160);
      }
      // gold rain, heavier on bigger tiers
      if (Math.random() < (tier === "big" ? 0.25 : 0.5)) {
        fx.spawnCoin(Math.random() * this.screenWidth, -50);
      }
      if (t >= 1) break;
      await delay(16);
    }
    amountText.text = `${amount.toFixed(2)} ${currency}`;
    void tween(220, (t) => {
      amountText.scale.set(1 + Math.sin(t * Math.PI) * 0.22);
    });
    void fx.glowPulse(centerX, centerY + 40, 560, 0xffb347, 600);

    await Promise.race([
      delay(tier === "max" ? 3200 : 1900),
      new Promise<void>((resolve) => this.once("pointertap", () => resolve())),
    ]);
    await tween(200, (t) => (this.alpha = 1 - t));
    this.visible = false;
    this.alpha = 1;
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  resize(width: number, height: number): void {
    this.screenWidth = width;
    this.screenHeight = height;
  }
}
