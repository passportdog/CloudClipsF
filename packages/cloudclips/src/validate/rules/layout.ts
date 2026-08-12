/**
 * Geometry rules — the four spike failures that only a laid-out page reveals.
 *
 *   text_outside_safe_area   (ERROR)   text cropped by the delivery frame is unreadable
 *   hero_type_too_small      (warning) "agents systematically render type at ~50-70% of
 *                                       directed sizes when a panel feels crowded"
 *   caption_type_too_small   (warning) same failure at caption scale
 *   stack_layout_dead_space  (warning) "a 9:16 source shrinks to a small floating column
 *                                       surrounded by emptiness" — runs 03 and 14
 *
 * Sizes come from computed style, not from what the direction asked for: the
 * whole point of the spike's finding is that the two disagree.
 */

import type { FrameGeometry, MeasuredElement } from "../../measure/geometry.js";
import type { ValidationContext } from "../context.js";
import type { Finding } from "../types.js";

export interface LayoutThresholds {
  /** Portrait hero minimum. FINDINGS: "hero ≥180px, caption ≥56px, else redesign". */
  readonly heroMinPx?: number;
  readonly captionMinPx?: number;
  /** Type at or above this share of the frame width is being used as a hero. */
  readonly heroWidthShare?: number;
  /**
   * Safe-area inset as a fraction of each edge. Zero by default: the delivery
   * frame itself is the boundary. A tighter "title safe" band is deliberately
   * *not* an error — full-bleed display type that touches the edges is the
   * spike's own highest-scoring idiom (runs 02, 09, 20), and erroring on it
   * would block the thing that works.
   */
  readonly safeAreaInset?: number;
  /**
   * Overflow below this share of the stage dimension is optical bleed, not
   * cropping: a text element's box includes letter-spacing and side bearings,
   * so a hero word set to the full frame width measures a few pixels wider than
   * its own ink.
   */
  readonly bleedTolerance?: number;
  /** Below this share of frame area, a portrait source is "floating", not staged. */
  readonly minVideoAreaShare?: number;
  /** Opacity below which an element is not really on screen. */
  readonly visibleOpacity?: number;
  /** Opacity at or above which text is carrying information, not decoration. */
  readonly readableOpacity?: number;
}

const DEFAULTS: Required<LayoutThresholds> = {
  heroMinPx: 180,
  captionMinPx: 56,
  heroWidthShare: 0.5,
  safeAreaInset: 0,
  bleedTolerance: 0.015,
  minVideoAreaShare: 0.55,
  visibleOpacity: 0.15,
  readableOpacity: 0.9,
};

/**
 * The SDK id for a measured element. Prefers the stamped `data-hf-id`, and
 * falls back to looking the author id up in the composition — a suggestion that
 * cannot name its target is a suggestion nobody can apply.
 */
function targetId(ctx: ValidationContext, el: MeasuredElement): string | null {
  if (el.hfId) return el.hfId;
  if (!el.domId) return null;
  return ctx.composition.getElements().find((e) => e.attributes["id"] === el.domId)?.id ?? null;
}

export function checkLayout(ctx: ValidationContext, thresholds: LayoutThresholds = {}): Finding[] {
  if (!ctx.geometry || ctx.geometry.length === 0) return [];
  const t = { ...DEFAULTS, ...thresholds };
  const findings: Finding[] = [];

  findings.push(...checkSafeArea(ctx, t));
  findings.push(...checkTypeScale(ctx, t));
  findings.push(...checkStackLayout(ctx, t));
  return findings;
}

function visibleText(frame: FrameGeometry, t: Required<LayoutThresholds>): MeasuredElement[] {
  return frame.elements.filter(
    (el) =>
      el.isTextLeaf &&
      el.text !== null &&
      el.effectiveOpacity > t.visibleOpacity &&
      el.rect.width > 0 &&
      el.rect.height > 0,
  );
}

