/**
 * Token accounting.
 *
 * The spike cost 70k–145k tokens per composition (~2.1M for 19 delegated runs).
 * Before optimising anything it is worth knowing what that is made of, because
 * the parts behave differently: the authoring contract is identical on every
 * call and caches; the transcript is per-project and caches across revisions of
 * the same project; the composition HTML is the output and is paid once per
 * generation; and a revision, done as a patch, should cost a small fraction of
 * a generation.
 *
 * The measurement here is a deterministic estimate, not a provider's counter —
 * this sprint has no model calls to instrument. It is calibrated against
 * Anthropic-family tokenisers, where English prose and HTML both land close to
 * 4 characters per token, and it is used to compare *shapes* of context, which
 * is what the reduction argument turns on.
 */

/** Characters per token for English prose and HTML markup alike. */
const CHARS_PER_TOKEN = 4;

/**
 * Estimate the token count of a string. Whitespace runs are collapsed first:
 * a tokeniser charges very little for indentation, and counting raw characters
 * would overstate pretty-printed HTML by a large margin.
 */
export function estimateTokens(text: string): number {
  const normalized = text.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n");
  return Math.ceil(normalized.length / CHARS_PER_TOKEN);
}

export interface TokenBreakdown {
  /** The authoring contract / system instructions — identical across runs. */
  readonly contract: number;
  /** Transcript with word timings — constant per project. */
  readonly transcript: number;
  /** Reference material: direction, style guide, examples. */
  readonly references: number;
  /** Composition HTML the model must read in. */
  readonly compositionIn: number;
  /** Composition HTML (or patch) the model must write out. */
  readonly output: number;
  readonly total: number;
  /** Share that is byte-identical between calls and therefore cacheable. */
  readonly cacheableShare: number;
}

function buildBreakdown(parts: Omit<TokenBreakdown, "total" | "cacheableShare">): TokenBreakdown {
  const total =
    parts.contract + parts.transcript + parts.references + parts.compositionIn + parts.output;
  // Contract and transcript are stable within a project; references are stable
  // within an editorial style. The composition and the output are not.
  const cacheable = parts.contract + parts.transcript + parts.references;
  return { ...parts, total, cacheableShare: total === 0 ? 0 : cacheable / total };
}

export interface TokenLedgerEntry {
  readonly at: string;
  /** "generation" writes a whole composition; "revision" writes a patch. */
  readonly kind: "generation" | "revision";
  readonly label: string;
  readonly breakdown: TokenBreakdown;
}

export interface GenerationContextInput {
  readonly contract: string;
  readonly transcript: string;
  readonly references: readonly string[];
  /** The composition the model produces. */
  readonly output: string;
}

/** What a from-scratch authoring call costs — nothing to read in, a file to write out. */
export function buildGenerationContext(input: GenerationContextInput): TokenBreakdown {
  return measureContext({ ...input, compositionFragment: "" });
}

/** The shared shape: every call is contract + transcript + references + in + out. */
function measureContext(input: RevisionContextInput): TokenBreakdown {
  return buildBreakdown({
    contract: estimateTokens(input.contract),
    transcript: estimateTokens(input.transcript),
    references: input.references.reduce((sum, r) => sum + estimateTokens(r), 0),
    compositionIn: estimateTokens(input.compositionFragment),
    output: estimateTokens(input.output),
  });
}

export interface RevisionContextInput {
  readonly contract: string;
  readonly transcript: string;
  readonly references: readonly string[];
  /** The part of the composition the revision actually needs to see. */
  readonly compositionFragment: string;
  /** What the model emits — for CloudClips, a list of intents, not HTML. */
  readonly output: string;
}

/**
 * What a revision costs when it is expressed as intents against a fragment
 * rather than as a rewritten composition. This is the shape the Director's
 * contract makes possible: the model names a target and an intent, and
 * deterministic code turns that into ops.
 */
export function buildRevisionContext(input: RevisionContextInput): TokenBreakdown {
  return measureContext(input);
}

/**
 * Extract just the part of a composition a revision needs: the clip that
 * contains the target, not the whole file.
 *
 * This is the single largest low-risk reduction available. A revision to one
 * card does not need the other sixteen, and in these compositions a card is
 * roughly a twentieth of the document.
 */
export function fragmentForTarget(html: string, targetId: string): string | null {
  const idIndex = html.indexOf(`id="${targetId}"`);
  if (idIndex === -1) return null;

  // Walk back to the enclosing clip element, forward to its close.
  const clipStart = html.lastIndexOf('<div class="card-host', idIndex);
  if (clipStart === -1) return null;
  const nextClip = html.indexOf('<div class="card-host', idIndex);
  const end = nextClip === -1 ? html.length : nextClip;
  return html.slice(clipStart, end);
}
