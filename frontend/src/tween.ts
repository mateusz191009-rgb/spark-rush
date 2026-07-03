/** Minimal promise-based tween helper driven by requestAnimationFrame.
 *  Deliberately dependency-free (no GSAP licensing concerns). */

export type Ease = (t: number) => number;

/** Global animation speed (Turbo mode). 1 = normal; 1.9 ≈ turbo. Every
 *  tween and delay in the game divides its duration by this factor. */
export const timeScale = { factor: 1 };

export const easeOutCubic: Ease = (t) => 1 - Math.pow(1 - t, 3);
export const easeInCubic: Ease = (t) => t * t * t;
export const easeOutBack: Ease = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
export const easeOutBounceSmall: Ease = (t) =>
  t < 0.8 ? easeOutCubic(t / 0.8) : 1 + Math.sin((t - 0.8) / 0.2 * Math.PI) * 0.03;
export const linear: Ease = (t) => t;

export function tween(
  durationMs: number,
  onUpdate: (t: number) => void,
  ease: Ease = easeOutCubic,
): Promise<void> {
  return new Promise((resolve) => {
    const scaled = durationMs / timeScale.factor;
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / scaled);
      onUpdate(ease(t));
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

export const delay = (ms: number) =>
  new Promise<void>((r) => setTimeout(r, ms / timeScale.factor));
