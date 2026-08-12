/**
 * Pacing warnings, all read off the timeline trace.
 *
 * From FINDINGS.md: "Without an explicit 'cut in ≤0.12s' instruction, agents
 * reach for 0.35-0.5s fades, which is exactly the difference between 'template'
 * and 'edit'." Two of the sub-3 runs also left the speaker off screen long
 * enough to lose the thread, and run 03's dead space was its headline defect.
 *
 * These are warnings: a long dissolve can be the right call, and the director
 * gets to overrule with a recorded exception.
 */

import type { FrameGeometry } from "../../measure/geometry.js";
import type { ValidationContext } from "../context.js";
import type { Finding } from "../types.js";

export interface PacingThresholds {
  /** A card entrance longer than this is a fade, not a cut. */
  readonly hardCutMaxSeconds?: number;
  /** Any opacity transition longer than this reads as slow. */
  readonly longFadeSeconds?: number;
  /** Continuous full-bleed coverage beyond this loses the speaker. */
  readonly speakerHiddenMaxSeconds?: number;
  /** A graphic-free stretch longer than this is dead air, not a breathing beat. */
  readonly deadSpaceMaxSeconds?: number;
}

const DEFAULTS: Required<PacingThresholds> = {
  hardCutMaxSeconds: 0.12,
  longFadeSeconds: 0.5,
  speakerHiddenMaxSeconds: 8,
  deadSpaceMaxSeconds: 8,
};

/** Does this tween fade something in or out? */
function isOpacityTransition(vars: Readonly<Record<string, unknown>>): boolean {
  return "opacity" in vars || "autoAlpha" in vars;
}

export function checkPacing(ctx: ValidationContext, thresholds: PacingThresholds = {}): Finding[] {
  const t = { ...DEFAULTS, ...thresholds };
  const findings: Finding[] = [];

  // A *scene change* is the entrance of a clip that takes the whole frame; an
  // overlay card riding on top of visible footage is not a cut and is not held
  // to the cut rule. Which is which needs measured coverage, so with no geometry
  // this half of the rule stands down rather than firing on every entrance.
  const sceneChangeSelectors = fullBleedSelectors(ctx);

  for (const tween of ctx.trace.tweens) {
    if (tween.selector === null || tween.duration === null) continue;
    if (!isOpacityTransition(tween.vars)) continue;

    const isSceneChange =
      sceneChangeSelectors.has(tween.selector) && Number(tween.vars["opacity"] ?? 1) > 0;

    if (isSceneChange && tween.duration > t.hardCutMaxSeconds) {
      findings.push({
        rule: "soft_cut",
        severity: "warning",
        ref: { domId: null, selector: tween.selector },
        at: tween.position,
        message:
          `${tween.selector} enters over ${tween.duration.toFixed(2)}s at ` +
          `${tween.position?.toFixed(2) ?? "?"}s. A scene change reads as an edit only when ` +
          `it cuts in ${t.hardCutMaxSeconds}s or less.`,
        suggestedOp: undefined,
        evidence: {
          selector: tween.selector,
          durationSeconds: tween.duration,
          thresholdSeconds: t.hardCutMaxSeconds,
        },
      });
      continue;
    }

    if (tween.duration > t.longFadeSeconds) {
      findings.push({
        rule: "long_fade",
        severity: "warning",
        ref: { domId: null, selector: tween.selector },
        at: tween.position,
        message:
          `${tween.selector} fades over ${tween.duration.toFixed(2)}s at ` +
          `${tween.position?.toFixed(2) ?? "?"}s, past the ${t.longFadeSeconds}s point where ` +
          `motion stops reading as intentional.`,
        evidence: { selector: tween.selector, durationSeconds: tween.duration },
      });
    }
  }

  findings.push(...checkCoverage(ctx, t));
  return findings;
}

/**
 * Coverage analysis: stretches where the footage is hidden behind opaque
 * graphics, and stretches with no graphic at all.
 *
 * Hiding the speaker requires *opaque* coverage, which a declared box size
 * cannot establish — in the spike's compositions every card host is declared at
 * full frame size, including the ones that are a translucent scrim over visible
 * footage. So this half runs on measured frames only; the dead-space half needs
 * nothing but the clip layout and always runs.
 */
