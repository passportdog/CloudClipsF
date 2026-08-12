/**
 * Timeline flattener — CloudClips ingest normalisation.
 *
 * Rewrites a composition's timeline script as a flat sequence of literal
 * `tl.<method>(selector, …, position)` calls so that every tween becomes
 * individually addressable by the SDK's existing GSAP ops. See STAGE_1_NOTES.md
 * §1.3 for why: helper-authored tweens (`pop(sel, t, d)`) collapse into
 * `__unresolved__` animation ids and cannot be revised without rewriting the
 * shared helper body.
 *
 * The rewrite is a *replay*, not a source transform: the flat script issues the
 * exact call sequence the original issued, with the arguments the original
 * resolved. Equivalence is proved by re-tracing the output and requiring a
 * byte-identical call trace — `flattenTimeline` refuses to return a script that
 * does not reproduce the trace.
 *
 * Safety gate: a composition is only flattenable when its timeline script does
 * nothing but build the timeline. Build-time DOM construction, object tween
 * targets, and function-valued tween properties all make replay unsound, and
 * each is refused with a reason rather than approximated.
 */

import { parseHTML } from "linkedom";
import { analyzeFunctionSource } from "./fnSafety.js";
import {
  extractTimelineScript,
  traceTimeline,
  traceDiff,
  type SerializedValue,
  type TimelineTrace,
  type TracedCall,
} from "./trace.js";

export interface FlattenRefusal {
  readonly ok: false;
  readonly code:
    | "E_NO_TIMELINE_SCRIPT"
    | "E_BUILD_TIME_DOM"
    | "E_OBJECT_TARGET"
    | "E_FUNCTION_VALUE"
    | "E_UNRESOLVED_POSITION"
    | "E_TRACE_MISMATCH";
  readonly reason: string;
  /** Trace differences, when the refusal is E_TRACE_MISMATCH. */
  readonly diff?: readonly string[];
}

export interface FlattenSuccess {
  readonly ok: true;
  /** The composition HTML with its timeline script replaced. */
  readonly html: string;
  /** Number of tweens the flat script emits as literal, addressable calls. */
  readonly tweenCount: number;
  /** Timeline ids re-registered on window.__timelines. */
  readonly timelineIds: readonly string[];
}

export type FlattenResult = FlattenSuccess | FlattenRefusal;

/** Markers of build-time DOM work, which replay cannot reproduce. */
const DOM_BUILD_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdocument\s*\.\s*createElement\b/, "document.createElement"],
  [/\bdocument\s*\.\s*createTextNode\b/, "document.createTextNode"],
  [/\.\s*appendChild\b/, "appendChild"],
  [/\.\s*insertBefore\b/, "insertBefore"],
  [/\.\s*innerHTML\s*=/, "innerHTML assignment"],
  [/\.\s*textContent\s*=/, "textContent assignment"],
];

function findDomBuildWork(script: string): string | null {
  for (const [pattern, label] of DOM_BUILD_PATTERNS) {
    if (pattern.test(script)) return label;
  }
  return null;
}

/** Emit a JS literal for a serialized trace value. Refuses non-replayable values. */
// one branch per serialized value kind, mirroring
// trace.ts's serialize().
// fallow-ignore-next-line complexity
function emitValue(value: SerializedValue): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `[${value.map(emitValue).join(", ")}]`;

  const obj = value as Record<string, SerializedValue>;
  if ("__fn" in obj) {
    // GSAP function-based values replay fine as long as they carry no closure.
    const source = String(obj["__fn"]);
    const safety = analyzeFunctionSource(source);
    if (!safety.safe) {
      throw new UnrepresentableValue(
        "function value closing over script state",
        `${source.slice(0, 60)} (reads ${safety.freeIdentifiers.join(", ") || safety.parseError})`,
      );
    }
    return source;
  }
  if ("__element" in obj || "__nodelist" in obj) {
    throw new UnrepresentableValue("DOM node value", String(obj["__element"] ?? ""));
  }
  const entries = Object.keys(obj).map((k) => `${JSON.stringify(k)}: ${emitValue(obj[k]!)}`);
  return `{ ${entries.join(", ")} }`;
}

