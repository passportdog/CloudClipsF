/**
 * Dev probe: what does the SDK actually see in a spike composition?
 * Usage: bun scripts/probe.ts <composition.html>
 */
import { readFile } from "node:fs/promises";
import { openComposition } from "@hyperframes/sdk";

const inPath = process.argv[2];
if (!inPath) {
  console.error("usage: probe.ts <composition.html>");
  process.exit(2);
}

const comp = await openComposition(await readFile(inPath, "utf8"));
const els = comp.getElements();

console.log(`elements: ${els.length}`);
console.log(`animationIds: ${[...comp.getAllAnimationIds()].join(", ")}`);
console.log("\n— clips (data-start bearing) —");
for (const el of els) {
  if (el.start === null) continue;
  console.log(
    `${el.id}\t${el.attributes["id"] ?? el.attributes["data-card-id"] ?? el.tag}\tstart=${el.start} dur=${el.duration} track=${el.trackIndex}`,
  );
}
console.log("\n— text-bearing elements (first 25) —");
let n = 0;
for (const el of els) {
  if (!el.text || !el.text.trim()) continue;
  if (n++ >= 25) break;
  console.log(`${el.id}\t#${el.attributes["id"] ?? "-"}\t${JSON.stringify(el.text.slice(0, 48))}`);
}

const timings = comp.getElementTimings();
console.log(`\nelementTimings entries: ${Object.keys(timings).length}`);
const first = Object.entries(timings).slice(0, 5);
for (const [id, t] of first) console.log(`${id} -> ${JSON.stringify(t)}`);
