# raw_assets/ — source asset sheets

Put your generated asset sheet PNGs in this folder. They are **never** used
by the game directly — `tools/sliceAssets.py` cuts them into clean,
normalized individual PNGs under `assets/`.

## Workflow

1. Copy your sheets here and update the `source` fields in
   [cropConfig.json](cropConfig.json) to the real filenames.
2. `python tools/sliceAssets.py --inspect`
   → writes labelled 100px-grid overlays to `raw_assets/_inspect/`.
   Open them and read the crop rectangle (x, y, width, height) for each asset.
3. Enter the rectangles in `cropConfig.json`. Entries without a complete
   rectangle are skipped with a `SKIP` warning, so you can fill them in
   incrementally.
4. `python tools/sliceAssets.py` (or `--only flame_gem` for one asset,
   `--dry-run` to validate the config).

## Quality rules enforced by the slicer

- Symbols: background removed (flood-fill keying from the crop border, so
  dark pixels *inside* the art survive), trimmed, centered on a square
  transparent canvas with a uniform margin, resized to 512×512.
- Effects: use `"removeBackground": "black"` — keys all near-black pixels
  (correct for additive glow sprites).
- Backgrounds: exported untouched (`none` + `trim: false`); keep them 16:9.
- Every successful run updates `assets/asset_manifest.json`, which the
  frontend loads at startup. Assets missing from the manifest are rendered
  with built-in procedural placeholders, so the game is playable before any
  slicing is done.

## Checklist of expected sheet content

- Spark Rush logo, ReelForge Gaming logo
- 5 high symbols, 5 low symbols, Spark Wild, Forge Scatter
- Grid frame (separate from background), Heat Meter parts (empty/fill +
  one badge per level: x1 x2 x3 x5 x8 x12 x20 x30 x50)
- Spin button, win counter panel, free spins panel
- BIG WIN / MEGA WIN / FORGE FREE SPINS typography
- Base + free spins backgrounds (16:9)
- Effects: spark burst, fire glow, cascade explosion, multiplier pulse

No text labels under symbols, no sheet captions inside crops.
