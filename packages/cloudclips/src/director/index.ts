/**
 * The Director — CloudClips' revision contract.
 *
 * Deliberately thin. It defines no op types, no command system and no second
 * persistence path: a revision is resolved into existing `EditOp`s and pushed
 * through the SDK session's `dispatch()` under an agent origin. Everything the
 * SDK already does with an edit — validation, patch/inverse-patch emission,
 * undo, auto-save — happens unchanged.
 *
 * The layer that matters is *resolution*. A revision arrives naming things the
 * way a human names them ("make the EDITABLE slam hold 0.4s longer"): an author
 * id and an intent. Turning that into ops means finding the element, finding the
 * tweens on it, and deciding what "hold longer" does to a timeline — and doing
 * it in a way that fails loudly when the target has moved or gone, rather than
 * editing the wrong thing.
 *
 * The model seam is above this: a language model turns prose into
 * `RevisionIntent` objects. Everything from the intent down is deterministic and
 * unit-testable, which is what makes an agent revision reviewable.
 */

import type { Composition, EditOp } from "@hyperframes/sdk";
import { traceTimeline, type TracedTween } from "../timeline/trace.js";

/**
 * What a revision asks for. Each variant is small enough that a reviewer can
 * tell what it will do before it runs.
 */
export type RevisionIntent =
  /** Replace an element's text. */
  | { readonly kind: "setText"; readonly target: string; readonly value: string }
  /** Restyle an element. */
  | {
      readonly kind: "setStyle";
      readonly target: string;
      readonly styles: Readonly<Record<string, string | null>>;
    }
  /** Move an element on the canvas. */
  | {
      readonly kind: "moveElement";
      readonly target: string;
      readonly x: number;
      readonly y: number;
    }
  /** Make the animation *on* an element run longer or shorter. */
  | {
      readonly kind: "retimeTween";
      readonly target: string;
      readonly bySeconds?: number;
      readonly toSeconds?: number;
      /** Disambiguate when an element has several tweens. */
      readonly atSeconds?: number;
    }
  /**
   * Keep a beat on screen longer: extend the clip that contains the element and
   * push its exit animation back by the same amount, so the moment holds
   * instead of the animation slowing down.
   */
  | { readonly kind: "holdLonger"; readonly target: string; readonly bySeconds: number }
  /** Move a clip on the timeline. */
  | {
      readonly kind: "retimeClip";
      readonly target: string;
      readonly start?: number;
      readonly duration?: number;
    };

export interface RevisionRequest {
  /** The human instruction this revision came from — recorded, never parsed here. */
  readonly instruction: string;
  readonly intents: readonly RevisionIntent[];
}

export interface RevisionProblem {
  readonly intent: RevisionIntent;
  readonly code:
    | "E_TARGET_NOT_FOUND"
    | "E_NO_TWEEN_ON_TARGET"
    | "E_AMBIGUOUS_TWEEN"
    | "E_NO_CLIP_FOR_TARGET"
    | "E_OP_REJECTED";
  readonly message: string;
}

export interface RevisionPlan {
  readonly ops: readonly EditOp[];
  readonly problems: readonly RevisionProblem[];
  /** True when every intent resolved. A partial plan is not dispatched. */
  readonly complete: boolean;
}

/**
 * Resolve a revision against the composition as it is right now.
 *
 * Nothing is dispatched. A caller can show the plan, or a test can assert on it,
 * before anything is written.
 */
export function planRevision(composition: Composition, request: RevisionRequest): RevisionPlan {
  const ops: EditOp[] = [];
  const problems: RevisionProblem[] = [];
  const trace = traceTimeline(composition.serialize());
  const animationIds = [...composition.getAllAnimationIds()];

  for (const intent of request.intents) {
    const resolved = resolveIntent(composition, trace.tweens, animationIds, intent);
    if ("problem" in resolved) {
      problems.push(resolved.problem);
      continue;
    }
    for (const op of resolved.ops) {
      const can = composition.can(op);
      if (!can.ok) {
        problems.push({
          intent,
          code: "E_OP_REJECTED",
          message: `${op.type} rejected by the SDK: ${can.code} ${can.message}`,
        });
      } else {
        ops.push(op);
      }
    }
  }

  return { ops, problems, complete: problems.length === 0 };
}

export interface RevisionResult {
  readonly plan: RevisionPlan;
  /** Ops actually dispatched — empty when the plan was incomplete. */
  readonly applied: readonly EditOp[];
  readonly refused: boolean;
}

