# SPARK RUSH — ReelForge Gaming

*Every win heats the forge.*

A 6×5 cluster-pays / cascade slot with a persistent-multiplier **Heat Meter**,
built Stake-Engine-first: Python math model in the official Math SDK layout,
book-event-driven PixiJS frontend, RGS wallet adapter, config-driven
everything.

| | |
|---|---|
| Grid | 6×5, cluster pays (5+ connected horizontally/vertically) |
| Mechanics | Cascades → Heat Meter → multiplier Wilds; Forge Free Spins with persistent heat |
| Volatility | High (std dev ≈ 19x bet) |
| RTP (simulated) | **96.25%** at 1,000,000 spins (base 62.95% / free spins 33.30%) |
| Hit frequency | 22.0% (1 in 4.54) |
| Bonus frequency | 1 in 172 spins (base) / 1 in ~87 with Forge Boost |
| Max win | 10,000x total bet (hit ~1 in 1,000,000 in simulation) |

**Game modes** (RGS modes in `index.json`, all simulation-calibrated):

| Mode | Cost | What it does | Measured RTP |
|---|---|---|---|
| `base` | 1.00x | normal spin | 96.25% @1M |
| `ante` | 1.20x | Forge Boost: 1.24x scatter weight ≈ **2x trigger chance** (1 in 87) | ~96.7% @300k |
| `bonus` | 57.00x | Bonus Buy: fair rounds acceptance-resampled until Free Spins trigger | ~96.4% (54.9x mean payout @10k buys) |

Note the power-4 tail effect: doubling scatter *weight* would give ~9x (not
2x) trigger rate — the ante multiplier is deliberately 1.24x to deliver an
honest "double chance".

---

## Repository layout

```
config/            SINGLE SOURCE OF TRUTH — read by math AND frontend
  gameConfig.json      grid, min cluster, max win cap, bets, RTP target
  symbols.json         symbol defs + base/freeSpins × initial/refill weights
  paytable.json        cluster-size pay tiers (multiples of total bet)
  heatMeter.json       cascade index → heat multiplier + visual states
  freeSpins.json       scatter awards, persistent heat, retrigger rules
  mathSimulation.json  sim count, seed, output, reporting
math/              Python math model (Stake Engine Math SDK layout)
  game_config.py       config loader              (≙ SDK game_config.py)
  game_calculations.py cluster/tumble math        (≙ SDK game_calculations.py)
  game_executables.py  cascade sequence           (≙ SDK game_executables.py)
  gamestate.py         run_spin orchestration     (≙ SDK gamestate.py)
  game_events.py       book event builders
  write_data.py        books/lookup/index publish writers
  run.py               simulation entry point
  tests/test_math.py   sanity tests
  library/             generated output (gitignored)
frontend/          TypeScript + PixiJS 8 + Vite
  src/core/            GameState, SpinController, CascadeController,
                       ClusterDetector, WinCalculator, HeatMeterController,
                       FreeSpinsController, MaxWinController
  src/stakeEngine/     StakeEngineAdapter, RgsClient, Request/ResponseTypes
  src/math/            LocalSimulator (demo mode), Rng, SymbolWeights, Paytable
  src/ui/              SlotGrid, SymbolView, HeatMeterView, WinCounterView,
                       SpinButton, FreeSpinsIntro, BigWinView, HelpScreen
  src/assets/          AssetManifest (manifest loader), AssetSlicer (runtime)
tools/sliceAssets.py   asset-sheet → individual PNG pipeline
raw_assets/            drop generated sheets here + cropConfig.json
assets/                sliced game-ready assets + asset_manifest.json
docs/                  help screen text, design notes
```

---

## Quick start

### 1. Play the prototype (demo mode, no backend)

```bash
cd frontend
npm install
npm run dev        # → http://localhost:5173
```

Demo mode uses `LocalSimulator` (a TS mirror of the Python math) with a FUN
wallet. Space bar spins. Without sliced assets the game renders clean
procedural placeholder tiles — fully playable.

