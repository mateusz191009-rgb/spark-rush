# Spark Rush — Help / Paytable text

This is the canonical rules text. In the game it is generated live from the
config files by `frontend/src/ui/HelpScreen.ts` (ⓘ button), so numbers below
always match `config/`. This copy is for review, translation and the Stake
game-info page.

---

## SPARK RUSH
*Every win heats the forge.* — ReelForge Gaming

### How to win
- The game is played on a **6×5 grid** with **cluster pays**.
- **5 or more identical symbols** connected **horizontally or vertically**
  form a winning cluster. Diagonal connections do not count.
- Winning payouts are multiples of the **total bet**.
- Winning symbols explode; remaining symbols fall and new symbols **cascade**
  in from above. Cascades continue while new wins keep forming.

### Heat Meter
Every cascade in a spin heats the forge one level:

| Cascade | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8+ |
|---|---|---|---|---|---|---|---|---|---|
| Heat | x1 | x2 | x3 | x5 | x8 | x12 | x20 | x30 | x50 |

- **Spark Wilds** that land during a cascade are forged with the **current
  Heat value** (e.g. an x8 Wild).
- Wilds substitute for all paying symbols (not for Scatter).
- When Wilds are part of a winning cluster, their values are **added
  together** and multiply the cluster win: x5 Wild + x8 Wild = x13.
- A winning cluster without a Wild pays x1.
- In the base game the Heat Meter resets to x1 when the spin ends.

### Forge Free Spins
- **4, 5, or 6+ Forge Scatters** anywhere (including scatters that land
  during cascades of the same spin) award **10, 12, or 15 Free Spins**.
- During Free Spins the Heat Meter is **persistent**: it never resets
  between spins — every cascade in the feature pushes it higher, and every
  new Wild is forged at the current heat.
- Free Spins cannot be retriggered.

### Buy Bonus
Buys a round guaranteed to trigger Forge Free Spins for **57x** the bet.
Bought rounds use exactly the same mathematics as natural triggers — rounds
are only selected, never altered.

### Forge Boost
Increases the spin cost to **1.20x** the bet and roughly **doubles the
chance** of triggering Forge Free Spins (more Forge Scatters land in the
base game).

### Max win
The total win of one paid round, including Free Spins, is capped at
**10,000x** the total bet. When the cap is reached, the win is awarded
immediately and the round (including remaining free spins) ends.

### Paytable
(multiples of total bet — generated from config/paytable.json)

| Symbol | 5–6 | 7–8 | 9–10 | 11–12 | 13+ |
|---|---|---|---|---|---|
| Flame Gem | 5.00x | 12.00x | 30.00x | 100.00x | 300.00x |
| Gold Ingot | 4.00x | 10.00x | 25.00x | 75.00x | 250.00x |
| Hammer | 3.50x | 8.00x | 20.00x | 60.00x | 200.00x |
| Molten Core | 3.00x | 7.00x | 17.00x | 50.00x | 150.00x |
| Anvil Emblem | 2.50x | 6.00x | 15.00x | 40.00x | 125.00x |
| A / K / Q / J / 10 | 1.50x | 4.00x | 10.00x | 20.00x | 85.00x |

### RTP
Theoretical return to player: **96.25%** (simulated at 1,000,000 rounds;
final certified value may differ per published math version).
Volatility: **high**.

### Responsible gaming
Spark Rush is a game of chance. Results are determined by a certified random
process before any animation plays; no skill, timing, or previous result
influences the outcome. Set deposit and loss limits, play only with money
you can afford to lose, and take regular breaks. If gambling stops being
fun, seek help — e.g. begambleaware.org. Malfunction voids all pays and
plays.
