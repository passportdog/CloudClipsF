/**
 * footage_contrast_low (warning).
 *
 * The spike's most instructive legibility failure: dark glass panels over a
 * black t-shirt (runs 07 and 17) are invisible, and lint could not see it
 * because "lint's WCAG check runs against declared colors, not sampled video
 * luminance". So this rule samples the footage.
 *
 * For each visible text element at a sampled time, the element's on-screen box
 * is mapped through the video element's box (honouring object-fit: cover) onto
 * the source frame, the mean colour of that region is measured, every fill drawn
 * over it is composited on top, and the text colour is checked against the
 * result. Compositing is what separates a working scrim from a decorative one.
 *
 * Known limitation: text-shadow and stroke are not modelled, so type that is
 * legible purely because of a heavy drop shadow can still be reported. The
 * finding is a warning for that reason.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FrameGeometry, MeasuredElement, Rect } from "../../measure/geometry.js";
import type { ValidationContext } from "../context.js";
import type { Finding } from "../types.js";

const exec = promisify(execFile);

export interface ContrastThresholds {
  /** WCAG-style ratio floor for large display type over footage. Default 3.0. */
  readonly minRatio?: number;
  /**
   * How far a decorative surface must separate itself from the footage to read
   * as a surface at all. Default 1.5:1 — well below a text-legibility floor,
   * because the question is only "can you see the panel", not "can you read it".
   */
  readonly minSurfaceRatio?: number;
  readonly visibleOpacity?: number;
}

