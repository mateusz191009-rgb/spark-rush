/** "FORGE FREE SPINS" intro / outro overlay — uses the provided typography,
 *  ignites with a shockwave, ember burst and pulsing glow. */

import { Container, Graphics, Sprite, Text } from "pixi.js";
import { getTexture } from "../assets/AssetManifest";
import { delay, easeOutBack, tween } from "../tween";
import { EffectsLayer } from "./EffectsLayer";

export class FreeSpinsIntro extends Container {
  constructor(private screenWidth: number, private screenHeight: number) {
    super();
    this.visible = false;
    this.eventMode = "static"; // swallow clicks while visible
  }

  async showIntro(scatterCount: number, spins: number): Promise<void> {
    await this.show(true, `${scatterCount} SCATTERS — ${spins} FREE SPINS`,
      "The forge stays hot. Heat never resets.");
  }

  async showOutro(totalWinText: string): Promise<void> {
    await this.show(false, `FEATURE WIN  ${totalWinText}`, "");
  }

  private async show(intro: boolean, subtitle: string, hint: string): Promise<void> {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    const centerX = this.screenWidth / 2;
    const centerY = this.screenHeight / 2;

    const dim = new Graphics()
      .rect(0, 0, this.screenWidth, this.screenHeight)
      .fill({ color: 0x000000, alpha: 0.84 });
    this.addChild(dim);

    const fx = new EffectsLayer();
    this.addChild(fx);

    const panel = new Container();
    const headlineTexture = getTexture("forge_free_spins");
    if (headlineTexture) {
      const glow = getTexture("fire_glow");
      if (glow) {
        const halo = new Sprite(glow);
        halo.anchor.set(0.5);
        halo.blendMode = "add";
        halo.scale.set(1.7);
        halo.alpha = 0.55;
        halo.position.set(0, -40);
        panel.addChild(halo);
      }
      const headline = new Sprite(headlineTexture);
      headline.anchor.set(0.5);
      headline.scale.set(Math.min(1, (this.screenWidth * 0.5) / headlineTexture.width));
      headline.position.set(0, -50);
      panel.addChild(headline);
    } else {
      const headline = new Text({
        text: "FORGE FREE SPINS",
        style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
                 fontSize: 48, fill: 0xff7a1a, letterSpacing: 5 },
      });
      headline.anchor.set(0.5);
      headline.position.set(0, -50);
      panel.addChild(headline);
    }

    const subtitleText = new Text({
      text: subtitle,
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
               fontSize: 27, fill: 0xffffff, letterSpacing: 2, align: "center" },
    });
    subtitleText.anchor.set(0.5);
    subtitleText.position.set(0, 74);
    panel.addChild(subtitleText);

    if (hint) {
      const hintText = new Text({
        text: hint,
        style: { fontFamily: "Segoe UI, sans-serif", fontSize: 17,
                 fill: 0xffd34d, align: "center" },
      });
      hintText.anchor.set(0.5);
      hintText.position.set(0, 116);
      panel.addChild(hintText);
    }

    panel.position.set(centerX, centerY);
    this.addChild(panel);
    this.visible = true;

    // ignition: shockwave + fire geyser + sparks
    void fx.shockwave(centerX, centerY, this.screenWidth * 0.28,
                      intro ? 0xff7a1a : 0xffd34d);
    if (intro) {
      void fx.eruption(centerX, this.screenHeight * 0.86, 380);
      void fx.starPop(centerX, centerY - 60, 420);
    }
    fx.spawnSparks(centerX, centerY - 40, intro ? 30 : 18, 1.3);
    panel.scale.set(0.5);
    panel.alpha = 0;
    await tween(300, (t) => {
      panel.scale.set(0.5 + 0.5 * t);
      panel.alpha = t;
    }, easeOutBack);
    if (intro) {
      void tween(900, (t) => {
        panel.scale.set(1 + Math.sin(t * Math.PI * 2) * 0.02);
      });
    }

    await Promise.race([
      delay(intro ? 2400 : 2100),
      new Promise<void>((resolve) => this.once("pointertap", () => resolve())),
    ]);

    await tween(190, (t) => (this.alpha = 1 - t));
    this.visible = false;
    this.alpha = 1;
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  resize(width: number, height: number): void {
    this.screenWidth = width;
    this.screenHeight = height;
  }
}
