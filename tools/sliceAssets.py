"""Spark Rush asset slicer.

Cuts individual game assets out of generated asset sheets in raw_assets/,
cleans them up and exports normalized PNGs into assets/, then writes
assets/asset_manifest.json for the frontend loader.

Usage:
    pip install Pillow
    python tools/sliceAssets.py --inspect          # grid overlays to find coords
    python tools/sliceAssets.py --dry-run          # validate cropConfig.json
    python tools/sliceAssets.py                    # slice everything
    python tools/sliceAssets.py --only flame_gem   # slice one entry

Workflow:
  1. Drop your asset sheet PNGs into raw_assets/.
  2. Run --inspect: for every sheet referenced in cropConfig.json a copy with
     a labelled 100px grid is written to raw_assets/_inspect/. Read the crop
     rectangles off the grid.
  3. Fill in x / y / width / height for each entry in raw_assets/cropConfig.json.
  4. Run the slicer. Symbols are cropped, background-cleaned, trimmed,
     centered on a square transparent canvas and resized to targetSize.

Per-entry cropConfig options:
  source        sheet filename inside raw_assets/
  x,y,width,height   crop rectangle in sheet pixels
  output        path relative to repo root
  targetSize    output canvas (square) in px; 0/absent = keep crop size
  removeBackground   "none" | "flood" | "black"
        flood: flood-fills from the crop edges, keying out everything
               connected to the border that matches the border color
               (tolerance) — safe for symbols with dark interiors.
        black: keys out ALL near-black pixels (only for glow/effect sprites).
  tolerance     color distance for keying (default 48)
  trim          trim transparent margins before centering (default true)
  square        pad to square before resize (default true for symbols)
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import deque

try:
    from PIL import Image, ImageDraw
except ImportError:
    print("Pillow is required:  pip install Pillow")
    sys.exit(1)

REPO_ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW_DIR = os.path.join(REPO_ROOT, "raw_assets")
CROP_CONFIG = os.path.join(RAW_DIR, "cropConfig.json")
MANIFEST_PATH = os.path.join(REPO_ROOT, "assets", "asset_manifest.json")


# ----------------------------------------------------------------- helpers
def color_dist_sq(a, b) -> int:
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2


def remove_bg_flood(img: Image.Image, tolerance: int) -> Image.Image:
    """Key out the background by flood-filling from every border pixel that
    matches the dominant border color. Interior pixels of the same color
    survive unless connected to the border."""
    img = img.convert("RGBA")
    width, height = img.size
    px = img.load()

    # Dominant border color = most common color among the edge pixels.
    from collections import Counter
    edge = []
    for x in range(width):
        edge.append(px[x, 0][:3])
        edge.append(px[x, height - 1][:3])
    for y in range(height):
        edge.append(px[0, y][:3])
        edge.append(px[width - 1, y][:3])
    bg = Counter(edge).most_common(1)[0][0]

    tol_sq = tolerance * tolerance
    seen = bytearray(width * height)
    queue = deque()
    for x in range(width):
        for y in (0, height - 1):
            if color_dist_sq(px[x, y][:3], bg) <= tol_sq:
                queue.append((x, y))
                seen[y * width + x] = 1
    for y in range(height):
        for x in (0, width - 1):
            if not seen[y * width + x] and color_dist_sq(px[x, y][:3], bg) <= tol_sq:
                queue.append((x, y))
                seen[y * width + x] = 1

    while queue:
        x, y = queue.popleft()
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < width and 0 <= ny < height and not seen[ny * width + nx]:
                if color_dist_sq(px[nx, ny][:3], bg) <= tol_sq:
                    seen[ny * width + nx] = 1
                    queue.append((nx, ny))
    return img


def remove_bg_black(img: Image.Image, tolerance: int) -> Image.Image:
    """Alpha out ALL near-black pixels. Use only for additive glow/effect
    sprites where black == empty."""
    img = img.convert("RGBA")
    px = img.load()
    width, height = img.size
    tol_sq = tolerance * tolerance
    for y in range(height):
        for x in range(width):
            r, g, b, a = px[x, y]
            if color_dist_sq((r, g, b), (0, 0, 0)) <= tol_sq:
                px[x, y] = (r, g, b, 0)
    return img


def trim_transparent(img: Image.Image) -> Image.Image:
    bbox = img.getchannel("A").getbbox()
    return img.crop(bbox) if bbox else img


def alpha_centroid(img: Image.Image, threshold: int = 128) -> tuple[float, float]:
    """Center of mass of the solid (high-alpha) pixels. Flame wisps and
    glow halos barely register, so this finds the VISUAL center of the art
    rather than the bounding-box center."""
    small = img.resize((max(1, img.width // 4), max(1, img.height // 4)))
    px = small.load()
    total = 0.0
    sum_x = 0.0
    sum_y = 0.0
    for y in range(small.height):
        for x in range(small.width):
            a = px[x, y][3]
            if a >= threshold:
                weight = a
                total += weight
                sum_x += x * weight
                sum_y += y * weight
    if total == 0:
        return img.width / 2, img.height / 2
    return sum_x / total * 4 + 2, sum_y / total * 4 + 2


def center_square(img: Image.Image, pad_ratio: float = 0.08) -> Image.Image:
    """Center the sprite on a square transparent canvas. The sprite is
    placed so its ALPHA CENTROID (not its bounding box) sits at the canvas
    center — one-sided flame tails no longer push the core off-center."""
    side = int(max(img.size) * (1 + pad_ratio * 2))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    cx, cy = alpha_centroid(img)
    offset_x = round(side / 2 - cx)
    offset_y = round(side / 2 - cy)
    # clamp so the sprite never leaves the canvas
    offset_x = max(0, min(side - img.width, offset_x))
    offset_y = max(0, min(side - img.height, offset_y))
    canvas.paste(img, (offset_x, offset_y), img)
    return canvas


# ------------------------------------------------------- auto detection
def detect_boxes(img: Image.Image, expected: int,
                 downsample: int = 4, min_area_px: int = 24) -> list[tuple]:
    """Find `expected` sprite bounding boxes on a transparent sheet via
    connected components on the alpha channel (downsampled for speed),
    merging the closest boxes until the expected count is reached — this
    absorbs detached flame wisps / debris around each sprite."""
    alpha = img.getchannel("A").resize(
        (img.width // downsample, img.height // downsample), Image.BILINEAR)
    width, height = alpha.size
    px = alpha.load()
    seen = bytearray(width * height)
    boxes: list[list[int]] = []

    for y0 in range(height):
        for x0 in range(width):
            if seen[y0 * width + x0] or px[x0, y0] <= 8:
                continue
            # BFS one component
            queue = deque([(x0, y0)])
            seen[y0 * width + x0] = 1
            min_x = max_x = x0
            min_y = max_y = y0
            area = 0
            while queue:
                x, y = queue.popleft()
                area += 1
                min_x = min(min_x, x); max_x = max(max_x, x)
                min_y = min(min_y, y); max_y = max(max_y, y)
                for nx, ny in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
                    if 0 <= nx < width and 0 <= ny < height \
                            and not seen[ny * width + nx] and px[nx, ny] > 8:
                        seen[ny * width + nx] = 1
                        queue.append((nx, ny))
            if area >= min_area_px:
                boxes.append([min_x, min_y, max_x, max_y, area])

    if not boxes:
        return []
    # merge closest pairs until expected count
    def gap(a, b):
        dx = max(0, max(a[0], b[0]) - min(a[2], b[2]))
        dy = max(0, max(a[1], b[1]) - min(a[3], b[3]))
        return dx * dx + dy * dy

    boxes.sort(key=lambda b: -b[4])
    while len(boxes) > expected:
        best = None
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                d = gap(boxes[i], boxes[j])
                if best is None or d < best[0]:
                    best = (d, i, j)
        _, i, j = best
        a, b = boxes[i], boxes[j]
        boxes[i] = [min(a[0], b[0]), min(a[1], b[1]),
                    max(a[2], b[2]), max(a[3], b[3]), a[4] + b[4]]
        boxes.pop(j)

    # reading order: group into rows by centroid-y, then sort by x
    scale = downsample
    result = [(b[0] * scale, b[1] * scale,
               (b[2] + 1) * scale, (b[3] + 1) * scale) for b in boxes]
    heights = [b[3] - b[1] for b in result]
    row_tol = max(heights) * 0.5 if heights else 0
    result.sort(key=lambda b: (b[1] + b[3]) / 2)
    rows: list[list[tuple]] = []
    for box in result:
        cy = (box[1] + box[3]) / 2
        if rows and abs(cy - sum((r[1] + r[3]) / 2 for r in rows[-1]) / len(rows[-1])) < row_tol:
            rows[-1].append(box)
        else:
            rows.append([box])
    ordered: list[tuple] = []
    for row in rows:
        ordered.extend(sorted(row, key=lambda b: b[0]))
    return ordered


def slice_auto_sheet(source: str, entries: list[dict], dry_run: bool) -> list[dict]:
    """Slice a sheet whose sprite rectangles are auto-detected from alpha.
    `entries` are in reading order (rows top→bottom, left→right)."""
    src = os.path.join(RAW_DIR, source)
    if not os.path.isfile(src):
        print(f"  SKIP auto sheet not found: {source}")
        return []
    sheet = Image.open(src).convert("RGBA")
    boxes = detect_boxes(sheet, expected=len(entries))
    if len(boxes) != len(entries):
        print(f"  WARN {source}: detected {len(boxes)} sprites, "
              f"expected {len(entries)} — skipping")
        return []
    results = []
    margin = 6
    for entry, box in zip(entries, boxes):
        x = max(0, box[0] - margin)
        y = max(0, box[1] - margin)
        w = min(sheet.width, box[2] + margin) - x
        h = min(sheet.height, box[3] + margin) - y
        merged = {"source": source, "x": x, "y": y, "width": w, "height": h,
                  "removeBackground": "none", **entry}
        result = slice_entry(entry["name"], merged, dry_run)
        if result:
            results.append(result)
    return results


# ------------------------------------------------------------------- modes
def inspect_sheets(entries: dict) -> None:
    """Write grid-overlay copies of every referenced sheet so crop
    coordinates can be read off visually."""
    out_dir = os.path.join(RAW_DIR, "_inspect")
    os.makedirs(out_dir, exist_ok=True)
    sheets = sorted({e["source"] for e in entries.values()})
    for sheet in sheets:
        src = os.path.join(RAW_DIR, sheet)
        if not os.path.isfile(src):
            print(f"  MISSING  {sheet}  (drop it into raw_assets/)")
            continue
        img = Image.open(src).convert("RGBA")
        draw = ImageDraw.Draw(img)
        step = 100
        for x in range(0, img.width, step):
            major = x % 500 == 0
            draw.line([(x, 0), (x, img.height)],
                      fill=(255, 128, 0, 255) if major else (255, 255, 255, 90),
                      width=2 if major else 1)
            draw.text((x + 3, 3), str(x), fill=(255, 200, 0, 255))
        for y in range(0, img.height, step):
            major = y % 500 == 0
            draw.line([(0, y), (img.width, y)],
                      fill=(255, 128, 0, 255) if major else (255, 255, 255, 90),
                      width=2 if major else 1)
            draw.text((3, y + 3), str(y), fill=(255, 200, 0, 255))
        dst = os.path.join(out_dir, sheet)
        img.save(dst)
        print(f"  {sheet}  {img.width}x{img.height}  ->  {dst}")


def slice_entry(name: str, entry: dict, dry_run: bool) -> dict | None:
    src = os.path.join(RAW_DIR, entry["source"])
    if not os.path.isfile(src):
        print(f"  SKIP {name}: sheet not found: {entry['source']}")
        return None
    required = ("x", "y", "width", "height")
    if any(k not in entry for k in required):
        print(f"  SKIP {name}: crop rectangle incomplete (need x/y/width/height)")
        return None

    out_rel = entry["output"].replace("\\", "/")
    out_abs = os.path.join(REPO_ROOT, out_rel)
    if dry_run:
        print(f"  ok   {name}: {entry['source']} "
              f"[{entry['x']},{entry['y']} {entry['width']}x{entry['height']}] "
              f"-> {out_rel}")
        return {"name": name, "path": out_rel}

    sheet = Image.open(src).convert("RGBA")
    box = (entry["x"], entry["y"],
           entry["x"] + entry["width"], entry["y"] + entry["height"])
    img = sheet.crop(box)

    mode = entry.get("removeBackground", "flood")
    tolerance = int(entry.get("tolerance", 48))
    if mode == "flood":
        img = remove_bg_flood(img, tolerance)
    elif mode == "black":
        img = remove_bg_black(img, tolerance)

    if entry.get("trim", True):
        img = trim_transparent(img)

    # spliceColumns: remove vertical spans (e.g. cutting a generated
    # 7-column grid frame down to the game's 6 columns). Spans are
    # [fromX, toX) in the trimmed image's coordinates, applied right-to-left
    # so earlier spans keep their coordinates. Weld seams are recorded and
    # softened at the end (gradient-masked blur, geometry preserved).
    seams_v: list[int] = []
    seams_h: list[int] = []
    for span in sorted(entry.get("spliceColumns", []),
                       key=lambda s: -s["fromX"]):
        left = img.crop((0, 0, span["fromX"], img.height))
        right = img.crop((span["toX"], 0, img.width, img.height))
        stitched = Image.new("RGBA", (left.width + right.width, img.height))
        stitched.paste(left, (0, 0))
        stitched.paste(right, (left.width, 0))
        img = stitched
        seams_v.append(span["fromX"])

    # recomposeRows: rebuild the image from horizontal bands [fromY, toY)
    # stacked top-to-bottom. Used to repair generated art with non-uniform
    # grid rows (e.g. duplicate a clean row band to replace a squashed one).
    bands = entry.get("recomposeRows")
    if bands:
        total = sum(b["toY"] - b["fromY"] for b in bands)
        stitched = Image.new("RGBA", (img.width, total))
        cursor = 0
        for band in bands:
            piece = img.crop((0, band["fromY"], img.width, band["toY"]))
            stitched.paste(piece, (0, cursor))
            cursor += piece.height
            if cursor < total:
                seams_h.append(cursor)
        img = stitched

    # soften recorded weld seams: blur a copy, composite it back through a
    # tent mask centered on each seam line — geometry stays identical, the
    # lava/metal discontinuity melts away.
    if seams_v or seams_h:
        from PIL import ImageFilter
        blurred = img.filter(ImageFilter.GaussianBlur(4))
        mask = Image.new("L", img.size, 0)
        mask_px = mask.load()
        reach = 10
        for seam_x in seams_v:
            for dx in range(-reach, reach + 1):
                x = seam_x + dx
                if 0 <= x < img.width:
                    strength = round(235 * (1 - abs(dx) / reach))
                    for y in range(img.height):
                        if mask_px[x, y] < strength:
                            mask_px[x, y] = strength
        for seam_y in seams_h:
            for dy in range(-reach, reach + 1):
                y = seam_y + dy
                if 0 <= y < img.height:
                    strength = round(235 * (1 - abs(dy) / reach))
                    for x in range(img.width):
                        if mask_px[x, y] < strength:
                            mask_px[x, y] = strength
        img = Image.composite(blurred, img, mask)

    # punchOut: make an inner rectangle transparent (e.g. a frame whose
    # baked-in interior must show the game behind it). Coordinates are in
    # the trimmed image's space; edges are feathered for a soft border.
    punch = entry.get("punchOut")
    if punch:
        from PIL import ImageDraw, ImageFilter
        mask = Image.new("L", img.size, 255)
        draw = ImageDraw.Draw(mask)
        draw.rounded_rectangle(
            [punch["x"], punch["y"],
             punch["x"] + punch["width"], punch["y"] + punch["height"]],
            radius=punch.get("radius", 12), fill=0)
        mask = mask.filter(ImageFilter.GaussianBlur(punch.get("feather", 8)))
        alpha = img.getchannel("A")
        img.putalpha(Image.composite(alpha, Image.new("L", img.size, 0), mask))
    if entry.get("square", True):
        img = center_square(img)

    target = int(entry.get("targetSize", 0))
    if target:
        img = img.resize((target, target) if entry.get("square", True)
                         else (target, round(img.height * target / img.width)),
                         Image.LANCZOS)

    os.makedirs(os.path.dirname(out_abs), exist_ok=True)
    img.save(out_abs)
    print(f"  done {name} -> {out_rel} ({img.width}x{img.height})")
    return {"name": name, "path": out_rel, "width": img.width, "height": img.height}


def main() -> None:
    parser = argparse.ArgumentParser(description="Spark Rush asset slicer")
    parser.add_argument("--inspect", action="store_true",
                        help="write grid overlays for coordinate hunting")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--only", type=str, default=None,
                        help="slice a single entry by name")
    args = parser.parse_args()

    if not os.path.isfile(CROP_CONFIG):
        print(f"Missing {CROP_CONFIG}")
        sys.exit(1)
    with open(CROP_CONFIG, "r", encoding="utf-8") as fh:
        raw_config = json.load(fh)
    auto_sheets: list[dict] = raw_config.get("_auto", [])
    entries = {k: v for k, v in raw_config.items() if not k.startswith("_")}

    if args.inspect:
        for sheet_cfg in auto_sheets:
            for entry in sheet_cfg["entries"]:
                entries[entry["name"]] = {"source": sheet_cfg["source"]}
        inspect_sheets(entries)
        return

    manifest_entries = []

    for sheet_cfg in auto_sheets:
        sheet_entries = sheet_cfg["entries"]
        if args.only and not any(e["name"] == args.only for e in sheet_entries):
            continue
        print(f"auto-detecting sprites in {sheet_cfg['source']} "
              f"({len(sheet_entries)} expected)")
        manifest_entries.extend(
            slice_auto_sheet(sheet_cfg["source"], sheet_entries, args.dry_run))

    if args.only:
        entries = {args.only: entries[args.only]} if args.only in entries else {}

    for name, entry in entries.items():
        result = slice_entry(name, entry, args.dry_run)
        if result:
            manifest_entries.append(result)

    if not args.dry_run and manifest_entries:
        os.makedirs(os.path.dirname(MANIFEST_PATH), exist_ok=True)
        # Merge with any existing manifest so partial runs don't drop entries.
        existing = {}
        if os.path.isfile(MANIFEST_PATH):
            with open(MANIFEST_PATH, "r", encoding="utf-8") as fh:
                existing = {e["name"]: e for e in json.load(fh).get("assets", [])}
        for entry in manifest_entries:
            existing[entry["name"]] = entry
        with open(MANIFEST_PATH, "w", encoding="utf-8") as fh:
            json.dump({"assets": sorted(existing.values(), key=lambda e: e["name"])},
                      fh, indent=2)
        print(f"\nManifest -> {MANIFEST_PATH} ({len(existing)} assets)")


if __name__ == "__main__":
    main()