class UnrepresentableValue extends Error {
  constructor(
    readonly kind: string,
    readonly detail: string,
  ) {
    super(`${kind}: ${detail}`);
  }
}

function emitCall(call: TracedCall): string {
  const args = call.args.map(emitValue).join(", ");
  return `  tl.${call.method}(${args});`;
}

/** Build the flat replacement script from a trace. */
export function buildFlatScript(trace: TimelineTrace): string {
  const body = trace.calls.map(emitCall).join("\n");
  const registrations = trace.timelineIds
    .map((id) => `  window.__timelines[${JSON.stringify(id)}] = tl;`)
    .join("\n");
  return [
    "",
    "        (function () {",
    "  /* Flattened by CloudClips ingest — every tween is a literal, addressable call. */",
    "  var tl = window.gsap.timeline({ paused: true });",
    body,
    "  window.__timelines = window.__timelines || {};",
    registrations,
    "})();",
    "      ",
  ].join("\n");
}

/** Replace the composition's last inline <script> with `script`. */
function replaceTimelineScript(html: string, script: string): string {
  const { document } = parseHTML(html);
  const inline = Array.from(document.querySelectorAll("script")).filter(
    (s) => !s.getAttribute("src"),
  );
  const last = inline[inline.length - 1];
  if (!last) throw new Error("no inline script to replace");
  last.textContent = script;
  return `<!DOCTYPE html>\n${document.documentElement.outerHTML}`;
}

/**
 * Flatten a composition's timeline into literal, individually addressable calls.
 * Returns a refusal (never a best effort) when replay would not be faithful.
 */
export function flattenTimeline(html: string): FlattenResult {
  const script = extractTimelineScript(html);
  if (script === null || script.trim() === "") {
    return {
      ok: false,
      code: "E_NO_TIMELINE_SCRIPT",
      reason: "composition has no inline timeline script",
    };
  }

  const domWork = findDomBuildWork(script);
  if (domWork !== null) {
    return {
      ok: false,
      code: "E_BUILD_TIME_DOM",
      reason:
        `timeline script performs build-time DOM work (${domWork}); replaying only the ` +
        `gsap calls would drop it. Flattening is not safe for this composition.`,
    };
  }

  const trace = traceTimeline(html);

  const objectTarget = trace.tweens.find((t) => t.selector === null);
  if (objectTarget) {
    return {
      ok: false,
      code: "E_OBJECT_TARGET",
      reason:
        `tween #${objectTarget.index} (${objectTarget.method}) animates a non-selector target, ` +
        `which cannot be re-expressed as a literal call.`,
    };
  }

  const unresolvedPosition = trace.tweens.find((t) => t.position === null);
  if (unresolvedPosition) {
    return {
      ok: false,
      code: "E_UNRESOLVED_POSITION",
      reason:
        `tween #${unresolvedPosition.index} (${unresolvedPosition.method} on ` +
        `${unresolvedPosition.selector}) has no numeric timeline position.`,
    };
  }

  let flatScript: string;
  try {
    flatScript = buildFlatScript(trace);
  } catch (err) {
    if (err instanceof UnrepresentableValue) {
      return {
        ok: false,
        code: "E_FUNCTION_VALUE",
        reason:
          `timeline uses a ${err.kind} that closes over script state (${err.detail}); ` +
          `replaying it outside its original scope would change behaviour.`,
      };
    }
    throw err;
  }

  const flatHtml = replaceTimelineScript(html, flatScript);

  // The proof: the flattened composition must issue the identical call trace.
  const diff = traceDiff(trace, traceTimeline(flatHtml));
  if (diff.length > 0) {
    return {
      ok: false,
      code: "E_TRACE_MISMATCH",
      reason: "flattened timeline did not reproduce the original call trace",
      diff,
    };
  }

  return {
    ok: true,
    html: flatHtml,
    tweenCount: trace.tweens.length,
    timelineIds: trace.timelineIds,
  };
}