function checkCoverage(ctx: ValidationContext, t: Required<PacingThresholds>): Finding[] {
  const findings: Finding[] = [];

  for (const span of mergeSpans(hiddenSpans(ctx))) {
    const length = span[1] - span[0];
    if (length <= t.speakerHiddenMaxSeconds) continue;
    findings.push({
      rule: "speaker_hidden_too_long",
      severity: "warning",
      ref: { domId: null },
      at: span[0],
      message:
        `full-bleed graphics cover the footage from ${span[0].toFixed(2)}s to ` +
        `${span[1].toFixed(2)}s (${length.toFixed(1)}s). Past ~${t.speakerHiddenMaxSeconds}s the ` +
        `viewer loses the speaker and the piece stops feeling like a talking head.`,
      evidence: { fromSeconds: span[0], toSeconds: span[1], lengthSeconds: length },
    });
  }

  const graphicSpans = mergeSpans(
    ctx.clips.filter((c) => c.tag !== "video" && c.tag !== "audio").map((c) => [c.start, c.end]),
  );
  let cursor = 0;
  for (const [start, end] of graphicSpans) {
    if (start - cursor > t.deadSpaceMaxSeconds) {
      findings.push(deadSpaceFinding(cursor, start, t));
    }
    cursor = Math.max(cursor, end);
  }
  if (ctx.compositionDuration - cursor > t.deadSpaceMaxSeconds) {
    findings.push(deadSpaceFinding(cursor, ctx.compositionDuration, t));
  }

  return findings;
}

function deadSpaceFinding(from: number, to: number, t: Required<PacingThresholds>): Finding {
  return {
    rule: "dead_space",
    severity: "warning",
    ref: { domId: null },
    at: from,
    message:
      `no graphic between ${from.toFixed(2)}s and ${to.toFixed(2)}s ` +
      `(${(to - from).toFixed(1)}s). A planned breathing beat is a few seconds; past ` +
      `${t.deadSpaceMaxSeconds}s it reads as the edit having stopped.`,
    evidence: { fromSeconds: from, toSeconds: to, lengthSeconds: to - from },
  };
}

/**
 * Timeline spans in which a measured frame showed the footage fully obscured.
 * Each measured frame speaks only for itself, so a span runs from one hidden
 * sample to the next visible one — an under-estimate, never an invention.
 */
function hiddenSpans(ctx: ValidationContext): Array<[number, number]> {
  if (!ctx.geometry || ctx.geometry.length < 2) return [];
  const ordered = [...ctx.geometry].sort((a, b) => a.at - b.at);
  const spans: Array<[number, number]> = [];

  for (let i = 0; i < ordered.length; i++) {
    const frame = ordered[i]!;
    if (!footageHidden(frame)) continue;
    const next = ordered[i + 1];
    if (next) spans.push([frame.at, next.at]);
  }
  return spans;
}

/**
 * True when an opaque element painted *over* the video covers the whole stage.
 * The paint-order test is load-bearing: `#stage` is a full-frame black fill
 * sitting behind the footage in every one of these compositions.
 */
function footageHidden(frame: FrameGeometry): boolean {
  if (frame.video === null) return false;
  if (frame.video.opacity <= 0.02) return true;
  const videoOrder = frame.video.orderIndex;
  return frame.elements.some(
    (el) =>
      el.tag !== "video" &&
      el.orderIndex > videoOrder &&
      el.effectiveOpacity >= 0.98 &&
      isOpaqueFill(el.backgroundColor) &&
      el.rect.x <= 1 &&
      el.rect.y <= 1 &&
      el.rect.width >= frame.stage.width - 2 &&
      el.rect.height >= frame.stage.height - 2,
  );
}

/** A covering element only hides the footage if it actually paints something. */
function isOpaqueFill(backgroundColor: string): boolean {
  const m = /rgba?\(([^)]+)\)/.exec(backgroundColor);
  if (!m) return false;
  const parts = m[1]!
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  return (parts[3] ?? 1) >= 0.98;
}

/**
 * Selectors of clips measured as full-bleed — the ones whose entrance is a
 * scene change. Empty without geometry, which stands the cut rule down.
 */
// guards reject clips whose coverage cannot be
// established; each rejection is a distinct reason to stand the rule down.
// fallow-ignore-next-line complexity
function fullBleedSelectors(ctx: ValidationContext): Set<string> {
  const out = new Set<string>();
  if (!ctx.geometry) return out;

  for (const clip of ctx.clips) {
    if (clip.tag === "video" || clip.tag === "audio") continue;
    const mid = clip.start + Math.min(0.25, clip.duration / 2);
    const frame = nearestFrame(ctx, mid);
    if (!frame || Math.abs(frame.at - mid) > 0.5) continue;
    if (!footageHidden(frame)) continue;
    if (clip.domId) out.add(`#${clip.domId}`);
    if (clip.cardId) out.add(`.card-host[data-card-id="${clip.cardId}"]`);
  }
  return out;
}

function nearestFrame(ctx: ValidationContext, at: number) {
  return (ctx.geometry ?? []).reduce<
    (typeof ctx.geometry extends null ? never : NonNullable<typeof ctx.geometry>[number]) | null
  >(
    (best, frame) =>
      best === null || Math.abs(frame.at - at) < Math.abs(best.at - at) ? frame : best,
    null,
  );
}

/** Union of [start, end) intervals, sorted and merged. */
export function mergeSpans(
  spans: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const sorted = [...spans].filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}
