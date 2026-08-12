/**
 * Where to sample a composition for geometry.
 *
 * Sampling on a uniform grid alone misses the moments that matter: a card that
 * is on screen for 1.2 s can fall between two 2 s samples, and the frame just
 * after an entrance is exactly where type-size and contrast failures show. So
 * the sample set is clip-driven — shortly after each clip's entrance and at its
 * midpoint — with a coarse grid underneath to catch the gaps between clips.
 */

import type { ClipInfo } from "./context.js";

export interface SamplingOptions {
  /** Seconds after a clip's start to sample its settled state. Default 0.35. */
  readonly settleOffset?: number;
  /** Coarse grid spacing in seconds. Default 4. */
  readonly gridSeconds?: number;
  /** Hard cap on sample count — each sample costs a browser seek. Default 48. */
  readonly maxSamples?: number;
}

// clip-driven samples plus a grid, then thinning.
// fallow-ignore-next-line complexity
export function defaultSampleTimes(
  clips: readonly ClipInfo[],
  duration: number,
  opts: SamplingOptions = {},
): number[] {
  const settle = opts.settleOffset ?? 0.35;
  const grid = opts.gridSeconds ?? 4;
  const max = opts.maxSamples ?? 48;

  const times = new Set<number>();
  const add = (t: number): void => {
    if (t >= 0 && t <= duration) times.add(Math.round(t * 100) / 100);
  };

  for (const clip of clips) {
    if (clip.tag === "video" || clip.tag === "audio") continue;
    add(clip.start + Math.min(settle, clip.duration / 2));
    add(clip.start + clip.duration / 2);
  }
  for (let t = 0; t <= duration; t += grid) add(t);

  const sorted = [...times].sort((a, b) => a - b);
  if (sorted.length <= max) return sorted;

  // Thin evenly rather than truncating, so coverage stays spread across the piece.
  const step = sorted.length / max;
  return Array.from({ length: max }, (_, i) => sorted[Math.floor(i * step)]!);
}
