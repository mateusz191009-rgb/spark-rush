/** Loads assets/asset_manifest.json (written by tools/sliceAssets.py) and
 *  resolves PixiJS textures. Missing assets are fine — views fall back to
 *  procedural placeholder art, so the game runs before any slicing. */

import { Assets, Texture } from "pixi.js";

interface ManifestEntry {
  name: string;
  path: string;
}

const textures = new Map<string, Texture>();

export async function loadAssetManifest(): Promise<void> {
  // BASE_URL is "/" in dev and "./" in the built bundle (vite base),
  // keeping asset URLs valid when the game is hosted from a subpath
  // (Stake Engine serves uploaded frontends from a CDN path).
  const base = import.meta.env.BASE_URL;
  let entries: ManifestEntry[] = [];
  try {
    const response = await fetch(`${base}asset_manifest.json`);
    if (response.ok &&
        (response.headers.get("content-type") ?? "").includes("json")) {
      entries = (await response.json()).assets ?? [];
    }
  } catch {
    // no manifest yet — procedural placeholders everywhere
  }
  await Promise.all(
    entries.map(async (entry) => {
      try {
        // manifest paths are repo-relative ("assets/symbols/...");
        // the assets/ folder is the web root in dev and build.
        const url = base + entry.path.replace(/^assets\//, "");
        textures.set(entry.name, await Assets.load<Texture>(url));
      } catch {
        // ignore individual failures; fallback art covers it
      }
    }),
  );
}

export function getTexture(name: string): Texture | undefined {
  return textures.get(name);
}

/** Manifest name for a symbol id, matching cropConfig.json entry names. */
export function symbolTextureName(symbolId: string): string {
  const map: Record<string, string> = {
    H1: "flame_gem",
    H2: "gold_ingot",
    H3: "hammer",
    H4: "molten_core",
    H5: "anvil_emblem",
    L1: "A",
    L2: "K",
    L3: "Q",
    L4: "J",
    L5: "10",
    W: "spark_wild",
    S: "forge_scatter",
  };
  return map[symbolId] ?? symbolId;
}