function checkSafeArea(ctx: ValidationContext, t: Required<LayoutThresholds>): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const insetX = ctx.stage.width * t.safeAreaInset;
  const insetY = ctx.stage.height * t.safeAreaInset;
  const toleranceX = ctx.stage.width * t.bleedTolerance;
  const toleranceY = ctx.stage.height * t.bleedTolerance;

  for (const frame of ctx.geometry ?? []) {
    // Only text the viewer can actually read counts as cropped content. Run 09's
    // LAYER metaphor slides three low-opacity depth echoes off the right edge on
    // purpose; calling that "cropped and unreadable" would block the reference
    // composition on its best idea.
    for (const el of visibleText(frame, t).filter((e) => e.effectiveOpacity >= t.readableOpacity)) {
      const overflowLeft = insetX - el.rect.x;
      const overflowTop = insetY - el.rect.y;
      const overflowRight = el.rect.x + el.rect.width - (ctx.stage.width - insetX);
      const overflowBottom = el.rect.y + el.rect.height - (ctx.stage.height - insetY);
      const worst = Math.max(
        overflowLeft - toleranceX,
        overflowTop - toleranceY,
        overflowRight - toleranceX,
        overflowBottom - toleranceY,
      );
      if (worst <= 0) continue;

      const key = el.domId ?? `${el.tag}:${el.text?.slice(0, 24)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push({
        rule: "text_outside_safe_area",
        severity: "error",
        ref: { domId: el.domId, hfId: el.hfId },
        at: frame.at,
        message:
          `"${truncate(el.text ?? "")}" extends ${Math.round(worst)}px past the delivery ` +
          `frame at ${frame.at.toFixed(2)}s, beyond the ` +
          `${Math.round(t.bleedTolerance * 100)}% allowed for optical bleed. It will be cropped.`,
        evidence: {
          rect: el.rect,
          stage: ctx.stage,
          overflowPx: {
            left: Math.max(0, overflowLeft),
            top: Math.max(0, overflowTop),
            right: Math.max(0, overflowRight),
            bottom: Math.max(0, overflowBottom),
          },
        },
      });
    }
  }
  return findings;
}

// the hero/caption decision is a single judgement;
// splitting it would separate the two branches that must stay mutually exclusive.
// fallow-ignore-next-line complexity
function checkTypeScale(ctx: ValidationContext, t: Required<LayoutThresholds>): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const frame of ctx.geometry ?? []) {
    const onScreen = visibleText(frame, t);
    const largestOnScreen = onScreen.reduce((m, e) => Math.max(m, e.fontSizePx), 0);

    for (const el of onScreen) {
      const key = el.domId ?? `${el.tag}:${el.text?.slice(0, 24)}`;
      if (seen.has(key)) continue;

      // A hero is type the layout *treats* as a hero — it owns most of the
      // frame's width or is the largest thing on screen — not type above an
      // arbitrary size. That is what makes "rendered at 60% of directed size"
      // detectable at all.
      const isHero =
        el.rect.width >= ctx.stage.width * t.heroWidthShare &&
        Number(el.fontWeight) >= 600 &&
        el.text !== null &&
        el.text.length <= 24;

      if (isHero && el.fontSizePx < t.heroMinPx) {
        seen.add(key);
        findings.push({
          rule: "hero_type_too_small",
          severity: "warning",
          ref: { domId: el.domId, hfId: el.hfId },
          at: frame.at,
          message:
            `"${truncate(el.text ?? "")}" is laid out as the hero of this beat but renders at ` +
            `${Math.round(el.fontSizePx)}px, under the ${t.heroMinPx}px portrait floor. ` +
            `Either scale it up or redesign the panel — this is the size drift the spike found ` +
            `in every timid run.`,
          suggestedOp: styleOp(ctx, el, t.heroMinPx),
          evidence: {
            fontSizePx: el.fontSizePx,
            floorPx: t.heroMinPx,
            widthShare: el.rect.width / ctx.stage.width,
          },
        });
        continue;
      }

      // Small type paired with a hero is *word-scale contrast*, the idiom
      // FINDINGS names as the thing that "instantly reads as designed" —
      // a 36px lead-in above a 200px hero word is correct, not undersized.
      // The caption floor applies only when the small type is carrying the beat
      // on its own.
      const carriesTheBeat = el.fontSizePx >= largestOnScreen * 0.8;

      if (!isHero && carriesTheBeat && el.fontSizePx > 0 && el.fontSizePx < t.captionMinPx) {
        seen.add(key);
        findings.push({
          rule: "caption_type_too_small",
          severity: "warning",
          ref: { domId: el.domId, hfId: el.hfId },
          at: frame.at,
          message:
            `"${truncate(el.text ?? "")}" renders at ${Math.round(el.fontSizePx)}px, under the ` +
            `${t.captionMinPx}px floor for readable type on a phone.`,
          suggestedOp: styleOp(ctx, el, t.captionMinPx),
          evidence: { fontSizePx: el.fontSizePx, floorPx: t.captionMinPx },
        });
      }
    }
  }
  return findings;
}

/**
 * The stack-layout failure: the recut skill's "video to the top 44%" recipe
 * assumes a landscape-ish source. A 9:16 source letterboxes inside that band and
 * ends up a small floating column in a field of background.
 */
function checkStackLayout(ctx: ValidationContext, t: Required<LayoutThresholds>): Finding[] {
  if (!ctx.portrait) return [];
  const stageArea = ctx.stage.width * ctx.stage.height;

  for (const frame of ctx.geometry ?? []) {
    const video = frame.video;
    if (!video || video.opacity <= t.visibleOpacity) continue;
    const share = (video.rect.width * video.rect.height) / stageArea;
    if (share >= t.minVideoAreaShare) continue;

    // Only a complaint if nothing is using the space the video gave up. A
    // full-frame background fill does not count as using it — in runs 03 and 14
    // that flat expanse *is* the dead space, so measuring it as content would
    // make the rule unable to fire on the exact case it exists for.
    const contentArea = frame.elements
      .filter((el) => {
        if (el.tag === "video") return false;
        if (el.effectiveOpacity <= t.visibleOpacity) return false;
        const area = el.rect.width * el.rect.height;
        if (area >= stageArea * 0.9) return false; // background plate, not content
        return el.isTextLeaf || paintsSomething(el);
      })
      .reduce((sum, el) => sum + el.rect.width * el.rect.height, 0);
    if (contentArea / stageArea >= 0.25) continue;

    return [
      {
        rule: "stack_layout_dead_space",
        severity: "warning",
        ref: { domId: null, selector: "video" },
        at: frame.at,
        message:
          `the portrait source occupies ${Math.round(share * 100)}% of a portrait frame at ` +
          `${frame.at.toFixed(2)}s with nothing filling the rest. This is the stack-layout ` +
          `failure from runs 03 and 14: a 9:16 source docked into a landscape-shaped slot ` +
          `becomes a small floating column in dead space.`,
        evidence: {
          videoRect: video.rect,
          stage: ctx.stage,
          videoAreaShare: share,
          contentAreaShare: contentArea / stageArea,
        },
      },
    ];
  }
  return [];
}

function styleOp(ctx: ValidationContext, el: MeasuredElement, floorPx: number) {
  const target = targetId(ctx, el);
  return target === null
    ? undefined
    : ({ type: "setStyle", target, styles: { fontSize: `${floorPx}px` } } as const);
}

/** Does this element put ink on the frame, or is it just a layout box? */
function paintsSomething(el: MeasuredElement): boolean {
  const m = /rgba?\(([^)]+)\)/.exec(el.backgroundColor);
  if (!m) return false;
  const parts = m[1]!
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  return (parts[3] ?? 1) > 0.05;
}

function truncate(text: string, max = 40): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
