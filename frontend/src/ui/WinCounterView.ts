/** Round win display with count-up animation. */

import { Container, Graphics, Text } from "pixi.js";
import { tween } from "../tween";

export class WinCounterView extends Container {
  private amountText: Text;
  private currency = "FUN";
  private displayed = 0;
  private panelWidth: number;

  constructor(width = 240) {
    super();
    this.panelWidth = width;
    const bg = new Graphics()
      .roundRect(0, 0, width, 58, 10)
      .fill({ color: 0x101014 })
      .stroke({ color: 0xffd34d, width: 1.5, alpha: 0.8 });
    this.addChild(bg);

    const label = new Text({
      text: "WIN",
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
        fontSize: 13, fill: 0x8d97a8, letterSpacing: 2,
      },
    });
    label.position.set(12, 8);
    this.addChild(label);

    this.amountText = new Text({
      text: "0.00",
      style: {
        fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
        fontSize: 24, fill: 0xffffff,
      },
    });
    this.amountText.position.set(12, 26);
    this.addChild(this.amountText);
  }

  setCurrency(currency: string): void {
    this.currency = currency;
  }

  setInstant(amount: number): void {
    this.displayed = amount;
    this.render(amount);
  }

  async countTo(amount: number, durationMs = 380): Promise<void> {
    const from = this.displayed;
    this.displayed = amount;
    await tween(durationMs, (t) => this.render(from + (amount - from) * t));
    this.render(amount);
  }

  private render(amount: number): void {
    this.amountText.text = `${amount.toFixed(2)} ${this.currency}`;
    this.amountText.style.fill = amount > 0 ? 0xffd34d : 0xffffff;
    // never overflow the panel
    this.amountText.scale.set(1);
    const maxWidth = this.panelWidth - 24;
    if (this.amountText.width > maxWidth) {
      this.amountText.scale.set(maxWidth / this.amountText.width);
    }
  }
}