**Presentation testing (demo mode only):** `?force=win|bigwin|fs` re-rolls
the local simulator until a matching fair book appears, so you can review
win/celebration/feature presentation quickly. It never alters odds or pays —
it only selects which simulation to present — and it does not exist in RGS
mode, where rounds come exclusively from the server.

### 2. Run the math simulation

```bash
python math/run.py --sims 100000 --stats-only     # fast tuning loop
python math/run.py --sims 1000000                 # full run + publish files
python math/run.py --mode ante --sims 300000      # Forge Boost mode (+ price hint)
python math/run.py --mode bonus --sims 10000      # Bonus Buy mode (+ RTP check)
python math/tests/test_math.py                    # sanity tests
pip install zstandard                             # required for .jsonl.zst books
```

Each mode writes its own books/lookup files and merges itself into
`index.json`; base runs print the suggested Bonus Buy price, ante runs the
suggested cost multiplier.

Outputs land in `math/library/`:

- `books/books_base.jsonl.zst` — game-logic file, one book per line:
  `{"id", "payoutMultiplier", "events": [...]}`
- `lookup_tables/lookUpTable_base.csv` — `sim id, weight, payoutMultiplier`
  (uint64, column 3 must match the books — the RGS hash-verifies this)
- `index.json` — `{"modes": [{"name", "cost", "events", "weights"}]}`
- `stats_base.json` — RTP / hit rate / bonus rate / distribution report

**Reproducibility:** every sim id derives its RNG stream from
`(seed, simId)`, so runs are bit-identical for a given seed and any single
simulation can be replayed in isolation.

### 3. Slice assets

```bash
pip install Pillow
python tools/sliceAssets.py              # exports assets/ + asset_manifest.json
python tools/sliceAssets.py --only spark_wild   # redo one asset
python tools/sliceAssets.py --inspect    # grid overlays → raw_assets/_inspect/
```

Sheets with transparent backgrounds are **auto-detected**: the slicer finds
sprite bounding boxes from the alpha channel (connected components, merged
until the expected count) and assigns them to `cropConfig.json` entries in
reading order — no manual coordinates needed. Manual `x/y/width/height`
entries remain supported for opaque sheets (backgrounds); `punchOut` cuts a
feathered transparent window into a sprite (used for the Play_Grid frame so
the game shows through its interior). The frontend picks up sliced PNGs via
`assets/asset_manifest.json`; anything missing falls back to procedural
placeholders.

---

## Game rules (implemented)

- **Cluster pays:** 5+ identical paying symbols connected horizontally or
  vertically (no diagonals). BFS detection; Wilds substitute for all paying
  symbols; a cluster needs at least one real symbol.
- **Wild conflict rule (documented MVP decision):** when a Wild could join
  clusters of different symbols, resolution is greedy highest-paying-first:
  the best cluster locks and consumes its cells, remaining candidates are
  re-evaluated without them. Deterministic and always
  highest-total-paying under greedy choice.
- **Heat Meter timing:** wins are evaluated at the current heat level →
  winning symbols removed → refill → cascade counter increments → heat moves
  to the next level (x1→x2→x3→x5→x8→x12→x20→x30→x50, clamped) → Wilds that
  just landed are forged with the NEW heat value.
- **Win math (`winMultiplierMode: "wildAdditive"`):** cluster win =
  paytable(symbol, size) × (sum of Wild multipliers in the cluster, or x1 if
  none). Heat itself never multiplies wins directly — it is carried into
  clusters by Wilds. (`heatOnAllWins` is implemented as a config alternative;
  retune weights before using it.)
- **Free Spins:** 4/5/6+ scatters → 10/12/15 spins (scatters accumulate
  across cascades within the triggering spin). Heat NEVER resets during the
  feature; each free spin starts at the persisted level. No retriggers (MVP);
  FS scatter weights are 0.
- **Max win:** the cascade that crosses 10,000x is clipped so the round pays
  exactly 10,000x, a `maxWinReached` event is emitted, and the round
  (including any remaining free spins) ends immediately.

## Book event model

Each round is a **book** replayed by the frontend — the same pattern the
Stake Engine Web SDK uses (`book → bookEvent → handler → view`):

