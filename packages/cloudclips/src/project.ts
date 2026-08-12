/**
 * The CloudClips project layer.
 *
 * BOUNDARY (see STAGE_1_NOTES.md §2). CloudClips owns: project identity, the
 * source-video reference, the transcript and its word timestamps, where the
 * composition lives, the origin-tagged edit log, the save/reopen lifecycle, and
 * export records. HyperFrames owns: the composition source, canvas/preview,
 * layers, timing, keyframes, element properties, and rendering.
 *
 * There is no duplicated state. Everything inside the composition is read
 * through the SDK session and written through `dispatch()`; the project record
 * holds only references (paths, ids, counts) and never a second copy of
 * composition content. The one write CloudClips performs on composition HTML is
 * ingest normalisation, which happens once, before the file becomes project
 * state — see `src/timeline/flatten.ts`.
 */

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import {
  openComposition,
  ORIGIN_LOCAL,
  type Composition,
  type EditOp,
  type JsonPatchOp,
} from "@hyperframes/sdk";
import { createFsAdapter } from "@hyperframes/sdk/adapters/fs";
import { flattenTimeline } from "./timeline/flatten.js";
import { traceTimeline, type TimelineTrace } from "./timeline/trace.js";
import { parseTranscript, type Transcript, type TranscriptWord } from "./transcript.js";
import type { RecordedException } from "./validate/types.js";

/** Origin tag for edits a human made (Studio, or a user-initiated dispatch). */
export const ORIGIN_USER = ORIGIN_LOCAL;
/** Origin tag for edits the Director agent made. Kept distinct so the log, the
 *  undo stack, and the critic can tell human intent from agent intent. */
export const ORIGIN_AGENT = "cloudclips:agent";

export const PROJECT_FILE = "cloudclips.json";
const HISTORY_FILE = join(".cloudclips", "history.jsonl");

export interface NormalizationRecord {
  /** Did ingest flatten the timeline into individually addressable calls? */
  readonly applied: boolean;
  /** Refusal code when it did not — see FlattenRefusal. */
  readonly code?: string;
  readonly reason?: string;
  readonly tweenCount?: number;
}

export interface ExportRecord {
  readonly path: string;
  readonly at: string;
  readonly durationSeconds: number | null;
  readonly bytes: number | null;
}

export interface ProjectRecord {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly source: {
    /** Project-relative path to the footage this edit is cut against. */
    readonly video: string;
    readonly transcript: string;
    readonly allowedTerms: readonly string[];
  };
  readonly composition: {
    /** Project-relative path — HyperFrames owns the file's contents. */
    readonly path: string;
    readonly normalization: NormalizationRecord;
  };
  /**
   * Warnings a human has decided to accept, with their reasons. Project state,
   * not validator configuration: the same rule can be right for one edit and
   * wrong for the next, and the record has to say who allowed what and why.
   */
  readonly exceptions: readonly RecordedException[];
  readonly exports: readonly ExportRecord[];
}

/** One persisted edit. `patches`/`inversePatches` are the SDK's, unmodified. */
export interface HistoryRecord {
  readonly seq: number;
  readonly at: string;
  readonly origin: string;
  readonly opTypes: readonly string[];
  readonly patches: readonly JsonPatchOp[];
  readonly inversePatches: readonly JsonPatchOp[];
  /** Free-form provenance — e.g. the Director instruction that produced it. */
  readonly note?: string;
}

export interface CreateProjectInput {
  readonly dir: string;
  readonly name: string;
  /** Composition HTML to adopt. Normalised on ingest, then owned by HyperFrames. */
  readonly compositionHtml: string;
  /** Project-relative path the composition is written to. Default "index.html". */
  readonly compositionPath?: string;
  /** Project-relative path of the source footage (already placed in the dir). */
  readonly sourceVideo: string;
  readonly transcript: readonly TranscriptWord[];
  readonly allowedTerms?: readonly string[];
  readonly exceptions?: readonly RecordedException[];
}