export interface ApplyRevisionOptions {
  /** Origin tag for the dispatch. */
  readonly origin: unknown;
  /**
   * Apply the ops that did resolve even when some did not. Off by default: a
   * half-applied revision is worse than a refused one, because the human then
   * has to work out which half happened.
   */
  readonly allowPartial?: boolean;
}

/**
 * Plan and dispatch a revision as one batch, so the whole revision is a single
 * undo step and a single patch event.
 */
export function applyRevision(
  composition: Composition,
  request: RevisionRequest,
  opts: ApplyRevisionOptions,
): RevisionResult {
  const plan = planRevision(composition, request);
  if (!plan.complete && !opts.allowPartial) {
    return { plan, applied: [], refused: true };
  }
  if (plan.ops.length === 0) return { plan, applied: [], refused: !plan.complete };

  composition.batch(
    () => {
      for (const op of plan.ops) composition.dispatch(op, { origin: opts.origin });
    },
    { origin: opts.origin },
  );

  return { plan, applied: plan.ops, refused: false };
}

// ─── Resolution ───────────────────────────────────────────────────────────────

type Resolution = { ops: EditOp[] } | { problem: RevisionProblem };

// one arm per intent kind; this switch is the
// revision vocabulary and is meant to be read end to end.
// fallow-ignore-next-line complexity
function resolveIntent(
  composition: Composition,
  tweens: readonly TracedTween[],
  animationIds: readonly string[],
  intent: RevisionIntent,
): Resolution {
  const hfId = resolveElement(composition, intent.target);
  if (hfId === null) {
    return {
      problem: {
        intent,
        code: "E_TARGET_NOT_FOUND",
        message: `no element with id "${stripHash(intent.target)}" in this composition`,
      },
    };
  }

  switch (intent.kind) {
    case "setText":
      return { ops: [{ type: "setText", target: hfId, value: intent.value }] };

    case "setStyle":
      return { ops: [{ type: "setStyle", target: hfId, styles: { ...intent.styles } }] };

    case "moveElement":
      return { ops: [{ type: "moveElement", target: hfId, x: intent.x, y: intent.y }] };

    case "retimeClip": {
      const timing: { start?: number; duration?: number } = {};
      if (intent.start !== undefined) timing.start = intent.start;
      if (intent.duration !== undefined) timing.duration = intent.duration;
      return { ops: [{ type: "setTiming", target: hfId, ...timing }] };
    }

    case "retimeTween":
      return resolveRetimeTween(tweens, animationIds, intent);

    case "holdLonger":
      return resolveHoldLonger(composition, tweens, animationIds, intent, hfId);
  }
}

function resolveRetimeTween(
  tweens: readonly TracedTween[],
  animationIds: readonly string[],
  intent: Extract<RevisionIntent, { kind: "retimeTween" }>,
): Resolution {
  const selector = `#${stripHash(intent.target)}`;
  const candidates = tweens.filter(
    (t) =>
      t.selector === selector &&
      t.duration !== null &&
      t.duration > 0 &&
      (intent.atSeconds === undefined || Math.abs((t.position ?? -1) - intent.atSeconds) < 0.05),
  );

  if (candidates.length === 0) {
    return {
      problem: {
        intent,
        code: "E_NO_TWEEN_ON_TARGET",
        message:
          `${selector} has no timed tween` +
          (intent.atSeconds === undefined ? "" : ` at ${intent.atSeconds}s`),
      },
    };
  }
  if (candidates.length > 1) {
    return {
      problem: {
        intent,
        code: "E_AMBIGUOUS_TWEEN",
        message:
          `${selector} has ${candidates.length} tweens (at ` +
          `${candidates.map((t) => t.position?.toFixed(2)).join(", ")}s). ` +
          `Pass atSeconds to say which one.`,
      },
    };
  }

  const tween = candidates[0]!;
  const animationId = matchAnimationId(animationIds, selector, tween);
  if (animationId === null) {
    return {
      problem: {
        intent,
        code: "E_NO_TWEEN_ON_TARGET",
        message:
          `${selector} animates at ${tween.position?.toFixed(2)}s but the tween is not ` +
          `individually addressable — the composition's timeline has not been flattened ` +
          `(see STAGE_1_NOTES.md §1.3).`,
      },
    };
  }

  const duration =
    intent.toSeconds ?? Math.max(0.01, (tween.duration ?? 0) + (intent.bySeconds ?? 0));
  return { ops: [{ type: "setGsapTween", animationId, properties: { duration } }] };
}