/** sRGB relative luminance of one 0-255 channel triple. */
export function relativeLuminance(r: number, g: number, b: number): number {
  const f = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(l1: number, l2: number): number {
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Parse the computed `color` string Chrome reports: rgb()/rgba(). */
export function parseCssColor(
  value: string,
): { r: number; g: number; b: number; a: number } | null {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m) return null;
  const parts = m[1]!
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  const [r, g, b, a] = parts;
  if (r === undefined || g === undefined || b === undefined) return null;
  return { r, g, b, a: a ?? 1 };
}

/**
 * Map a stage-space rect onto source-video pixel space through the video
 * element's box, honouring object-fit: cover (the only fit these compositions
 * use, and the only one where the mapping is not the identity scale).
 */
export function mapToSourcePixels(
  rect: Rect,
  videoRect: Rect,
  objectFit: string,
  source: { width: number; height: number },
): Rect | null {
  if (videoRect.width <= 0 || videoRect.height <= 0) return null;

  const scale =
    objectFit === "cover"
      ? Math.max(videoRect.width / source.width, videoRect.height / source.height)
      : objectFit === "contain"
        ? Math.min(videoRect.width / source.width, videoRect.height / source.height)
        : videoRect.width / source.width;

  const drawnW = source.width * scale;
  const drawnH = source.height * scale;
  const offsetX = videoRect.x + (videoRect.width - drawnW) / 2;
  const offsetY = videoRect.y + (videoRect.height - drawnH) / 2;

  const x = (rect.x - offsetX) / scale;
  const y = (rect.y - offsetY) / scale;
  const w = rect.width / scale;
  const h = rect.height / scale;

  // Snap to an even-aligned region of at least MIN_SAMPLE px. Chroma-subsampled
  // sources (yuv420p, i.e. every MP4 here) cannot be cropped to an odd or
  // single-pixel box — ffmpeg rejects the filter outright — and a one-pixel
  // strip is a poor luminance estimate anyway.
  const w2 = Math.max(MIN_SAMPLE, even(w));
  const h2 = Math.max(MIN_SAMPLE, even(h));
  const iw = Math.min(even(source.width), w2);
  const ih = Math.min(even(source.height), h2);
  const ix = clampEven(x, 0, source.width - iw);
  const iy = clampEven(y, 0, source.height - ih);
  return { x: ix, y: iy, width: iw, height: ih };
}

const MIN_SAMPLE = 4;

function even(value: number): number {
  return Math.max(0, Math.round(value / 2) * 2);
}

function clampEven(value: number, min: number, max: number): number {
  return even(Math.max(min, Math.min(max, value)));
}

/** Mean sRGB of a region of one video frame, via a crop-and-scale to 1×1. */
async function sampleRegionColor(
  videoPath: string,
  atSeconds: number,
  region: Rect,
  ffmpegPath = process.env["HYPERFRAMES_FFMPEG_PATH"] ?? "ffmpeg",
): Promise<{ r: number; g: number; b: number }> {
  const crop = `crop=${Math.round(region.width)}:${Math.round(region.height)}:${Math.round(region.x)}:${Math.round(region.y)}`;
  const { stdout } = await exec(
    ffmpegPath,
    [
      "-loglevel",
      "error",
      "-ss",
      String(atSeconds),
      "-i",
      videoPath,
      "-frames:v",
      "1",
      "-vf",
      `${crop},scale=1:1:flags=area`,
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ],
    { maxBuffer: 1024, encoding: "buffer" },
  );
  const buf = stdout as unknown as Buffer;
  return { r: buf[0] ?? 0, g: buf[1] ?? 0, b: buf[2] ?? 0 };
}

/**
 * The colour actually behind a piece of text: the sampled footage with every
 * covering fill composited over it, in DOM order.
 *
 * Modelling the scrim matters. Run 09's overlay type sits on
 * `rgba(10,16,31,.42)` over the footage, and judging it against the raw frame
 * would condemn the composition the spike scored highest. Run 17's glass panels
 * are the same construction with too little alpha to help — which is exactly the
 * distinction this composite makes visible.
 */
export function effectiveBackground(
  frame: FrameGeometry,
  el: MeasuredElement,
  footage: { r: number; g: number; b: number },
): { r: number; g: number; b: number } {
  let base = footage;
  const videoOrder = frame.video?.orderIndex ?? -1;
  for (const other of frame.elements) {
    if (other === el || other.tag === "video" || other.isTextLeaf) continue;
    // Only fills painted after the video are over it. `#stage` carries the
    // black backdrop *behind* the footage and must not be composited on top.
    if (other.orderIndex <= videoOrder) continue;
    if (other.effectiveOpacity <= 0.01) continue;
    if (!contains(other.rect, el.rect)) continue;
    const fill = parseCssColor(other.backgroundColor);
    if (!fill || fill.a === 0) continue;
    const alpha = fill.a * other.effectiveOpacity;
    base = {
      r: fill.r * alpha + base.r * (1 - alpha),
      g: fill.g * alpha + base.g * (1 - alpha),
      b: fill.b * alpha + base.b * (1 - alpha),
    };
  }
  return base;
}

function contains(outer: MeasuredElement["rect"], inner: MeasuredElement["rect"]): boolean {
  return (
    outer.x <= inner.x + 1 &&
    outer.y <= inner.y + 1 &&
    outer.x + outer.width >= inner.x + inner.width - 1 &&
    outer.y + outer.height >= inner.y + inner.height - 1
  );
}

// same filter-chain shape, over text elements.
// fallow-ignore-next-line complexity
export async function checkFootageContrast(
  ctx: ValidationContext,
  thresholds: ContrastThresholds = {},
): Promise<Finding[]> {
  if (!ctx.geometry || ctx.sourceVideoPath === null) return [];
  const minRatio = thresholds.minRatio ?? 3.0;
  const visibleOpacity = thresholds.visibleOpacity ?? 0.15;

  const source = await probeVideoSize(ctx.sourceVideoPath);
  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const frame of ctx.geometry) {
    const video = frame.video;
    if (!video || video.opacity <= visibleOpacity) continue;

    for (const el of frame.elements) {
      if (!el.isTextLeaf || el.text === null) continue;
      if (el.effectiveOpacity <= visibleOpacity) continue;
      if (el.rect.width <= 0 || el.rect.height <= 0) continue;
      // Text that does not sit over the footage is judged by ordinary contrast
      // rules, not this one. Run 03 parks the video in a small box and sets its
      // type on white beside it — nothing about that is a footage problem.
      if (!intersects(el.rect, video.rect)) continue;

      const key = el.domId ?? `${el.tag}:${el.text.slice(0, 24)}`;
      if (seen.has(key)) continue;

      const footage = await sampleFootageUnder(ctx.sourceVideoPath, frame, el.rect, source);
      if (!footage) continue;
      const behind = effectiveBackground(frame, el, footage);
      const fg = parseCssColor(el.color);
      if (!fg) continue;

      const ratio = contrastRatio(
        relativeLuminance(fg.r, fg.g, fg.b),
        relativeLuminance(behind.r, behind.g, behind.b),
      );
      if (ratio >= minRatio) continue;

      seen.add(key);
      findings.push({
        rule: "footage_contrast_low",
        severity: "warning",
        ref: { domId: el.domId, hfId: el.hfId },
        at: frame.at,
        message:
          `"${el.text.slice(0, 40)}" sits at ${ratio.toFixed(2)}:1 against the footage (and any ` +
          `scrim over it) behind it ` +
          `at ${frame.at.toFixed(2)}s (floor ${minRatio}:1). Declared colours pass; the actual ` +
          `frame does not — this is the dark-panel-on-a-black-shirt failure from runs 07 and 17.`,
        evidence: {
          contrastRatio: ratio,
          textColor: el.color,
          sampledFootageRgb: footage,
          compositedBackgroundRgb: behind,
          rect: el.rect,
        },
      });
    }

    findings.push(...(await checkPanelVisibility(ctx, frame, source, thresholds, seen)));
  }
  return findings;
}