/** An open editing session: the project record plus its live SDK composition. */
export interface ProjectSession {
  readonly dir: string;
  readonly record: ProjectRecord;
  readonly composition: Composition;
  readonly transcript: Transcript;
  /** Resolved motion read-model for the composition as currently open. */
  trace(): TimelineTrace;
  /** Dispatch a human edit. */
  dispatchUser(op: EditOp, note?: string): void;
  /** Dispatch an agent edit. Kept separate so provenance is never guessed. */
  dispatchAgent(op: EditOp, note?: string): void;
  /** Structural digest — stable across formatting, sensitive to real content. */
  digest(): string;
  /** Drain the SDK persist queue and flush the project record to disk. */
  save(): Promise<void>;
  /** Save, then release the session. */
  close(): Promise<void>;
  /** The persisted, origin-tagged edit log. */
  readHistory(): Promise<HistoryRecord[]>;
  /** Record a produced MP4 against the project. */
  recordExport(entry: ExportRecord): Promise<void>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function projectId(name: string, createdAt: string): string {
  return createHash("sha256").update(`${name}\n${createdAt}`).digest("hex").slice(0, 16);
}

/**
 * Adopt a composition into a new project directory.
 *
 * Ingest normalisation runs here and only here: the timeline is flattened into
 * literal, individually addressable calls when that is provably equivalent, and
 * the outcome (applied, or refused with a reason) is recorded on the project so
 * a later revision failure is explainable rather than mysterious.
 */
export async function createProject(input: CreateProjectInput): Promise<ProjectRecord> {
  const compositionPath = input.compositionPath ?? "index.html";
  await mkdir(join(input.dir, ".cloudclips"), { recursive: true });

  const flat = flattenTimeline(input.compositionHtml);
  const html = flat.ok ? flat.html : input.compositionHtml;
  const normalization: NormalizationRecord = flat.ok
    ? { applied: true, tweenCount: flat.tweenCount }
    : { applied: false, code: flat.code, reason: flat.reason };

  await writeFile(join(input.dir, compositionPath), html, "utf8");
  await writeFile(
    join(input.dir, "transcript.json"),
    JSON.stringify(input.transcript, null, 2),
    "utf8",
  );

  const createdAt = nowIso();
  const record: ProjectRecord = {
    schemaVersion: 1,
    id: projectId(input.name, createdAt),
    name: input.name,
    createdAt,
    source: {
      video: input.sourceVideo,
      transcript: "transcript.json",
      allowedTerms: [...(input.allowedTerms ?? [])],
    },
    composition: { path: compositionPath, normalization },
    exceptions: [...(input.exceptions ?? [])],
    exports: [],
  };
  await writeFile(join(input.dir, PROJECT_FILE), JSON.stringify(record, null, 2), "utf8");
  return record;
}

/**
 * Open a project for editing. The SDK owns history and auto-save (fs adapter);
 * CloudClips additionally persists every patch to an origin-tagged log, because
 * the SDK's undo stack is in-memory and does not survive a reopen.
 */
export async function openProject(dir: string): Promise<ProjectSession> {
  const record = JSON.parse(await readFile(join(dir, PROJECT_FILE), "utf8")) as ProjectRecord;
  const compositionPath = record.composition.path;
  const html = await readFile(join(dir, compositionPath), "utf8");

  const words = JSON.parse(
    await readFile(join(dir, record.source.transcript), "utf8"),
  ) as TranscriptWord[];
  const transcript = parseTranscript(words, { allowedTerms: record.source.allowedTerms });

  const persist = createFsAdapter({ root: dir });
  const composition = await openComposition(html, {
    persist,
    persistPath: basename(compositionPath),
    trackedOrigins: [ORIGIN_USER, ORIGIN_AGENT],
  });

  let seq = (await readHistoryFile(dir)).length;
  let pendingNote: string | undefined;
  let historyWrites: Promise<void> = Promise.resolve();
  let currentRecord = record;

  const unsubscribe = composition.on("patch", (event) => {
    const origin =
      typeof event.origin === "string" ? event.origin : String(event.origin ?? "unknown");
    const entry: HistoryRecord = {
      seq: seq++,
      at: nowIso(),
      origin,
      opTypes: event.opTypes,
      patches: event.patches,
      inversePatches: event.inversePatches,
      ...(pendingNote === undefined ? {} : { note: pendingNote }),
    };
    pendingNote = undefined;
    historyWrites = historyWrites.then(() =>
      appendFile(join(dir, HISTORY_FILE), `${JSON.stringify(entry)}\n`, "utf8"),
    );
  });

  const dispatchWith = (origin: string) => (op: EditOp, note?: string) => {
    pendingNote = note;
    composition.dispatch(op, { origin });
  };

  const session: ProjectSession = {
    dir,
    get record() {
      return currentRecord;
    },
    composition,
    transcript,
    trace() {
      return traceTimeline(composition.serialize());
    },
    dispatchUser: dispatchWith(ORIGIN_USER),
    dispatchAgent: dispatchWith(ORIGIN_AGENT),
    digest() {
      return compositionDigest(composition);
    },
    async save() {
      await composition.flush();
      await historyWrites;
      await writeFile(join(dir, PROJECT_FILE), JSON.stringify(currentRecord, null, 2), "utf8");
    },
    async close() {
      await session.save();
      unsubscribe();
      composition.dispose();
    },
    readHistory() {
      return readHistoryFile(dir);
    },
    async recordExport(entry) {
      currentRecord = { ...currentRecord, exports: [...currentRecord.exports, entry] };
      await session.save();
    },
  };

  return session;
}

async function readHistoryFile(dir: string): Promise<HistoryRecord[]> {
  let text: string;
  try {
    text = await readFile(join(dir, HISTORY_FILE), "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as HistoryRecord);
}

/**
 * Structural digest of an open composition.
 *
 * Deliberately not a hash of the HTML bytes: serializer formatting, attribute
 * order and entity encoding are not content, and a save/reopen check that trips
 * on them proves nothing. This hashes what a viewer would notice — element
 * identity, text, inline styles, classes, timing — plus the resolved timeline
 * call trace, which is the only representation that covers helper-authored motion.
 */
export function compositionDigest(composition: Composition): string {
  const elements = composition.getElements().map((el) => ({
    id: el.attributes["id"] ?? null,
    hfId: el.id,
    tag: el.tag,
    text: el.text,
    classNames: [...el.classNames].sort(),
    styles: Object.fromEntries(Object.entries(el.inlineStyles).sort()),
    attributes: Object.fromEntries(
      Object.entries(el.attributes)
        .filter(([k]) => k !== "id")
        .sort(),
    ),
  }));
  const timings = composition.getElementTimings();
  let trace: unknown = null;
  try {
    trace = traceTimeline(composition.serialize()).calls;
  } catch {
    trace = "untraceable";
  }
  return createHash("sha256").update(JSON.stringify({ elements, timings, trace })).digest("hex");
}
