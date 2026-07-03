/** Generates the help / paytable screen content from the SAME config files
 *  the math uses, so displayed rules can never drift from the model. */

import {
  freeSpinsConfig, gameConfig, heatMeterConfig, paytableConfig, symbolById,
} from "../config";

export function mountHelpScreen(): void {
  const overlay = document.getElementById("help-overlay")!;
  const content = document.getElementById("help-content")!;
  const closeButton = document.getElementById("help-close")!;
  content.innerHTML = buildHtml();
  closeButton.addEventListener("click", () => overlay.classList.remove("open"));
}

export function openHelpScreen(): void {
  document.getElementById("help-overlay")!.classList.add("open");
}

function buildHtml(): string {
  const payRows = paytableConfig.pays
    .map((entry) => {
      const name = symbolById.get(entry.symbolId)?.name ?? entry.symbolId;
      const cells = entry.tiers
        .map((t) => `<td>${t.payX.toFixed(2)}x</td>`)
        .join("");
      return `<tr><td style="text-align:left">${name}</td>${cells}</tr>`;
    })
    .join("");

  const tierHeader = paytableConfig.pays[0].tiers
    .map((t) => `<th>${t.minSize}${t.maxSize >= 30 ? "+" : `–${t.maxSize}`}</th>`)
    .join("");

  const heatRow = heatMeterConfig.levels
    .map((l) => `<td>x${l.multiplier}</td>`)
    .join("");
  const heatHeader = heatMeterConfig.levels
    .map((l, i, arr) =>
      `<th>${i === arr.length - 1 ? `${l.cascadeIndex}+` : l.cascadeIndex}</th>`)
    .join("");

  const fsRows = freeSpinsConfig.awards
    .map((a, i, arr) =>
      `<tr><td>${a.scatterCount}${i === arr.length - 1 ? "+" : ""} Scatters</td>` +
      `<td>${a.spinsAwarded} Free Spins</td></tr>`)
    .join("");

  return `
    <h1>SPARK RUSH</h1>
    <p><em>Every win heats the forge.</em> — ReelForge Gaming</p>

    <h2>How it works</h2>
    <ul>
      <li>6×5 grid, <b>cluster pays</b>: 5 or more identical symbols connected
          <b>horizontally or vertically</b> win. Diagonals do not count.</li>
      <li>Winning symbols explode and new symbols <b>cascade</b> in from above.
          Cascades continue while new wins keep forming.</li>
      <li>Payouts are multiples of the total bet.</li>
    </ul>

    <h2>Heat Meter</h2>
    <p>Each cascade heats the forge one level:</p>
    <table><tr><th style="text-align:left">Cascade</th>${heatHeader}</tr>
    <tr><td style="text-align:left">Heat</td>${heatRow}</tr></table>
    <p><b>Spark Wilds</b> that land during a cascade are forged with the
    current Heat value (e.g. an x8 Wild). Wilds substitute for all paying
    symbols. When Wilds are part of a winning cluster, their values are
    <b>added together</b> and multiply the cluster win (x5 Wild + x8 Wild =
    x13). Clusters without a Wild pay x1. In the base game the Heat Meter
    resets when the spin ends.</p>

    <h2>Forge Free Spins</h2>
    <table>${fsRows}</table>
    <p>During Free Spins the Heat Meter <b>never resets</b> — every cascade
    in the feature pushes it higher, and every new Wild is forged at the
    current heat. Scatters only appear in the base game (no retriggers).</p>

    <h2>Paytable</h2>
    <table>
      <tr><th style="text-align:left">Symbol / cluster size</th>${tierHeader}</tr>
      ${payRows}
    </table>

    <h2>Buy Bonus</h2>
    <p>Buys a round that is guaranteed to trigger Forge Free Spins for
    <b>${(freeSpinsConfig as unknown as { buyFeature: { costX: number } })
      .buyFeature.costX.toFixed(0)}x</b> the bet. Bought rounds use exactly
    the same math as natural triggers — only rounds are selected, never
    altered.</p>

    <h2>Forge Boost</h2>
    <p>Increases the spin cost to
    <b>${(gameConfig as unknown as { anteBet: { costMultiplier: number } })
      .anteBet.costMultiplier.toFixed(2)}x</b> the bet and roughly
    <b>doubles the chance</b> of triggering Forge Free Spins (more Forge
    Scatters land in the base game).</p>

    <h2>Max win</h2>
    <p>Total win per paid round (including Free Spins) is capped at
    <b>${gameConfig.maxWinCapX.toLocaleString()}x</b> the total bet. When the
    cap is reached the round ends immediately and the max win is awarded.</p>

    <h2>RTP</h2>
    <p>Theoretical return to player: <b>${(gameConfig.rtpTarget * 100).toFixed(2)}%</b>
    (final certified value may differ slightly per published math version).
    High volatility.</p>

    <h2>Responsible gaming</h2>
    <p>Spark Rush is a game of chance. Results are determined by a certified
    random process before any animation plays; no skill, timing, or previous
    result influences the outcome. Set limits, play with money you can afford
    to lose, and take breaks. If gambling stops being fun, seek help — e.g.
    <b>begambleaware.org</b>. Malfunction voids all pays and plays.</p>
  `;
}