```
reveal → (winInfo → setTotalWin → tumbleBoard → heatLevel)* 
       → [freeSpinTrigger → (updateFreeSpin → reveal → …)* → freeSpinEnd]
       → [maxWinReached] → finalWin
```

Amounts inside books are integers in cents-of-total-bet (`1150` = 11.50x),
identical to the RGS `payoutMultiplier` format. The frontend converts to
currency at presentation time. **The frontend never computes outcomes.**

---

## Math tuning

All levers are in `config/` — nothing is hardcoded:

1. **Hit frequency:** low-symbol weights in `symbols.json` (denser lows =
   more clusters). Current profile: lows ≈ 78% of the initial reel mix.
2. **Base RTP:** paytable values + base-game Wild `refill` weight (each ±4
   weight ≈ ∓0.6pp RTP at current settings).
3. **Free Spins RTP / volatility tail:** FS Wild `refill` weight is the
   steepest lever (~3pp RTP per 10 weight) because persistent heat compounds
   multiplier Wilds. FS low-symbol density lengthens cascade chains and
   climbs the heat ladder faster.
4. **Bonus frequency:** base Scatter `initial` weight (46 ≈ 1 in 172;
   cascade refills add scatter chances via `refill`).
5. **Global scale:** RTP responds almost linearly to a uniform paytable
   multiplier — fix the shape first, then scale pays, then micro-nudge.

**Measure at ≥1,000,000 sims.** This is a heavy-tailed game: at 50k sims the
RTP estimate can be off by several points because 1000x+ features are
undersampled (we measured 88–110% swings on small samples of the same
config). Use `--stats-only` for iteration speed; books are only needed for
publishing.

Tuning history that produced the current numbers is a useful map: flat
placeholder weights → 2.4% RTP; skewed lows → 8%; steep pay tiers ×3.25 →
94%; FS wild density set the FS share; final FS refill 255 → **96.25%**.

---

## What to upload to Stake Engine (ACP)

**Math upload** → select the folder `math/library/publish_files/`. It is
assembled automatically after every non-`--stats-only` run and contains
exactly what the ACP expects, flat, side by side:

```
index.json                 mode manifest (names, costs, file references)
books_base.jsonl.zst       game-logic files, one per mode
books_ante.jsonl.zst
books_bonus.jsonl.zst
lookUpTable_base.csv       weights/payout tables, one per mode
lookUpTable_ante.csv
lookUpTable_bonus.csv
```

Regenerate all three modes before a real submission:

```bash
python math/run.py --mode base  --sims 2000000
python math/run.py --mode ante  --sims 1000000
python math/run.py --mode bonus --sims 20000
```

**Published RTP is set by the lookup-table WEIGHTS, not the raw sample.**
Each run's optimizer ([math/optimizer.py](math/optimizer.py)) reshapes the
weights via exponential tilting so the mode's published RTP lands exactly on
`rtpTarget` (96%) — the same thing the official Rust optimizer does. This is
what makes all three modes report an identical 96.00% (passing the ACP's
**RTP Range** and **Cross-Mode Consistency** checks); with uniform weights
the published RTP is just the raw sample mean, which drifts far off target
on a heavy-tailed game and differs per mode. Costs (`ante` 1.31x, `bonus`
57x) are chosen so each mode's RAW RTP is already ~96%, leaving the
optimizer only a tiny nudge (near-uniform weights, natural distribution
preserved). Run `--no-optimize` to inspect the raw sample. The RGS verifies
every lookup-table payout matches its book — never hand-edit these.

**Frontend upload** → run `cd frontend && npm run build`, then upload the
**contents of `frontend/dist/`**.

> ⚠️ **`index.html` MUST sit at the TOP LEVEL of the upload — not inside a
> sub-folder.** Stake serves the game at
> `…/{gameID}/{version}/index.html`, so if your files land under
> `front/index.html` (a wrapping folder) "Play Game" returns **404 page not
> found**. When the ACP file browser asks for a folder, select the folder
> whose *immediate contents* are `index.html`, `assets/`, `symbols/`, … —
> i.e. select `dist` so its contents map to the version root, **not** a
> parent folder that would prepend its own name.