/**
 * The other half of run 17's failure: it is not only the type that vanishes,
 * it is the *panels*. A 10%-white glass surface over a dark shirt is a surface
 * nobody can see, so the composition reads as bare footage with floating words.
 *
 * Only bounded surfaces are judged. A full-frame translucent fill is a scrim —
 * its job is to darken the footage, not to be seen — and run 09's overlay
 * treatment depends on exactly that.
 */
// a filter chain: each guard rejects one class
// of element that is not a designed surface, and each is independently meaningful.
// fallow-ignore-next-line complexity
async function checkPanelVisibility(
  ctx: ValidationContext,
  frame: FrameGeometry,
  source: { width: number; height: number },
  thresholds: ContrastThresholds,
  seen: Set<string>,
): Promise<Finding[]> {
  const minSurfaceRatio = thresholds.minSurfaceRatio ?? 1.5;
  const video = frame.video;
  if (!video || ctx.sourceVideoPath === null) return [];
  const stageArea = frame.stage.width * frame.stage.height;
  const findings: Finding[] = [];

  for (const el of frame.elements) {
    if (el.isTextLeaf || el.tag === "video") continue;
    if (el.orderIndex <= video.orderIndex) continue;
    if (el.effectiveOpacity <= (thresholds.visibleOpacity ?? 0.15)) continue;
    if (!intersects(el.rect, video.rect)) continue;

    const area = el.rect.width * el.rect.height;
    if (area >= stageArea * 0.85) continue; // a scrim, not a surface
    if (area < 10_000) continue; // too small to be a panel
    if (el.borderRadiusPx <= 0) continue; // a designed surface has a shape

    const fill = parseCssColor(el.backgroundColor);
    if (!fill || fill.a <= 0 || fill.a >= 0.98) continue;

    const key = `panel:${el.domId ?? el.classNames.join(".")}`;
    if (seen.has(key)) continue;

    const footage = await sampleFootageUnder(ctx.sourceVideoPath, frame, el.rect, source);
    if (!footage) continue;
    const alpha = fill.a * el.effectiveOpacity;
    const composited = {
      r: fill.r * alpha + footage.r * (1 - alpha),
      g: fill.g * alpha + footage.g * (1 - alpha),
      b: fill.b * alpha + footage.b * (1 - alpha),
    };
    const ratio = contrastRatio(
      relativeLuminance(composited.r, composited.g, composited.b),
      relativeLuminance(footage.r, footage.g, footage.b),
    );
    if (ratio >= minSurfaceRatio) continue;

    seen.add(key);
    findings.push({
      rule: "footage_contrast_low",
      severity: "warning",
      ref: { domId: el.domId, hfId: el.hfId, selector: el.classNames.map((c) => `.${c}`).join("") },
      at: frame.at,
      message:
        `the ${el.classNames.join(".") || el.tag} panel at ${frame.at.toFixed(2)}s separates from ` +
        `the footage behind it by only ${ratio.toFixed(2)}:1 (floor ${minSurfaceRatio}:1). ` +
        `This is the glass-over-dark-clothing failure from runs 07 and 17 — the surface is ` +
        `there in the markup and absent on screen.`,
      evidence: {
        fillColor: el.backgroundColor,
        sampledFootageRgb: footage,
        compositedPanelRgb: composited,
        contrastRatio: ratio,
        rect: el.rect,
      },
    });
  }
  return findings;
}

/** Mean footage colour under a stage-space rect at this frame's time. */
async function sampleFootageUnder(
  videoPath: string,
  frame: FrameGeometry,
  rect: Rect,
  source: { width: number; height: number },
): Promise<{ r: number; g: number; b: number } | null> {
  const video = frame.video;
  if (!video) return null;
  const region = mapToSourcePixels(rect, video.rect, video.objectFit, source);
  if (!region) return null;
  return sampleRegionColor(videoPath, frame.at, region);
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function probeVideoSize(path: string): Promise<{ width: number; height: number }> {
  const probe = process.env["HYPERFRAMES_FFPROBE_PATH"] ?? "ffprobe";
  const { stdout } = await exec(probe, [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0:s=x",
    path,
  ]);
  const [w, h] = String(stdout).trim().split("x");
  return { width: Number(w), height: Number(h) };
}
