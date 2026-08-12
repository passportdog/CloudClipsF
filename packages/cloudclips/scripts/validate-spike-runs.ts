/**
 * Evidence run: the guardrails against the spike's own compositions.
 *
 * Run 09 is the quality reference and must come back clean (or with recorded
 * exceptions); runs 03, 17 and 18 are the known-weak ones and must be caught.
 *
 * Usage: bun scripts/validate-spike-runs.ts [outputJsonPath]
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { openComposition } from "@hyperframes/sdk";
import { measureGeometry } from "../src/measure/geometry.js";
import { parseTranscript } from "../src/transcript.js";
import { buildValidationContext } from "../src/validate/context.js";
import { defaultSampleTimes } from "../src/validate/sampling.js";
import { validateContext } from "../src/validate/index.js";

const REPO = resolve(import.meta.dirname, "../../..");
const WORKSPACE = join(REPO, "stage1/workspace/gate0");
const OUT = process.argv[2] ?? join(REPO, "stage1/evidence/validator-results.json");

const RUNS = [
  { id: "09", dir: "run09-original", expectation: "reference — must pass clean" },
  { id: "03", dir: "run03-project", expectation: "known weak: stack dead space" },
  { id: "17", dir: "run17-project", expectation: "known weak: invisible glass / contrast" },
  { id: "18", dir: "run18-project", expectation: "known weak: undersized type" },
  { id: "15", dir: "run15-original", expectation: "product-demo reference" },
] as const;

const words = JSON.parse(
  await readFile(join(REPO, "spike-handoff/transcript.json"), "utf8"),
) as Array<{ text: string; start: number; end: number }>;
const transcript = parseTranscript(words, { allowedTerms: ["CloudClips"] });

const results: unknown[] = [];

for (const run of RUNS) {
  const projectDir = join(WORKSPACE, run.dir);
  await ensureProject(projectDir, run.id);

  const html = await readFile(join(projectDir, "index.html"), "utf8");
  const composition = await openComposition(html);
  const base = buildValidationContext({ composition, transcript });
  const samples = defaultSampleTimes(base.clips, base.compositionDuration);

  const geometry = await measureGeometry(projectDir, samples);
  const ctx = buildValidationContext({
    composition,
    transcript,
    geometry,
    sourceVideoPath: join(projectDir, "input-video.mp4"),
  });
  const report = await validateContext(ctx);

  const byRule = new Map<string, number>();
  for (const f of report.findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);

  console.log(
    `run ${run.id}: ${report.errorCount} error(s), ${report.warningCount} warning(s) ` +
      `over ${samples.length} sampled frames — ${run.expectation}`,
  );
  for (const [rule, count] of [...byRule].sort()) console.log(`    ${rule} ×${count}`);

  results.push({
    run: run.id,
    expectation: run.expectation,
    sampledFrames: samples.length,
    errorCount: report.errorCount,
    warningCount: report.warningCount,
    rules: Object.fromEntries([...byRule].sort()),
    findings: report.findings.map((f) => ({
      rule: f.rule,
      severity: f.severity,
      at: f.at,
      ref: f.ref,
      message: f.message,
      evidence: f.evidence,
      hasSuggestedOp: f.suggestedOp !== undefined,
    })),
    skipped: report.skipped,
  });
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(results, null, 2), "utf8");
console.log(`\nwrote ${OUT}`);

/** Materialise a renderable project dir for a spike run, assets linked in. */
async function ensureProject(dir: string, runId: string): Promise<void> {
  const { cp, symlink, stat } = await import("node:fs/promises");
  await mkdir(dir, { recursive: true });
  try {
    await stat(join(dir, "index.html"));
  } catch {
    await cp(join(REPO, `spike-handoff/runs/${runId}/index.html`), join(dir, "index.html"));
  }
  for (const [target, name] of [
    ["../../assets/vendor", "vendor"],
    ["../../assets/fonts", "fonts"],
    ["../../assets/input-video.mp4", "input-video.mp4"],
  ] as const) {
    try {
      await symlink(target, join(dir, name));
    } catch {
      /* already linked */
    }
  }
}
