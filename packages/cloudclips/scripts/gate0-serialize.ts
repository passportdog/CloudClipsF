/**
 * Gate 0, steps 1-2: openComposition() on a spike composition, serialize back
 * out with zero edits, and report exactly what the SDK round-trip changed.
 *
 * Usage: bun scripts/gate0-serialize.ts <in.html> <out.html>
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { openComposition } from "@hyperframes/sdk";

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error("usage: gate0-serialize.ts <in.html> <out.html>");
  process.exit(2);
}

const original = await readFile(inPath, "utf8");
const comp = await openComposition(original);
const serialized = comp.serialize();

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, serialized, "utf8");

console.log(
  JSON.stringify(
    {
      input: inPath,
      output: outPath,
      byteIdentical: original === serialized,
      originalBytes: original.length,
      serializedBytes: serialized.length,
      elementCount: comp.getElements().length,
      rootCount: comp.getRootElements().length,
      animationIds: comp.getAllAnimationIds().size,
    },
    null,
    2,
  ),
);
