/**
 * Timeline call trace — the CloudClips motion read-model.
 *
 * WHY THIS EXISTS (Gate 0 finding, see STAGE_1_NOTES.md §Gate 0):
 * The HyperFrames GSAP parser resolves a tween's identity statically. Spike
 * compositions author most of their motion through single-call helper wrappers
 * (`pop(sel, t, d)` → `tl.fromTo(sel, …, Q(t))`), whose target is a parameter,
 * so the parser collapses them into a handful of `__unresolved__` animation ids.
 * 19 of Run 09's ~125 tweens are individually addressable; the rest are not.
 *
 * A trace resolves the timeline the way the browser does — by executing the
 * composition's timeline script against a recording stub — so every tween is
 * observable with its final selector, vars and position. Nothing here mutates a
 * composition: this is a read-model for validators, the critic, and the
 * equivalence proof used by the flattener.
 *
 * Determinism: the script runs against the composition's own parsed DOM, with
 * Date/Math.random denied. A script that reaches for either is reported as
 * non-deterministic rather than traced.
 */

import { createContext, runInContext } from "node:vm";
import { parseHTML } from "linkedom";

/** One recorded call on the timeline, in authored order. */
export interface TracedCall {
  /** Timeline method: "fromTo" | "to" | "from" | "set" | "addLabel" | … */
  readonly method: string;
  /** Positional arguments, serialized to a comparable form. */
  readonly args: readonly SerializedValue[];
}

/**
 * A tween flattened into the shape validators and the critic care about.
 * Derived from TracedCall; `null` fields mean "not expressible as a constant".
 */
export interface TracedTween {
  /** Index into TimelineTrace.calls — the stable handle for this tween. */
  readonly index: number;
  readonly method: string;
  /** CSS selector when the target is a string; null for object targets. */
  readonly selector: string | null;
  /** Timeline position in seconds, when it resolved to a number. */
  readonly position: number | null;
  /** Tween duration in seconds (0 for `set`), when it resolved to a number. */
  readonly duration: number | null;
  readonly ease: string | null;
  /** The animated `to` vars (for fromTo: the second vars object). */
  readonly vars: Readonly<Record<string, SerializedValue>>;
  /** The `from` vars for fromTo/from, else null. */
  readonly fromVars: Readonly<Record<string, SerializedValue>> | null;
}

export interface TimelineTrace {
  readonly calls: readonly TracedCall[];
  readonly tweens: readonly TracedTween[];
  /** Timeline ids registered on window.__timelines. */
  readonly timelineIds: readonly string[];
  /** Methods recorded that this module does not model as tweens. */
  readonly unmodelledMethods: readonly string[];
}

export type SerializedValue =
  | string
  | number
  | boolean
  | null
  | { readonly __fn: string }
  | { readonly __element: string }
  | { readonly __nodelist: readonly string[] }
  | readonly SerializedValue[]
  | { readonly [k: string]: SerializedValue };

export class TimelineTraceError extends Error {
  constructor(
    message: string,
    readonly code:
      | "E_NO_TIMELINE_SCRIPT"
      | "E_SCRIPT_THREW"
      | "E_NONDETERMINISTIC"
      | "E_NO_TIMELINE_CREATED",
  ) {
    super(message);
    this.name = "TimelineTraceError";
  }
}

const TWEEN_METHODS = new Set(["to", "from", "fromTo", "set"]);
/** Methods that legitimately appear on a timeline and are not tweens. */
const KNOWN_NON_TWEEN_METHODS = new Set([
  "addLabel",
  "add",
  "call",
  "timeScale",
  "pause",
  "play",
  "seek",
  "progress",
  "eventCallback",
]);

/**
 * Extract the composition's inline timeline script — the last inline <script>
 * in document order, matching how the SDK's model picks the GSAP script.
 */
export function extractTimelineScript(html: string): string | null {
  const { document } = parseHTML(html);
  const inline = Array.from(document.querySelectorAll("script")).filter(
    (s) => !s.getAttribute("src"),
  );
  const last = inline[inline.length - 1];
  return last?.textContent ?? null;
}

