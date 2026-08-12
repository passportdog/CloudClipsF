/**
 * Token-cost baseline.
 *
 * Answers the question the spike left open: of the 70k–145k tokens a
 * composition cost, what is the contract, what is the transcript, what is the
 * reference material, and what is the output — and what does a *revision* cost
 * once it is expressed as intents against a fragment instead of a rewritten file.
 *
 * Usage: bun scripts/token-baseline.ts
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  buildGenerationContext,
  buildRevisionContext,
  estimateTokens,
  fragmentForTarget,
} from "../src/tokens.js";

const REPO = resolve(import.meta.dirname, "../../..");
const OUT = join(REPO, "stage1/evidence/token-baseline.json");

/**
 * The revision contract the Director needs — deliberately small. Intents are
 * resolved deterministically, so the model never sees the authoring rules,
 * only the intent vocabulary and the fragment it is editing.
 */
const REVISION_CONTRACT = `You are revising one clip of an existing HyperFrames composition.
Return a JSON object: { "instruction": string, "intents": Intent[] }.

Intent is one of:
  { "kind": "setText", "target": "<element id>", "value": string }
  { "kind": "setStyle", "target": "<element id>", "styles": { "<cssProp>": string } }
  { "kind": "moveElement", "target": "<element id>", "x": number, "y": number }
  { "kind": "retimeTween", "target": "<element id>", "bySeconds"?: number, "toSeconds"?: number, "atSeconds"?: number }
  { "kind": "holdLonger", "target": "<element id>", "bySeconds": number }
  { "kind": "retimeClip", "target": "<element id>", "start"?: number, "duration"?: number }

Rules:
- target must be an id that appears in the fragment below.
- Never invent numbers, statistics or quotations; on-screen claims must come from the transcript.
- Emit the smallest set of intents that satisfies the request.`;

const contract = await readFile(join(REPO, "spike-handoff/AGENT_BRIEF.md"), "utf8");
const transcriptJson = await readFile(join(REPO, "spike-handoff/transcript.json"), "utf8");
const direction = await readFile(join(REPO, "spike-handoff/runs/09/prompt.md"), "utf8");
const composition = await readFile(join(REPO, "spike-handoff/runs/09/index.html"), "utf8");

// ── Generation, as the spike ran it ───────────────────────────────────────────

const generation = buildGenerationContext({
  contract,
  transcript: transcriptJson,
  references: [direction],
  output: composition,
});

// The transcript is shipped as pretty-printed JSON. A flat "start end text" line
// per word carries the same information — the first obvious reduction.
const words = JSON.parse(transcriptJson) as Array<{ text: string; start: number; end: number }>;
const compactTranscript = words.map((w) => `${w.start} ${w.end} ${w.text}`).join("\n");

const generationCompact = buildGenerationContext({
  contract,
  transcript: compactTranscript,
  references: [direction],
  output: composition,
});

// ── Revision, two ways ────────────────────────────────────────────────────────

// (a) How the spike would have had to do it: re-emit the whole composition.
const revisionWholeFile = buildRevisionContext({
  contract,
  transcript: compactTranscript,
  references: [direction],
  compositionFragment: composition,
  output: composition,
});

// (b) How CloudClips does it: read one clip, emit intents.
const fragment = fragmentForTarget(composition, "c14-editable");
if (fragment === null) throw new Error("fragment extraction failed for c14-editable");

const revisionIntents = buildRevisionContext({
  contract: REVISION_CONTRACT,
  transcript: "",
  references: [],
  compositionFragment: fragment,
  output: JSON.stringify({
    instruction: "make the EDITABLE slam hold 0.4s longer",
    intents: [{ kind: "holdLonger", target: "c14-editable", bySeconds: 0.4 }],
  }),
});

const report = {
  measuredAt: new Date().toISOString(),
  note:
    "Deterministic character-based estimate (4 chars/token), not a provider counter — " +
    "this sprint makes no model calls. Used to compare context shapes, not to bill.",
  spikeReported: { minPerComposition: 70_000, maxPerComposition: 145_000 },
  generation: {
    asRun: generation,
    withCompactTranscript: generationCompact,
    transcriptSavingTokens: generation.transcript - generationCompact.transcript,
  },
  revision: {
    wholeFileRewrite: revisionWholeFile,
    intentsAgainstFragment: revisionIntents,
    reductionFactor: Number((revisionWholeFile.total / revisionIntents.total).toFixed(1)),
  },
  fragmentSizing: {
    wholeCompositionTokens: estimateTokens(composition),
    oneClipTokens: estimateTokens(fragment),
    clipShareOfComposition: Number(
      (estimateTokens(fragment) / estimateTokens(composition)).toFixed(3),
    ),
  },
};

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(report, null, 2), "utf8");

console.log(`generation as run: ${generation.total} tokens`);
console.log(
  `  contract ${generation.contract} · transcript ${generation.transcript} · ` +
    `references ${generation.references} · output ${generation.output}`,
);
console.log(`  cacheable share: ${(generation.cacheableShare * 100).toFixed(1)}%`);
console.log(`generation with compact transcript: ${generationCompact.total} tokens`);
console.log(`revision, whole-file rewrite: ${revisionWholeFile.total} tokens`);
console.log(`revision, intents against a fragment: ${revisionIntents.total} tokens`);
console.log(`  reduction: ${report.revision.reductionFactor}×`);
console.log(`\nwrote ${OUT}`);
