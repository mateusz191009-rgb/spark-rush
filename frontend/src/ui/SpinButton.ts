/** The spin button — big, obvious, disabled while a round plays. */

import { Container, Graphics, Text } from "pixi.js";

export class SpinButton extends Container {
  private circle: Graphics;
  private labelText: Text;
  private enabled = true;

  constructor(radius = 46, private onPress: () => void) {
    super();
    this.circle = new Graphics();
    this.addChild(this.circle);
    this.labelText = new Text({
      text: "SPIN",
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize: radius * 0.42, fill: 0x0a0500, letterSpacing: 1,
      },
    });
    this.labelText.anchor.set(0.5);
    this.addChild(this.labelText);
    this.draw(radius, true);

    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointertap", () => {
      if (this.enabled) this.onPress();
    });
    this.on("pointerover", () => this.enabled && this.scale.set(1.05));
    this.on("pointerout", () => this.scale.set(1));
  }

  private draw(radius: number, enabled: boolean): void {
    this.circle.clear()
      .circle(0, 0, radius)
      .fill({ color: enabled ? 0xff7a1a : 0x3a3a40 })
      .stroke({ color: enabled ? 0xffd34d : 0x555560, width: 3 });
    this.labelText.style.fill = enabled ? 0x0a0500 : 0x77777f;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.cursor = enabled ? "pointer" : "default";
    this.draw(46, enabled);
    if (!enabled) this.scale.set(1);
  }
}
