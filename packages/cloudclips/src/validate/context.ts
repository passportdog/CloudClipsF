/**
 * The facts every validator reasons over, gathered once.
 *
 * Three sources, each the authority for a different kind of question:
 *   • the SDK composition — what elements exist, what they say, when they play
 *   • the timeline trace   — what actually moves, including helper-authored motion
 *   • measured geometry    — how big it renders and where, which only a browser knows
 *
 * Geometry is optional. Rules that need it declare so and are reported as
 * skipped rather than silently passing when it is absent.
 */

import type { Composition } from "@hyperframes/sdk";
import { traceTimeline, type TimelineTrace } from "../timeline/trace.js";
import type { FrameGeometry } from "../measure/geometry.js";
import type { Transcript } from "../transcript.js";
import type { RecordedException } from "./types.js";

/** A timed element on a track — a clip in the editing sense. */
export interface ClipInfo {
  readonly hfId: string;
  readonly domId: string | null;
  readonly cardId: string | null;
  readonly start: number;
  readonly end: number;
  readonly duration: number;
  readonly trackIndex: number | null;
  readonly tag: string;
}

/** Visible text carried by one element. */
export interface TextItem {
  readonly hfId: string;
  readonly domId: string | null;
  readonly text: string;
  /** Enclosing clip's window, when the element sits inside one. */
  readonly window: { readonly start: number; readonly end: number } | null;
}

export interface ValidationContext {
  readonly html: string;
  readonly composition: Composition;
  readonly transcript: Transcript;
  readonly trace: TimelineTrace;
  readonly clips: readonly ClipInfo[];
  readonly texts: readonly TextItem[];
  readonly stage: { readonly width: number; readonly height: number };
  readonly portrait: boolean;
  readonly compositionDuration: number;
  /** Measured frames, keyed by the timestamp they were taken at. */
  readonly geometry: readonly FrameGeometry[] | null;
  /** Absolute path to the source footage, for luminance sampling. */
  readonly sourceVideoPath: string | null;
  readonly exceptions: readonly RecordedException[];
}

export interface BuildContextInput {
  readonly composition: Composition;
  readonly transcript: Transcript;
  readonly geometry?: readonly FrameGeometry[] | null;
  readonly sourceVideoPath?: string | null;
  readonly exceptions?: readonly RecordedException[];
}

// gathers every fact the validators share in one
// pass; the alternative is several traversals of the same element tree.
// fallow-ignore-next-line complexity
export function buildValidationContext(input: BuildContextInput): ValidationContext {
  const { composition } = input;
  const html = composition.serialize();
  const elements = composition.getElements();
  const timings = composition.getElementTimings();

  const stageEl = elements.find((e) => e.attributes["data-composition-id"] !== undefined);
  const width = Number(stageEl?.attributes["data-width"] ?? 1080);
  const height = Number(stageEl?.attributes["data-height"] ?? 1920);
  const compositionDuration = Number(stageEl?.attributes["data-duration"] ?? 0);

  const clips: ClipInfo[] = [];
  for (const el of elements) {
    if (el.start === null) continue;
    if (el.attributes["data-composition-id"] !== undefined) continue; // the stage itself
    const timing = timings[el.id];
    const start = timing?.enterAt ?? el.start;
    const end = timing?.exitAt ?? el.start;
    clips.push({
      hfId: el.id,
      domId: el.attributes["id"] ?? null,
      cardId: el.attributes["data-card-id"] ?? null,
      start,
      end,
      duration: Math.max(0, end - start),
      trackIndex: el.trackIndex,
      tag: el.tag,
    });
  }

  // A text item belongs to the innermost clip that contains it, so a finding
  // about a word can name the moment it is on screen.
  const clipByHfId = new Map(clips.map((c) => [c.hfId, c]));
  const texts: TextItem[] = [];
  const visit = (node: (typeof elements)[number], window: ClipInfo | null): void => {
    const own = clipByHfId.get(node.id) ?? window;
    const text = node.text?.trim();
    // Only leaves carry a claim; a container's text snapshot is its children's.
    if (text && node.children.length === 0) {
      texts.push({
        hfId: node.id,
        domId: node.attributes["id"] ?? null,
        text,
        window: own ? { start: own.start, end: own.end } : null,
      });
    }
    for (const child of node.children) visit(child, own);
  };
  for (const root of composition.getRootElements()) visit(root, null);

  return {
    html,
    composition,
    transcript: input.transcript,
    trace: traceTimeline(html),
    clips,
    texts,
    stage: { width, height },
    portrait: height > width,
    compositionDuration,
    geometry: input.geometry ?? null,
    sourceVideoPath: input.sourceVideoPath ?? null,
    exceptions: input.exceptions ?? [],
  };
}
