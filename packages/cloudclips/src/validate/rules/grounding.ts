/**
 * fabricated_content (ERROR).
 *
 * The spike asked three runs to mock "a stat becomes a card" and got 37%, 48%
 * and 72% — numbers that appear nowhere in the video. Harmless in a spike,
 * a product defect in a launch video, so this blocks export.
 *
 * The rule is narrow on purpose: it judges *claims*, not prose. A number or a
 * quoted sentence on screen has to be traceable to the transcript, to the
 * project's recorded allow-list, or to a fact about the project itself (its
 * duration, its word count). Unquoted editorial copy is the director's to write.
 */

import { SPOKEN_NUMBERS, tokenize } from "../../transcript.js";
import type { ValidationContext } from "../context.js";
import type { Finding } from "../types.js";

/** Digits with optional decimal/percent/comma grouping, or a bare percentage. */
const NUMBER_PATTERN = /\b\d[\d,]*(?:\.\d+)?%?\b/g;
/** "…" or “…” spanning more than two words reads as a quotation of the speaker. */
const QUOTE_PATTERN = /["“]([^"”]{8,})["”]/g;

/**
 * Formats that are typography, not claims: clock readouts (6:00:00), file
 * extensions (.mp4), and version-ish strings. The spike's own money cut renders
 * a running timer, and flagging it would make the rule useless.
 */
const NON_CLAIM_CONTEXT = /(\d+:\d{2})|(\.\w{2,4}\b)/;

/**
 * Units that turn a number into a measurement. The fabrications the spike
 * produced were all measurements — "72%", "1.2 GB", "14 pauses" — while the
 * numbers that are merely furniture are step labels and list indices.
 */
const UNIT_TOKENS = new Set([
  "%",
  "percent",
  "x",
  "×",
  "fps",
  "hz",
  "kb",
  "mb",
  "gb",
  "tb",
  "ms",
  "s",
  "sec",
  "secs",
  "second",
  "seconds",
  "min",
  "mins",
  "minute",
  "minutes",
  "hr",
  "hrs",
  "hour",
  "hours",
  "day",
  "days",
  "week",
  "weeks",
  "month",
  "months",
  "year",
  "years",
  "word",
  "words",
  "pause",
  "pauses",
  "clip",
  "clips",
  "layer",
  "layers",
  "cut",
  "cuts",
  "take",
  "takes",
  "user",
  "users",
  "view",
  "views",
  "k",
  "m",
  "b",
  "million",
  "billion",
  "tools",
  "times",
]);

/**
 * Does this number assert a measured quantity, as opposed to labelling a step?
 * Zero-padded and single-digit numbers with no unit are labels ("01", "02", a
 * layer index); anything carrying a unit, a percent sign, or two or more digits
 * is a claim someone could act on.
 */
function isClaim(raw: string, text: string): boolean {
  if (raw.includes("%")) return true;
  const digits = raw.replace(/[^\d]/g, "");
  const zeroPadded = /^0\d/.test(raw);

  const after = text.slice(text.indexOf(raw) + raw.length, text.indexOf(raw) + raw.length + 16);
  const nextToken = tokenize(after)[0];
  if (nextToken !== undefined && UNIT_TOKENS.has(nextToken)) return true;

  if (zeroPadded) return false;
  return digits.length >= 2 || raw.includes(".");
}

// two claim shapes (numbers, quotations) scanned
// over the same text items in one pass.
// fallow-ignore-next-line complexity
export function checkGrounding(ctx: ValidationContext): Finding[] {
  const findings: Finding[] = [];

  // Facts about the project itself are grounded material.
  const projectFacts = new Set<string>([
    String(ctx.transcript.words.length),
    String(Math.round(ctx.compositionDuration)),
    String(Math.round(ctx.transcript.duration)),
  ]);

  for (const item of ctx.texts) {
    if (NON_CLAIM_CONTEXT.test(item.text)) continue;

    for (const raw of item.text.match(NUMBER_PATTERN) ?? []) {
      if (!isClaim(raw, item.text)) continue;
      const value = raw.replace(/[%,]/g, "");
      if (isGroundedNumber(value, ctx, projectFacts)) continue;
      findings.push({
        rule: "fabricated_content",
        severity: "error",
        ref: { domId: item.domId, hfId: item.hfId },
        at: item.window?.start ?? null,
        message:
          `"${raw}" is on screen but is not spoken in the transcript, not a recorded ` +
          `allowed term, and not a fact about this project. Ground it or remove it.`,
        evidence: { text: item.text, number: raw },
      });
    }

    for (const match of item.text.matchAll(QUOTE_PATTERN)) {
      const quoted = match[1] ?? "";
      const words = tokenize(quoted);
      const ungrounded = words.filter((w) => !ctx.transcript.hasToken(w));
      // A quotation is a claim about what was said; a few function words
      // drifting is transcription noise, a third of the sentence is invention.
      if (words.length > 0 && ungrounded.length / words.length > 0.34) {
        findings.push({
          rule: "fabricated_content",
          severity: "error",
          ref: { domId: item.domId, hfId: item.hfId },
          at: item.window?.start ?? null,
          message:
            `quoted text "${quoted}" is presented as something the speaker said, but ` +
            `${ungrounded.length} of ${words.length} words are not in the transcript.`,
          evidence: { quoted, ungroundedWords: ungrounded },
        });
      }
    }
  }

  return findings;
}

function isGroundedNumber(
  value: string,
  ctx: ValidationContext,
  projectFacts: ReadonlySet<string>,
): boolean {
  if (ctx.transcript.hasNumber(value)) return true;
  if (projectFacts.has(value)) return true;
  // "six hours" spoken, "6 HOURS" on screen — the spike's money cut.
  for (const [word, digit] of Object.entries(SPOKEN_NUMBERS)) {
    if (digit === value && ctx.transcript.hasToken(word)) return true;
  }
  return false;
}
