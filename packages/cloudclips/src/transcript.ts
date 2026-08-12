/**
 * Transcript model + grounding index.
 *
 * The transcript is CloudClips-owned state: HyperFrames has no concept of what
 * was said in the source footage. It is the authority for two things —
 * word-level timing (what an edit may sync to) and *grounding* (what content an
 * agent is allowed to put on screen).
 *
 * Grounding exists because the spike produced fabricated statistics: asked to
 * mock "a stat becomes a card", three of twenty runs invented numbers (37%, 48%,
 * 72%) that appear nowhere in the video. Harmless in a spike, a product defect
 * in a launch video. See FINDINGS.md "Invented placeholder stats".
 */

/** One word with its timestamps, as produced by the ASR pass. */
export interface TranscriptWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface TranscriptOptions {
  /**
   * Additional phrases treated as grounded — product names, the brand's own
   * spelling, and any copy the human explicitly approved. Recorded on the
   * project so a reviewer can see exactly what was allowed beyond the ASR text.
   */
  readonly allowedTerms?: readonly string[];
}

export interface Transcript {
  readonly words: readonly TranscriptWord[];
  readonly allowedTerms: readonly string[];
  /** Total spoken span in seconds (first word start → last word end). */
  readonly duration: number;
  /** Words overlapping [start, end). */
  wordsBetween(start: number, end: number): readonly TranscriptWord[];
  /** Plain text of the whole transcript. */
  text(): string;
  /** Is this exact number grounded in the spoken text or the allow-list? */
  hasNumber(value: string): boolean;
  /** Is this token grounded (case- and punctuation-insensitive)? */
  hasToken(token: string): boolean;
}

export function parseTranscript(
  words: readonly TranscriptWord[],
  opts: TranscriptOptions = {},
): Transcript {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const allowedTerms = [...(opts.allowedTerms ?? [])];

  const tokens = new Set<string>();
  const numbers = new Set<string>();
  for (const w of sorted) for (const t of tokenize(w.text)) addToken(t);
  for (const term of allowedTerms) for (const t of tokenize(term)) addToken(t);

  function addToken(t: string): void {
    tokens.add(t);
    if (NUMERIC.test(t)) numbers.add(normalizeNumber(t));
  }

  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  return {
    words: sorted,
    allowedTerms,
    duration: first && last ? last.end - first.start : 0,
    wordsBetween(start, end) {
      return sorted.filter((w) => w.end > start && w.start < end);
    },
    text() {
      return sorted.map((w) => w.text).join(" ");
    },
    hasNumber(value) {
      return numbers.has(normalizeNumber(value));
    },
    hasToken(token) {
      const parts = tokenize(token);
      return parts.length > 0 && parts.every((p) => tokens.has(p));
    },
  };
}

const NUMERIC = /^\d+(?:[.,]\d+)?$/;

/**
 * Lowercase, strip punctuation, split. Digits survive so "6" stays comparable,
 * and digit-grouping commas are removed rather than split on — "6,000" and
 * "6000" are the same figure, and splitting would leave one ungrounded against
 * the other.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .split(/[^a-z0-9'.%]+/)
    .map((t) => t.replace(/^['.]+|['.%]+$/g, ""))
    .filter((t) => t.length > 0);
}

/** "6.0" and "6" are the same claim; "6,000" and "6000" are the same claim. */
function normalizeNumber(value: string): string {
  const cleaned = value.replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? String(n) : cleaned.toLowerCase();
}

/**
 * Spoken-number words that ground their digit form. The spike's own money cut
 * ("six hours" → the numeral 6) depends on this: the ASR text says "six", the
 * composition renders "6", and that is grounded, not fabricated.
 */
export const SPOKEN_NUMBERS: Readonly<Record<string, string>> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  sixty: "60",
  hundred: "100",
  thousand: "1000",
};