Correct upload layout (top level of the upload):

```
index.html                 entry point (must be here, at the root)
assets/                    hashed JS bundle
asset_manifest.json        game-art manifest
backgrounds/ effects/ logo/ symbols/ text/ ui/    game art
```

The bundle uses relative URLs (`vite base: "./"`), so once `index.html` is
at the root it resolves everything from the CDN subpath. In RGS mode the
client reads `sessionID`/`rgs_url` from the launch URL — nothing is
hardcoded.

## Stake Engine integration

Built against the official docs — verify current behavior at
[stakeengine.github.io/math-sdk](https://stakeengine.github.io/math-sdk/) before submission.

### Math (porting to the official Math SDK)

The `math/` package mirrors a Math SDK game folder (closest official sample:
`games/0_0_cluster`). To port: create a game folder in the SDK, move the
cluster/tumble/heat logic from `game_calculations.py` / `game_executables.py`
/ `gamestate.py` into the SDK's class hierarchy (`GameState.run_spin()`
override), map `game_events.py` builders onto the SDK's event emitters, and
drive it from the SDK's `run.py` (`make run GAME=spark_rush`). Requires
Python 3.12+. The SDK's Rust **optimizer** can then reshape lookup-table
weights to fine-tune RTP/volatility without re-simulating — our uniform
weights are the unoptimized baseline.

### Frontend

`RgsClient` implements the documented endpoints — `POST /wallet/authenticate`,
`/wallet/balance`, `/wallet/play`, `/wallet/end-round`, `/bet/event` — with
6-decimal integer money (1000000 = 1.00), `sessionID`/`rgs_url`/`lang`/`device`
query params (rgs_url never hardcoded), and `ERR_IS`/`ERR_IPB`/`ERR_GEN`
error codes. `createAdapter()` selects RGS mode automatically when a
`sessionID` param is present; otherwise demo mode.

The official Web SDK is Svelte 5 + PixiJS 8 (pnpm/turbo monorepo). This MVP
uses plain TypeScript + PixiJS with the **same book-event architecture**, so
porting = mapping our `SpinController.handle()` cases into a
`bookEventHandlerMap.ts` in a Web SDK app (start from the `cluster` sample
app). Bet constraints (`minBet`/`maxBet`/`stepBet`, cost multipliers) come
from `/wallet/authenticate` at runtime.

### Still required before submission / approval

- Port math into the official Math SDK and regenerate publish files there;
  run the optimizer; upload `index.json` + books + lookup tables via the
  Stake Engine dashboard (ACP).
- RTP certification run (≥100M sims recommended for a tail this heavy) and
  jurisdiction-specific RTP/feature configuration if required.
- Port frontend into the Web SDK (or validate this client against the RGS
  sandbox), including session resume via `authenticate().round` and
  `/bet/event` progress reporting.
- Real assets (slice via the pipeline), sound, localization (`lang` param),
  and Stake's game-info/help format.
- Stake Engine review: math verification (books/lookup hash check), RG and
  compliance review, max-win behavior check. No math or mechanic changes
  after approval without re-approval.

## Compliance posture (already in the design)

- Outcomes are fully precomputed books; presentation only replays them — no
  adaptive logic, no odds changes per player, no fake near-misses.
- Every displayed win derives from book amounts; bet, win, balance and
  feature state are always visible; min cluster win (1.5x) exceeds the bet,
  so no losses-disguised-as-wins.
- Max win capped and celebrated identically in math and frontend.
- Help screen (ⓘ button) renders rules/paytable **from the same configs the
  math uses**, so displayed rules cannot drift from the model. RTP shown as
  target pending certification. Responsible gaming note included.
- Simulation reports are reproducible (seeded) — `stats_base.json` is the
  PAR-sheet baseline.

## License / originality

All names, mechanics, code and art direction ("Spark Rush", "ReelForge
Gaming", Heat Meter, Forge Free Spins) are original for this project. No
third-party provider assets, logos or trade dress are used or imitated.
#   s p a r k - r u s h  
 