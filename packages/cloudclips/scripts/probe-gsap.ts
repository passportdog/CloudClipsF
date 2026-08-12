/**
 * Dev probe: can the SDK mutate the addressable tweens in a spike composition?
 * Usage: bun scripts/probe-gsap.ts <composition.html>
 */
import { readFile } from "node:fs/promises";
import { openComposition } from "@hyperframes/sdk";

const inPath = process.argv[2];
if (!inPath) {
  console.error("usage: probe-gsap.ts <composition.html>");
  process.exit(2);
}

const html = await readFile(inPath, "utf8");
const comp = await openComposition(html);
const ids = [...comp.getAllAnimationIds()];
const addressable = ids.filter((id) => !id.startsWith("__unresolved__"));

console.log(`total ids: ${ids.length}  addressable: ${addressable.length}`);

for (const animationId of addressable.slice(0, 3)) {
  const res = comp.can({ type: "setGsapTween", animationId, properties: { duration: 0.9 } });
  console.log(`can(setGsapTween ${animationId}) -> ${JSON.stringify(res)}`);
}

const target = addressable.find((id) => id.includes("c14-g1"));
if (target) {
  const before = comp.serialize();
  comp.dispatch(
    { type: "setGsapTween", animationId: target, properties: { duration: 0.9 } },
    { origin: "probe" },
  );
  const after = comp.serialize();
  console.log(`\nmutated ${target}: serialize changed = ${before !== after}`);
  const b = before.split("\n");
  after.split("\n").forEach((line, i) => {
    if (b[i] !== line) console.log(`  L${i}: ${b[i]?.trim()}\n    -> ${line.trim()}`);
  });
}

// Can we address a helper-authored tween at all?
const unresolved = ids.filter((id) => id.startsWith("__unresolved__"));
console.log(`\nunresolved ids (each stands for MANY runtime tweens): ${unresolved.length}`);
for (const id of unresolved) console.log(`  ${id}`);
