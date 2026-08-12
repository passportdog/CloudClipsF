/**
 * Critic tests. The cycle must fix what is mechanical, leave what is not, and
 * never leave the composition worse than it found it.
 */

import { describe, expect, it } from "vitest";
import { openComposition } from "@hyperframes/sdk";
import { runCriticCycle, formatCriticCycle } from "./critic.js";
import { parseTranscript, type TranscriptWord } from "./transcript.js";
import type { FrameGeometry, MeasuredElement } from "./measure/geometry.js";

const WORDS: TranscriptWord[] = [
  { text: "six", start: 0.1, end: 0.3 },
  { text: "hours", start: 0.4, end: 0.8 },
];
const transcript = parseTranscript(WORDS);
const ORIGIN = "test:agent";

function overlapping(): string {
  return `<!doctype html><html><head></head><body>
<div id="stage" data-composition-id="t" data-start="0" data-duration="10" data-fps="30" data-width="1080" data-height="1920">
  <div id="a" class="card-host clip" data-start="1" data-duration="3" data-track-index="2"><div id="ta">SIX</div></div>
  <div id="b" class="card-host clip" data-start="2.5" data-duration="2" data-track-index="2"><div id="tb">HOURS</div></div>
  <script src="vendor/gsap.min.js"></script>
  <script>(function(){var tl=window.gsap.timeline({paused:true});
    window.__timelines=window.__timelines||{};window.__timelines["t"]=tl;})();</script>
</div></body></html>`;
}

describe("critic cycle", () => {
  it("applies the deterministic correction for a track overlap and records the patches", async () => {
    const composition = await openComposition(overlapping());
    const result = await runCriticCycle({ composition, transcript, origin: ORIGIN });

    expect(result.before.errorCount).toBe(1);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0]?.finding.rule).toBe("track_overlap");
    expect(result.applied[0]?.op).toMatchObject({ type: "setTiming", start: 4 });
    expect(result.applied[0]?.patches.length).toBeGreaterThan(0);
    expect(result.applied[0]?.inversePatches.length).toBeGreaterThan(0);
    expect(result.after.errorCount).toBe(0);
  });

  it("tags corrections with the agent origin", async () => {
    const composition = await openComposition(overlapping());
    const origins: unknown[] = [];
    composition.on("patch", (e) => origins.push(e.origin));
    await runCriticCycle({ composition, transcript, origin: ORIGIN });
    expect(origins).toEqual([ORIGIN]);
  });

  it("leaves a finding with no determinate fix for a human", async () => {
    const html = overlapping().replace('<div id="ta">SIX</div>', '<div id="ta">72% faster</div>');
    const composition = await openComposition(html);
    const result = await runCriticCycle({ composition, transcript, origin: ORIGIN });

    const fabricated = result.skipped.find((s) => s.finding.rule === "fabricated_content");
    expect(fabricated).toBeDefined();
    expect(fabricated?.reason).toMatch(/human decision/);
    // And it is still blocking export — the critic did not paper over it.
    expect(result.after.blocksExport).toBe(true);
  });

  it("declines a layout-changing correction when it cannot verify the result", async () => {
    const composition = await openComposition(overlapping());
    const geometry = frames(smallHero());
    const result = await runCriticCycle({ composition, transcript, geometry, origin: ORIGIN });

    const typeFinding = result.skipped.find((s) => s.finding.rule === "hero_type_too_small");
    expect(typeFinding).toBeDefined();
    expect(typeFinding?.reason).toMatch(/re-measure/);
  });

  it("applies a type-floor correction when a re-measure is available", async () => {
    const composition = await openComposition(overlapping());
    const before = frames(smallHero());
    const after = frames({ ...smallHero(), fontSizePx: 180 });

    const result = await runCriticCycle({
      composition,
      transcript,
      geometry: before,
      origin: ORIGIN,
      remeasure: async () => after,
    });

    expect(result.applied.map((a) => a.finding.rule)).toContain("hero_type_too_small");
    expect(result.after.warningCount).toBeLessThan(result.before.warningCount);
  });

  it("reverts every correction when one of them introduces an error", async () => {
    const composition = await openComposition(overlapping());
    const beforeHtml = composition.serialize();
    const before = frames(smallHero());
    // Re-measure reports the enlarged word now hanging off the frame.
    const after = frames({
      ...smallHero(),
      fontSizePx: 180,
      rect: { x: 100, y: 800, width: 1400, height: 220 },
    });

    const result = await runCriticCycle({
      composition,
      transcript,
      geometry: before,
      origin: ORIGIN,
      remeasure: async () => after,
    });

    expect(result.reverted.length).toBeGreaterThan(0);
    expect(result.applied).toHaveLength(0);
    expect(composition.serialize()).toBe(beforeHtml);
  });

  it("renders a cycle a person can read", async () => {
    const composition = await openComposition(overlapping());
    const text = formatCriticCycle(
      await runCriticCycle({ composition, transcript, origin: ORIGIN }),
    );
    expect(text).toMatch(/critic: 1 error/);
    expect(text).toMatch(/fixed\s+track_overlap/);
  });
});

/** One measured frame carrying the given elements, video absent. */
function frames(...elements: MeasuredElement[]): FrameGeometry[] {
  return [{ at: 1, stage: { x: 0, y: 0, width: 1080, height: 1920 }, video: null, elements }];
}

function smallHero(): MeasuredElement {
  return {
    orderIndex: 5,
    domId: "ta",
    hfId: null,
    tag: "div",
    classNames: [],
    rect: { x: 100, y: 800, width: 880, height: 130 },
    fontSizePx: 110,
    fontWeight: "700",
    color: "rgb(255,255,255)",
    backgroundColor: "rgba(0,0,0,0)",
    borderRadiusPx: 0,
    effectiveOpacity: 1,
    text: "SIX",
    isTextLeaf: true,
  };
}
