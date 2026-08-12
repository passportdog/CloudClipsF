/**
 * Visual guardrails — the spike's discovered failures, encoded.
 *
 * Severity has a precise meaning here, taken from the sprint's own rule:
 * an ERROR blocks export because the output would be broken, misleading or
 * unreadable; a WARNING is a craft judgement the human can overrule. Nothing
 * is promoted to error for being merely ugly.
 */

import type { EditOp } from "@hyperframes/sdk";

export type Severity = "error" | "warning";

export type RuleId =
  // errors — output would be broken, misleading, or unreadable
  | "fabricated_content"
  | "transform_conflict"
  | "track_overlap"
  | "text_outside_safe_area"
  // warnings — craft rules the spike found agents get wrong
  | "hero_type_too_small"
  | "caption_type_too_small"
  | "stack_layout_dead_space"
  | "footage_contrast_low"
  | "soft_cut"
  | "long_fade"
  | "speaker_hidden_too_long"
  | "dead_space";

/** How a finding points at the thing it is about. */
export interface ElementRef {
  /** Author-given DOM id — the stable handle across a save/reopen. */
  readonly domId: string | null;
  /** SDK id, when the finding came from an SDK-parsed model. */
  readonly hfId?: string | null;
  /** CSS selector, when the finding came from the timeline trace. */
  readonly selector?: string | null;
}

export interface Finding {
  readonly rule: RuleId;
  readonly severity: Severity;
  readonly ref: ElementRef;
  /** Timeline position the finding is about, when it has one. */
  readonly at: number | null;
  readonly message: string;
  /**
   * A deterministic correction. Present only when the fix is mechanical and
   * the critic may apply it without judgement — never a guess at intent.
   */
  readonly suggestedOp?: EditOp;
  /** The measurements behind the finding, so a human can check the call. */
  readonly evidence: Readonly<Record<string, unknown>>;
}

/**
 * A human's recorded decision to accept a warning. Exceptions never silence an
 * error: an error means the output is wrong, not merely unfashionable.
 */
export interface RecordedException {
  readonly rule: RuleId;
  /** Element the exception applies to; omit to accept the rule composition-wide. */
  readonly domId?: string;
  readonly reason: string;
}

export interface ValidationReport {
  readonly findings: readonly Finding[];
  readonly errorCount: number;
  readonly warningCount: number;
  /** Warnings suppressed by a recorded exception, kept for the audit trail. */
  readonly excused: readonly (Finding & { readonly excuse: string })[];
  /** Rules that could not run, and why (e.g. geometry not measured). */
  readonly skipped: readonly { readonly rule: RuleId; readonly reason: string }[];
  /** Errors block export. */
  readonly blocksExport: boolean;
}

export function buildReport(
  findings: readonly Finding[],
  exceptions: readonly RecordedException[],
  skipped: readonly { rule: RuleId; reason: string }[] = [],
): ValidationReport {
  const excused: (Finding & { excuse: string })[] = [];
  const kept: Finding[] = [];

  for (const finding of findings) {
    const excuse =
      finding.severity === "warning"
        ? exceptions.find(
            (e) =>
              e.rule === finding.rule && (e.domId === undefined || e.domId === finding.ref.domId),
          )
        : undefined;
    if (excuse) excused.push({ ...finding, excuse: excuse.reason });
    else kept.push(finding);
  }

  const errorCount = kept.filter((f) => f.severity === "error").length;
  return {
    findings: kept,
    errorCount,
    warningCount: kept.length - errorCount,
    excused,
    skipped,
    blocksExport: errorCount > 0,
  };
}
