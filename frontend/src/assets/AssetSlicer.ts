/** Runtime sheet slicer (fallback tool).
 *
 *  The primary pipeline is tools/sliceAssets.py (build-time, with background
 *  removal). This runtime slicer lets you preview a raw sheet BEFORE the
 *  Python pipeline has run: it cuts rectangular frames out of a sheet
 *  texture with no cleanup. Useful for quick iteration on cropConfig.json —
 *  not for production art. */

import { Assets, Rectangle, Texture } from "pixi.js";

export interface RuntimeFrame {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function sliceSheet(
  sheetUrl: string,
  frames: RuntimeFrame[],
): Promise<Map<string, Texture>> {
  const sheet = await Assets.load<Texture>(sheetUrl);
  const result = new Map<string, Texture>();
  for (const frame of frames) {
    result.set(
      frame.name,
      new Texture({
        source: sheet.source,
        frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
      }),
    );
  }
  return result;
}
