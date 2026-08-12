/**
 * Lifecycle tests: the claims the sprint's exit criteria rest on.
 * Serialization round-trip, save/reopen equality, manual-edit persistence,
 * agent-patch persistence, and unrelated state surviving a targeted edit.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openComposition } from "@hyperframes/sdk";
import {
  compositionDigest,
  createProject,
  openProject,
  ORIGIN_AGENT,
  ORIGIN_USER,
} from "./project.js";
import type { TranscriptWord } from "./transcript.js";

const TRANSCRIPT: TranscriptWord[] = [
  { text: "six", start: 0.1, end: 0.3 },
  { text: "hours", start: 0.35, end: 0.7 },
  { text: "became", start: 0.8, end: 1.1 },
  { text: "six", start: 1.2, end: 1.4 },
  { text: "minutes", start: 1.45, end: 1.9 },
];

function composition(): string {
  return `<!doctype html><html><head><style>.h{font-size:200px}</style></head><body>
<div id="stage" data-composition-id="t" data-start="0" data-duration="5" data-fps="30" data-width="1080" data-height="1920">
  <video id="bg" src="input-video.mp4" data-start="0" data-duration="5" data-track-index="1"></video>
  <div class="card-host clip" data-card-id="card-01" data-start="0" data-duration="2" data-track-index="2">
    <div class="h" id="hero">SIX HOURS</div>
    <div id="sub">became</div>
  </div>
  <div class="card-host clip" data-card-id="card-02" data-start="2.5" data-duration="2" data-track-index="2">
    <div class="h" id="hero2">SIX MINUTES</div>
  </div>
  <script src="vendor/gsap.min.js"></script>
  <script>
    (function () {
      var tl = window.gsap.timeline({ paused: true });
      function pop(sel, t, d) {
        tl.fromTo(sel, { opacity: 0 }, { opacity: 1, duration: d || 0.3, ease: "power2.out" }, t);
      }
      pop("#hero", 0.1);
      pop("#sub", 0.8, 0.2);
      pop("#hero2", 2.6);
      tl.to('.card-host[data-card-id="card-01"]', { opacity: 0, duration: 0.3 }, 1.7);
      window.__timelines = window.__timelines || {};
      window.__timelines["t"] = tl;
    })();
  </script>
</div>
</body></html>`;
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cloudclips-project-"));
  await writeFile(join(dir, "input-video.mp4"), "not a real video", "utf8");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function newProject() {
  return createProject({
    dir,
    name: "test project",
    compositionHtml: composition(),
    sourceVideo: "input-video.mp4",
    transcript: TRANSCRIPT,
  });
}

describe("serialization round-trip", () => {
  it("returns an equivalent document with the timeline script intact", async () => {
    const original = composition();
    const comp = await openComposition(original);
    const serialized = comp.serialize();

    // Not byte-identical — the SDK stamps ids and normalises entities — but the
    // timeline script and every element's content survive unchanged.
    const script = (html: string) => /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    expect(script(serialized)).toBe(script(original));

    const reparsed = await openComposition(serialized);
    expect(compositionDigest(reparsed)).toBe(compositionDigest(comp));
  });
});

describe("project lifecycle", () => {
  it("flattens the timeline on ingest and records that it did", async () => {
    const record = await newProject();
    expect(record.composition.normalization.applied).toBe(true);
    expect(record.composition.normalization.tweenCount).toBe(4);

    const session = await openProject(dir);
    const ids = [...session.composition.getAllAnimationIds()];
    expect(ids.filter((id) => id.startsWith("__unresolved__"))).toHaveLength(0);
    expect(ids).toHaveLength(4);
    await session.close();
  });

  it("is unchanged across save, close and reopen", async () => {
    await newProject();
    const first = await openProject(dir);
    const before = first.digest();
    await first.save();
    await first.close();

    const second = await openProject(dir);
    expect(second.digest()).toBe(before);
    await second.close();
  });

  it("persists a human edit and tags it with the user origin", async () => {
    await newProject();
    const session = await openProject(dir);
    const hero = session.composition.getElements().find((e) => e.attributes["id"] === "hero");
    session.dispatchUser({ type: "setText", target: hero!.id, value: "SIX WEEKS" }, "typo fix");
    await session.close();

    const reopened = await openProject(dir);
    const after = reopened.composition.getElements().find((e) => e.attributes["id"] === "hero");
    expect(after?.text).toBe("SIX WEEKS");

    const history = await reopened.readHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.origin).toBe(ORIGIN_USER);
    expect(history[0]?.opTypes).toEqual(["setText"]);
    expect(history[0]?.note).toBe("typo fix");
    expect(history[0]?.patches[0]?.path).toContain("/text");
    expect(history[0]?.inversePatches[0]?.value).toBe("SIX HOURS");
    await reopened.close();
  });

  it("persists an agent edit distinguishably from a human one", async () => {
    await newProject();
    const session = await openProject(dir);
    const els = session.composition.getElements();
    session.dispatchUser(
      { type: "setText", target: els.find((e) => e.attributes["id"] === "hero")!.id, value: "H" },
      "human",
    );
    session.dispatchAgent(
      { type: "setText", target: els.find((e) => e.attributes["id"] === "sub")!.id, value: "A" },
      "agent",
    );
    await session.close();

    const reopened = await openProject(dir);
    const history = await reopened.readHistory();
    expect(history.map((h) => h.origin)).toEqual([ORIGIN_USER, ORIGIN_AGENT]);
    expect(history.map((h) => h.seq)).toEqual([0, 1]);
    await reopened.close();
  });

  it("leaves unrelated state alone under a targeted edit", async () => {
    await newProject();
    const session = await openProject(dir);
    const snapshot = (s: typeof session) =>
      s.composition
        .getElements()
        .filter((e) => e.attributes["id"] !== "hero")
        .map((e) => `${e.attributes["id"] ?? e.id}|${e.text}|${JSON.stringify(e.inlineStyles)}`);

    const before = snapshot(session);
    const traceBefore = session.trace();

    const hero = session.composition.getElements().find((e) => e.attributes["id"] === "hero");
    session.dispatchUser({ type: "setText", target: hero!.id, value: "CHANGED" });

    expect(snapshot(session)).toEqual(before);
    expect(session.trace().calls).toEqual(traceBefore.calls);
    await session.close();
  });

  it("keeps the composition file readable as plain HyperFrames HTML", async () => {
    await newProject();
    const html = await readFile(join(dir, "index.html"), "utf8");
    expect(html).toContain('data-composition-id="t"');
    expect(html).toContain('class="card-host clip"');
    // Ingest replaced the timeline script, and nothing else.
    expect(html).toContain("Flattened by CloudClips ingest");
    expect(html).toContain('<script src="vendor/gsap.min.js">');
  });
});