/**
 * A Math whose `random` is denied. Math's own methods are non-enumerable, so
 * they have to be copied by name — a spread produces an empty object.
 */
function deterministicMath(denyRandom: () => never): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(Math)) {
    const value = (Math as unknown as Record<string, unknown>)[key];
    out[key] =
      typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(Math) : value;
  }
  out["random"] = denyRandom;
  return out;
}

// one branch per JS value kind a tween arg can be.
// fallow-ignore-next-line complexity
function serialize(value: unknown, seen = new Set<unknown>()): SerializedValue {
  if (value === null || value === undefined) return null;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return value as SerializedValue;
  if (t === "function") return { __fn: normalizeFnSource(String(value)) };
  if (t !== "object") return String(value);

  if (seen.has(value)) return "[circular]";
  seen.add(value);

  const node = value as { nodeType?: number; tagName?: string; id?: string };
  if (typeof node.nodeType === "number") {
    const tag = String(node.tagName ?? "node").toLowerCase();
    return { __element: node.id ? `${tag}#${node.id}` : tag };
  }
  if (Array.isArray(value)) return value.map((v) => serialize(v, seen));

  const out: Record<string, SerializedValue> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    out[key] = serialize((value as Record<string, unknown>)[key], seen);
  }
  return out;
}

/** Collapse insignificant whitespace so formatting churn is not a trace diff. */
function normalizeFnSource(src: string): string {
  return src.replace(/\s+/g, " ").trim();
}

function asRecord(v: SerializedValue | undefined): Record<string, SerializedValue> {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !("__fn" in v)
    ? (v as Record<string, SerializedValue>)
    : {};
}