function resolveHoldLonger(
  composition: Composition,
  tweens: readonly TracedTween[],
  animationIds: readonly string[],
  intent: Extract<RevisionIntent, { kind: "holdLonger" }>,
  hfId: string,
): Resolution {
  const clip = findEnclosingClip(composition, hfId);
  if (clip === null) {
    return {
      problem: {
        intent,
        code: "E_NO_CLIP_FOR_TARGET",
        message: `#${stripHash(intent.target)} is not inside a timed clip, so there is nothing to hold`,
      },
    };
  }

  const timings = composition.getElementTimings();
  const timing = timings[clip.hfId];
  if (!timing) {
    return {
      problem: {
        intent,
        code: "E_NO_CLIP_FOR_TARGET",
        message: `clip ${clip.label} has no resolvable timing`,
      },
    };
  }

  const ops: EditOp[] = [
    {
      type: "setTiming",
      target: clip.hfId,
      duration: timing.exitAt - timing.enterAt + intent.bySeconds,
    },
  ];

  // Push the clip's exit animation back by the same amount, so the beat holds
  // rather than the exit simply starting earlier relative to the new end.
  const exit = findExitTween(tweens, clip.selectors, timing.exitAt);
  if (exit) {
    const animationId = matchAnimationId(animationIds, exit.selector ?? "", exit);
    if (animationId !== null) {
      ops.push({
        type: "setGsapTween",
        animationId,
        properties: { position: (exit.position ?? 0) + intent.bySeconds },
      });
    }
  }

  return { ops };
}

// ─── Lookup helpers ───────────────────────────────────────────────────────────

function stripHash(target: string): string {
  return target.startsWith("#") ? target.slice(1) : target;
}

/** Author id → SDK hf-id. Accepts an hf-id directly so tooling can pass either. */
function resolveElement(composition: Composition, target: string): string | null {
  const id = stripHash(target);
  if (composition.getElement(id)) return id;
  const match = composition.getElements().find((el) => el.attributes["id"] === id);
  return match?.id ?? null;
}

interface EnclosingClip {
  readonly hfId: string;
  readonly label: string;
  /** Selectors the timeline is likely to address this clip by. */
  readonly selectors: readonly string[];
}

/** The nearest ancestor (or self) carrying `data-start` — the clip that owns the beat. */
function findEnclosingClip(composition: Composition, hfId: string): EnclosingClip | null {
  const roots = composition.getRootElements();
  let found: EnclosingClip | null = null;

  const visit = (node: (typeof roots)[number], nearest: EnclosingClip | null): void => {
    const self =
      node.start !== null && node.attributes["data-composition-id"] === undefined
        ? {
            hfId: node.id,
            label: node.attributes["id"] ?? node.attributes["data-card-id"] ?? node.id,
            selectors: clipSelectors(node.attributes),
          }
        : nearest;
    if (node.id === hfId) {
      found = self;
      return;
    }
    for (const child of node.children) visit(child, self);
  };

  for (const root of roots) visit(root, null);
  return found;
}

function clipSelectors(attributes: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  if (attributes["id"]) out.push(`#${attributes["id"]}`);
  if (attributes["data-card-id"]) {
    out.push(`.card-host[data-card-id="${attributes["data-card-id"]}"]`);
  }
  return out;
}

/** The tween that fades a clip out at (or just before) its exit. */
function findExitTween(
  tweens: readonly TracedTween[],
  selectors: readonly string[],
  exitAt: number,
): TracedTween | null {
  const candidates = tweens.filter(
    (t) =>
      t.selector !== null &&
      selectors.includes(t.selector) &&
      t.position !== null &&
      Number(t.vars["opacity"] ?? 1) === 0 &&
      t.position <= exitAt + 0.05,
  );
  return candidates.sort((a, b) => (b.position ?? 0) - (a.position ?? 0))[0] ?? null;
}

/**
 * Map a traced tween back to the SDK's animation id.
 *
 * The SDK derives ids from the literal call site — `#id-fromTo-46433`, the
 * position in milliseconds — which only exists for tweens written as literal
 * calls. This is the join between the trace (which sees everything) and the SDK
 * (which can only edit what it can name), and returning null here is how a
 * caller learns the composition needs flattening.
 */
function matchAnimationId(
  animationIds: readonly string[],
  selector: string,
  tween: TracedTween,
): string | null {
  if (tween.position === null) return null;
  const ms = Math.round(tween.position * 1000);
  const prefix = `${selector}-${tween.method}-`;
  const exact = animationIds.find(
    (id) => id.startsWith(prefix) && id.slice(prefix.length).split("-")[0] === String(ms),
  );
  return exact ?? null;
}
