/**
 * Structural errors the spike hit repeatedly and lint caught only sometimes:
 *
 *   track_overlap     — two clips on the same track overlapping (4 of 20 runs)
 *   transform_conflict — a CSS transform and a GSAP transform tween on the same
 *                        element, which fight at render time (run 08)
 *
 * `transform_conflict` is the case where the timeline trace earns its keep:
 * HyperFrames' own `gsap_css_transform_conflict` lint sees statically-resolved
 * tweens, so a conflict introduced through a helper wrapper — the way most of
 * the spike's motion is written — goes unreported.
 */

import { parseHTML } from "linkedom";
import type { ValidationContext } from "../context.js";
import type { Finding } from "../types.js";

/** GSAP shorthands and properties that compile down to a CSS transform. */
const TRANSFORM_PROPERTIES = new Set([
  "x",
  "y",
  "z",
  "xPercent",
  "yPercent",
  "scale",
  "scaleX",
  "scaleY",
  "rotation",
  "rotationX",
  "rotationY",
  "rotate",
  "skewX",
  "skewY",
  "transformOrigin",
]);

export function checkTrackOverlap(ctx: ValidationContext): Finding[] {
  const findings: Finding[] = [];
  const byTrack = new Map<number, (typeof ctx.clips)[number][]>();
  for (const clip of ctx.clips) {
    if (clip.trackIndex === null) continue;
    const list = byTrack.get(clip.trackIndex) ?? [];
    list.push(clip);
    byTrack.set(clip.trackIndex, list);
  }

  for (const [track, clips] of byTrack) {
    const ordered = [...clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]!;
      const cur = ordered[i]!;
      if (cur.start >= prev.end) continue;
      const overlap = prev.end - cur.start;
      findings.push({
        rule: "track_overlap",
        severity: "error",
        ref: { domId: cur.domId ?? cur.cardId, hfId: cur.hfId },
        at: cur.start,
        message:
          `clip ${label(cur)} starts at ${cur.start.toFixed(2)}s while ${label(prev)} ` +
          `still runs to ${prev.end.toFixed(2)}s on track ${track} — ${overlap.toFixed(2)}s of overlap.`,
        // Moving the later clip is the only correction that does not shorten
        // authored content; the critic may apply it because the target time is
        // fully determined by the clip it collides with.
        suggestedOp: { type: "setTiming", target: cur.hfId, start: prev.end },
        evidence: { track, overlapSeconds: overlap, previous: label(prev), current: label(cur) },
      });
    }
  }
  return findings;
}

// nested iteration (tween × matched element) with
// per-level guards; flattening it would require materialising every pairing.
// fallow-ignore-next-line complexity
export function checkTransformConflict(ctx: ValidationContext): Finding[] {
  const { document } = parseHTML(ctx.html);
  const findings: Finding[] = [];
  const reported = new Set<string>();

  for (const tween of ctx.trace.tweens) {
    if (tween.selector === null) continue;
    // A fromTo names the same property on both sides; report it once.
    const animated = [
      ...new Set([...Object.keys(tween.vars), ...Object.keys(tween.fromVars ?? {})]),
    ]
      .filter((p) => TRANSFORM_PROPERTIES.has(p))
      .sort();
    if (animated.length === 0) continue;

    let targets: Element[];
    try {
      targets = Array.from(document.querySelectorAll(tween.selector)) as unknown as Element[];
    } catch {
      continue; // a selector linkedom cannot parse is not evidence of a conflict
    }

    for (const el of targets) {
      const inline = el.getAttribute("style") ?? "";
      const declared = /(^|;)\s*(-webkit-)?transform\s*:/.test(inline);
      if (!declared) continue;
      const domId = el.getAttribute("id");
      const key = `${domId ?? tween.selector}:${animated.join(",")}`;
      if (reported.has(key)) continue;
      reported.add(key);

      findings.push({
        rule: "transform_conflict",
        severity: "error",
        ref: { domId, hfId: el.getAttribute("data-hf-id"), selector: tween.selector },
        at: tween.position,
        message:
          `${tween.selector} carries an inline CSS transform and is also tweened on ` +
          `${animated.join(", ")} at ${tween.position?.toFixed(2) ?? "?"}s. GSAP overwrites ` +
          `the CSS transform, so the authored offset is silently lost.`,
        evidence: {
          selector: tween.selector,
          inlineTransform: /transform\s*:\s*([^;]+)/.exec(inline)?.[1]?.trim() ?? null,
          animatedProperties: animated,
        },
      });
    }
  }
  return findings;
}

function label(clip: { domId: string | null; cardId: string | null; hfId: string }): string {
  return clip.domId ?? clip.cardId ?? clip.hfId;
}