function numberOrNull(v: SerializedValue | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// fromTo/from/to/set each place their vars and
// position at different argument indices.
// fallow-ignore-next-line complexity
function toTween(call: TracedCall, index: number): TracedTween | null {
  if (!TWEEN_METHODS.has(call.method)) return null;
  const [target, a, b, c] = call.args;
  const isFromTo = call.method === "fromTo";
  const fromVars = isFromTo ? asRecord(a) : call.method === "from" ? asRecord(a) : null;
  const vars = asRecord(isFromTo ? b : a);
  const position = numberOrNull(isFromTo ? c : b);
  const ease = typeof vars["ease"] === "string" ? vars["ease"] : null;
  const duration = call.method === "set" ? 0 : numberOrNull(vars["duration"]);

  return {
    index,
    method: call.method,
    selector: typeof target === "string" ? target : null,
    position,
    duration,
    ease,
    vars,
    fromVars: call.method === "to" ? null : fromVars,
  };
}

/**
 * Execute a composition's timeline script against a recording stub and return
 * the ordered call trace. The script sees the composition's own DOM, so
 * build-time DOM work (element splitting, generated bars) behaves as authored.
 */
// builds the whole sandbox (stub timeline, denied
// globals, DOM) in one place so the execution environment is readable as a unit.
// fallow-ignore-next-line complexity
export function traceTimeline(html: string): TimelineTrace {
  const script = extractTimelineScript(html);
  if (script === null || script.trim() === "") {
    throw new TimelineTraceError(
      "composition has no inline timeline script",
      "E_NO_TIMELINE_SCRIPT",
    );
  }

  const { document, window: domWindow } = parseHTML(html);
  const calls: TracedCall[] = [];
  const timelineIds: string[] = [];
  let timelineCreated = false;

  const makeTimeline = (): Record<string, unknown> => {
    timelineCreated = true;
    const tl: Record<string, unknown> = {};
    const record =
      (method: string) =>
      (...args: unknown[]): unknown => {
        calls.push({ method, args: args.map((a) => serialize(a)) });
        return tl;
      };
    for (const m of [...TWEEN_METHODS, ...KNOWN_NON_TWEEN_METHODS]) tl[m] = record(m);
    // Anything the composition reaches for that we did not pre-stub is still
    // recorded (and surfaces as an unmodelled method) rather than throwing.
    return new Proxy(tl, {
      get(t, prop: string) {
        if (prop in t) return t[prop];
        if (typeof prop !== "string") return undefined;
        const fn = record(prop);
        t[prop] = fn;
        return fn;
      },
      has: () => true,
    });
  };

  const gsap = {
    timeline: () => makeTimeline(),
    registerPlugin: () => {},
    set: () => {},
    utils: { toArray: (v: unknown) => (Array.isArray(v) ? v : [v]) },
  };

  const deny = (what: string) => () => {
    throw new TimelineTraceError(
      `composition timeline script called ${what}, which is non-deterministic`,
      "E_NONDETERMINISTIC",
    );
  };

  const sandboxWindow: Record<string, unknown> = {
    gsap,
    __timelines: {} as Record<string, unknown>,
    document,
    getComputedStyle: domWindow.getComputedStyle?.bind(domWindow) ?? (() => ({})),
    devicePixelRatio: 1,
    innerWidth: 1080,
    innerHeight: 1920,
  };

  const context = createContext({
    window: sandboxWindow,
    globalThis: sandboxWindow,
    document,
    gsap,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    Math: deterministicMath(deny("Math.random")),
    Date: new Proxy(Date, { construct: deny("new Date()"), apply: deny("Date()") }),
    requestAnimationFrame: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => {},
    Node: domWindow.Node,
    Element: domWindow.Element,
    HTMLElement: domWindow.HTMLElement,
  });
  (context as { self?: unknown }).self = sandboxWindow;

  try {
    runInContext(script, context, { timeout: 10_000 });
  } catch (err) {
    if (err instanceof TimelineTraceError) throw err;
    throw new TimelineTraceError(
      `timeline script threw: ${err instanceof Error ? err.message : String(err)}`,
      "E_SCRIPT_THREW",
    );
  }

  if (!timelineCreated) {
    throw new TimelineTraceError(
      "timeline script never called gsap.timeline()",
      "E_NO_TIMELINE_CREATED",
    );
  }

  const registry = sandboxWindow["__timelines"] as Record<string, unknown>;
  timelineIds.push(...Object.keys(registry ?? {}));

  const tweens: TracedTween[] = [];
  const unmodelled = new Set<string>();
  calls.forEach((call, i) => {
    const tween = toTween(call, i);
    if (tween) tweens.push(tween);
    else if (!KNOWN_NON_TWEEN_METHODS.has(call.method)) unmodelled.add(call.method);
  });

  return { calls, tweens, timelineIds, unmodelledMethods: [...unmodelled].sort() };
}

/**
 * Structural equality of two traces — the equivalence proof used whenever a
 * CloudClips transform rewrites a timeline script.
 */
export function tracesEqual(a: TimelineTrace, b: TimelineTrace): boolean {
  return traceDiff(a, b).length === 0;
}

/** Human-readable differences between two traces; empty when equivalent. */
export function traceDiff(a: TimelineTrace, b: TimelineTrace): string[] {
  const diffs: string[] = [];
  if (a.calls.length !== b.calls.length) {
    diffs.push(`call count ${a.calls.length} vs ${b.calls.length}`);
  }
  const n = Math.min(a.calls.length, b.calls.length);
  for (let i = 0; i < n; i++) {
    const x = a.calls[i]!;
    const y = b.calls[i]!;
    if (x.method !== y.method) diffs.push(`call ${i}: method ${x.method} vs ${y.method}`);
    const xa = JSON.stringify(x.args);
    const ya = JSON.stringify(y.args);
    if (xa !== ya) diffs.push(`call ${i} (${x.method}): args ${xa} vs ${ya}`);
  }
  if (JSON.stringify([...a.timelineIds].sort()) !== JSON.stringify([...b.timelineIds].sort())) {
    diffs.push(`timeline ids ${a.timelineIds.join(",")} vs ${b.timelineIds.join(",")}`);
  }
  return diffs;
}
