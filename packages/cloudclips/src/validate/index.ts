/**
 * The guardrail runner.
 *
 * Errors block export; warnings do not. Rules that need measurements they were
 * not given report themselves as skipped, so a clean report never quietly means
 * "we did not look".
 */

import {
  buildValidationContext,
  type BuildContextInput,
  type ValidationContext,
} from "./context.js";
import { checkGrounding } from "./rules/grounding.js";
import { checkTrackOverlap, checkTransformConflict } from "./rules/structure.js";
import { checkPacing, type PacingThresholds } from "./rules/pacing.js";
import { checkLayout, type LayoutThresholds } from "./rules/layout.js";
import { checkFootageContrast, type ContrastThresholds } from "./rules/footageContrast.js";
import { buildReport, type Finding, type RuleId, type ValidationReport } from "./types.js";

export interface ValidateOptions {
  readonly pacing?: PacingThresholds;
  readonly layout?: LayoutThresholds;
  readonly contrast?: ContrastThresholds;
}

const GEOMETRY_RULES: readonly RuleId[] = [
  "text_outside_safe_area",
  "hero_type_too_small",
  "caption_type_too_small",
  "stack_layout_dead_space",
];

export async function validateComposition(
  input: BuildContextInput,
  opts: ValidateOptions = {},
): Promise<ValidationReport> {
  const ctx = buildValidationContext(input);
  return validateContext(ctx, opts);
}

export async function validateContext(
  ctx: ValidationContext,
  opts: ValidateOptions = {},
): Promise<ValidationReport> {
  const findings: Finding[] = [
    ...checkGrounding(ctx),
    ...checkTrackOverlap(ctx),
    ...checkTransformConflict(ctx),
    ...checkPacing(ctx, opts.pacing),
    ...checkLayout(ctx, opts.layout),
    ...(await checkFootageContrast(ctx, opts.contrast)),
  ];

  const skipped: { rule: RuleId; reason: string }[] = [];
  if (!ctx.geometry || ctx.geometry.length === 0) {
    for (const rule of GEOMETRY_RULES) {
      skipped.push({ rule, reason: "no measured geometry supplied" });
    }
  }
  if (!ctx.geometry || ctx.sourceVideoPath === null) {
    skipped.push({
      rule: "footage_contrast_low",
      reason:
        ctx.sourceVideoPath === null ? "no source video path" : "no measured geometry supplied",
    });
  }

  // Deterministic order: severity first, then time, then rule — so two runs of
  // the same composition produce the same report text.
  findings.sort(
    (a, b) =>
      Number(b.severity === "error") - Number(a.severity === "error") ||
      (a.at ?? 0) - (b.at ?? 0) ||
      a.rule.localeCompare(b.rule),
  );

  return buildReport(findings, ctx.exceptions, skipped);
}

export { buildValidationContext } from "./context.js";
export type { ValidationContext, ClipInfo, TextItem } from "./context.js";
export type { Finding, Severity, RuleId, RecordedException, ValidationReport } from "./types.js";
