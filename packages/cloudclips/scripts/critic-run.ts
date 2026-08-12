/**
 * One critic-and-revision cycle against a real project, written to evidence.
 *
 * Usage: bun scripts/critic-run.ts <projectDir> [outputJsonPath]
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { openProject, ORIGIN_AGENT } from "../src/project.js";
import { runCriticCycle, formatCriticCycle } from "../src/critic.js";
import { measureGeometry } from "../src/measure/geometry.js";
import { buildValidationContext } from "../src/validate/context.js";
import { defaultSampleTimes } from "../src/validate/sampling.js";

const REPO = resolve(import.meta.dirname, "../../..");
const projectDir = process.argv[2] ?? join(REPO, "stage1/workspace/loop/run09");
const OUT = process.argv[3] ?? join(REPO, "stage1/evidence/critic-cycle.json");

const PREVIEW_OPTIONS = {
  settleMs: 250,
  mediaProxies: {
    "input-video.mp4": join(REPO, "stage1/workspace/assets/input-video-proxy.webm"),
  },
} as const;

const session = await openProject(projectDir);

const base = buildValidationContext({
  composition: session.composition,
  transcript: session.transcript,
});
const sampleTimes = defaultSampleTimes(base.clips, base.compositionDuration);
const measure = () => measureGeometry(projectDir, sampleTimes, PREVIEW_OPTIONS);

const result = await runCriticCycle({
  composition: session.composition,
  transcript: session.transcript,
  geometry: await measure(),
  sourceVideoPath: join(projectDir, session.record.source.video),
  exceptions: session.record.exceptions,
  origin: ORIGIN_AGENT,
  remeasure: measure,
});

await session.save();
await session.close();

console.log(formatCriticCycle(result));

const payload = {
  project: projectDir,
  exceptions: session.record.exceptions,
  before: summarize(result.before),
  after: summarize(result.after),
  applied: result.applied.map((a) => ({
    rule: a.finding.rule,
    ref: a.finding.ref,
    at: a.finding.at,
    message: a.finding.message,
    op: a.op,
    patches: a.patches,
    inversePatches: a.inversePatches,
  })),
  reverted: result.reverted,
  skipped: result.skipped.map((s) => ({
    rule: s.finding.rule,
    ref: s.finding.ref,
    at: s.finding.at,
    message: s.finding.message,
    reason: s.reason,
  })),
};

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(payload, null, 2), "utf8");
console.log(`\nwrote ${OUT}`);

function summarize(report: (typeof result)["before"]) {
  const byRule = new Map<string, number>();
  for (const f of report.findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  return {
    errorCount: report.errorCount,
    warningCount: report.warningCount,
    excusedCount: report.excused.length,
    blocksExport: report.blocksExport,
    rules: Object.fromEntries([...byRule].sort()),
  };
}
