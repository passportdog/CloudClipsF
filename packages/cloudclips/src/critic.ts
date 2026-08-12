/**
 * The critic-and-revision cycle.
 *
 * Runs the guardrails, then fixes what can be fixed *mechanically* — as targeted
 * patches through the same dispatch path a human edit uses. It never regenerates
 * a composition: a rule that has no determinate correction produces a finding
 * for a person to act on, not a rewrite.
 *
 * Corrections are verified, not assumed. Raising a hero word to the type floor
 * can push it out of frame, so when a re-measure is available the cycle
 * re-validates and reverts any correction that made the report worse. That is
 * the difference between a critic and a second author.
 */

import type { EditOp, JsonPatchOp } from "@hyperframes/sdk";
import type { FrameGeometry } from "./measure/geometry.js";
import type { Finding, ValidationReport } from "./validate/types.js";
import type { ValidationContext } from "./validate/context.js";
import { buildValidationContext } from "./validate/context.js";
import { validateContext, type ValidateOptions } from "./validate/index.js";
import type { Composition } from "@hyperframes/sdk";
import type { Transcript } from "./transcript.js";

export interface AppliedCorrection {
  readonly finding: Finding;
  readonly op: EditOp;
  readonly patches: readonly JsonPatchOp[];
  readonly inversePatches: readonly JsonPatchOp[];
}

export interface SkippedCorrection {
  readonly finding: Finding;
  readonly reason: string;
}

export interface CriticCycleResult {
  readonly before: ValidationReport;
  readonly after: ValidationReport;
  readonly applied: readonly AppliedCorrection[];
  readonly skipped: readonly SkippedCorrection[];
  readonly reverted: readonly SkippedCorrection[];
}

export interface CriticOptions {
  readonly composition: Composition;
  readonly transcript: Transcript;
  readonly geometry?: readonly FrameGeometry[] | null;
  readonly sourceVideoPath?: string | null;
  readonly exceptions?: ValidationContext["exceptions"];
  readonly validate?: ValidateOptions;
  /** Origin to tag corrections with — the agent origin in normal use. */
  readonly origin: unknown;
  /**
   * Re-measure geometry after applying corrections. Without it the cycle cannot
   * tell whether a size bump broke the layout, so it only applies corrections
   * whose effect is fully determined without measurement.
   */
  readonly remeasure?: () => Promise<readonly FrameGeometry[]>;
}

/**
 * Corrections whose outcome depends on how the page lays out. Applying one
 * without re-measuring would be a guess dressed up as a fix.
 */
const NEEDS_VERIFICATION = new Set<Finding["rule"]>([
  "hero_type_too_small",
  "caption_type_too_small",
]);

// the cycle is validate → apply → re-validate →
// revert, and each stage reads the previous one's result; the sequence is the meaning.
// fallow-ignore-next-line complexity
export async function runCriticCycle(opts: CriticOptions): Promise<CriticCycleResult> {
  const { composition } = opts;

  const context = (geometry: readonly FrameGeometry[] | null): ValidationContext =>
    buildValidationContext({
      composition,
      transcript: opts.transcript,
      geometry,
      sourceVideoPath: opts.sourceVideoPath ?? null,
      exceptions: opts.exceptions,
    });

  const before = await validateContext(context(opts.geometry ?? null), opts.validate);

  const applied: AppliedCorrection[] = [];
  const skipped: SkippedCorrection[] = [];

  // Capture the SDK's own patches for each correction, so the record of what
  // the critic did is the SDK's record, not a paraphrase of it.
  let lastPatches: { patches: readonly JsonPatchOp[]; inversePatches: readonly JsonPatchOp[] } = {
    patches: [],
    inversePatches: [],
  };
  const unsubscribe = composition.on("patch", (event) => {
    lastPatches = { patches: event.patches, inversePatches: event.inversePatches };
  });

  try {
    for (const finding of before.findings) {
      const op = finding.suggestedOp;
      if (!op) {
        skipped.push({
          finding,
          reason: "no deterministic correction — this one needs a human decision",
        });
        continue;
      }
      if (NEEDS_VERIFICATION.has(finding.rule) && !opts.remeasure) {
        skipped.push({
          finding,
          reason:
            "correction changes layout and no re-measure was available to check it, " +
            "so it was left for review rather than applied blind",
        });
        continue;
      }
      const can = composition.can(op);
      if (!can.ok) {
        skipped.push({
          finding,
          reason: `SDK rejected the correction: ${can.code} ${can.message}`,
        });
        continue;
      }

      composition.dispatch(op, { origin: opts.origin });
      applied.push({ finding, op, ...lastPatches });
    }
  } finally {
    unsubscribe();
  }

  const geometryAfter =
    opts.remeasure && applied.length > 0 ? await opts.remeasure() : (opts.geometry ?? null);
  let after = await validateContext(context(geometryAfter ?? null), opts.validate);

  // Revert when a correction *introduced* an error. Counting errors is not
  // enough: a cycle that fixes one error and creates another nets to zero while
  // leaving the composition broken in a new way.
  const reverted: SkippedCorrection[] = [];
  const priorErrors = new Set(before.findings.filter(isError).map(errorKey));
  const newErrors = after.findings.filter(isError).filter((f) => !priorErrors.has(errorKey(f)));

  if (newErrors.length > 0) {
    for (const correction of [...applied].reverse()) {
      composition.applyPatches(correction.inversePatches);
      reverted.push({
        finding: correction.finding,
        reason:
          `reverted: the corrections introduced ${newErrors.length} new error(s) — ` +
          newErrors.map((e) => `${e.rule} on ${e.ref.domId ?? "?"}`).join(", "),
      });
    }
    applied.length = 0;
    const geometryReverted = opts.remeasure ? await opts.remeasure() : (geometryAfter ?? null);
    after = await validateContext(context(geometryReverted ?? null), opts.validate);
  }

  return { before, after, applied, skipped, reverted };
}

function isError(finding: Finding): boolean {
  return finding.severity === "error";
}

/** Identity of an error for before/after comparison: the rule and what it is about. */
function errorKey(finding: Finding): string {
  return `${finding.rule}:${finding.ref.domId ?? finding.ref.selector ?? ""}`;
}

/** A plain-text rendering of a cycle, for the terminal and for the record. */
export function formatCriticCycle(result: CriticCycleResult): string {
  const lines: string[] = [];
  lines.push(
    `critic: ${result.before.errorCount} error(s), ${result.before.warningCount} warning(s) → ` +
      `${result.after.errorCount} error(s), ${result.after.warningCount} warning(s)`,
  );
  for (const a of result.applied) {
    lines.push(
      `  fixed  ${a.finding.rule} on ${a.finding.ref.domId ?? a.finding.ref.selector ?? "?"} ` +
        `via ${a.op.type} (${a.patches.length} patch${a.patches.length === 1 ? "" : "es"})`,
    );
  }
  for (const r of result.reverted) {
    lines.push(`  undone ${r.finding.rule}: ${r.reason}`);
  }
  const bySkipReason = new Map<string, number>();
  for (const s of result.skipped) {
    bySkipReason.set(s.reason, (bySkipReason.get(s.reason) ?? 0) + 1);
  }
  for (const [reason, count] of bySkipReason) lines.push(`  left   ${count} finding(s): ${reason}`);
  return lines.join("\n");
}
