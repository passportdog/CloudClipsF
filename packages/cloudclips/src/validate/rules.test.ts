/**
 * Guardrail tests. Each rule is exercised on a composition that should trip it
 * and one that should not — a validator that only ever fires is as useless as
 * one that never does.
 */

import { describe, expect, it } from "vitest";
import { openComposition, type Composition } from "@hyperframes/sdk";
import { parseTranscript, type TranscriptWord } from "../transcript.js";
import { buildValidationContext } from "./context.js";
import { validateContext } from "./index.js";
import { checkGrounding } from "./rules/grounding.js";
import { checkTrackOverlap, checkTransformConflict } from "./rules/structure.js";
import { checkPacing, mergeSpans } from "./rules/pacing.js";
import { checkLayout } from "./rules/layout.js";
import {
  contrastRatio,
  mapToSourcePixels,
  parseCssColor,
  relativeLuminance,
  effectiveBackground,
} from "./rules/footageContrast.js";
import type { FrameGeometry, MeasuredElement } from "../measure/geometry.js";

const WORDS: TranscriptWord[] = [
  { text: "six", start: 0.1, end: 0.3 },
  { text: "hours", start: 0.35, end: 0.7 },
  { text: "of", start: 0.75, end: 0.85 },
  { text: "editing", start: 0.9, end: 1.4 },
  { text: "every", start: 1.5, end: 1.7 },
  { text: "week", start: 1.75, end: 2.0 },
];
const transcript = parseTranscript(WORDS, { allowedTerms: ["CloudClips"] });

function compositionHtml(body: string, script = defaultScript()): string {
  return `<!doctype html><html><head></head><body>
<div id="stage" data-composition-id="t" data-start="0" data-duration="20" data-fps="30" data-width="1080" data-height="1920">
  <video id="bg" src="v.mp4" data-start="0" data-duration="20" data-track-index="1"></video>
  ${body}
  <script src="vendor/gsap.min.js"></script>
  <script>${script}</script>
</div></body></html>`;
}

function defaultScript(): string {
  return `(function(){var tl=window.gsap.timeline({paused:true});
    window.__timelines=window.__timelines||{};window.__timelines["t"]=tl;})();`;
}

async function contextFor(html: string, geometry: FrameGeometry[] | null = null) {
  const composition: Composition = await openComposition(html);
  return buildValidationContext({
    composition,
    transcript,
    geometry,
    sourceVideoPath: null,
  });
}

describe("fabricated_content", () => {
  it("blocks a statistic that appears nowhere in the transcript", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="1" data-duration="2" data-track-index="2">
           <div id="stat">72% faster</div>
         </div>`,
      ),
    );
    const findings = checkGrounding(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe("error");
    expect(findings[0]?.ref.domId).toBe("stat");
  });

  it("accepts a numeral the speaker said as a word", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="1" data-duration="2" data-track-index="2">
           <div id="hero">6 HOURS</div>
         </div>`,
      ),
    );
    expect(checkGrounding(ctx)).toHaveLength(0);
  });

  it("accepts a step label, which claims nothing", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="1" data-duration="2" data-track-index="2">
           <div id="a">01</div><div id="b">02</div><div id="c">03</div>
         </div>`,
      ),
    );
    expect(checkGrounding(ctx)).toHaveLength(0);
  });

  it("blocks an invented unit measurement", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="1" data-duration="2" data-track-index="2">
           <div id="size">1.2 GB</div>
         </div>`,
      ),
    );
    expect(checkGrounding(ctx).map((f) => f.ref.domId)).toEqual(["size"]);
  });

  it("blocks a quotation the speaker did not say", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="1" data-duration="2" data-track-index="2">
           <div id="q">"our churn dropped substantially last quarter"</div>
         </div>`,
      ),
    );
    expect(checkGrounding(ctx)[0]?.rule).toBe("fabricated_content");
  });
});

describe("track_overlap", () => {
  it("reports two clips colliding on one track and offers the fix", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div id="a" class="card-host clip" data-start="1" data-duration="3" data-track-index="2"></div>
         <div id="b" class="card-host clip" data-start="2.5" data-duration="2" data-track-index="2"></div>`,
      ),
    );
    const findings = checkTrackOverlap(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe("error");
    expect(findings[0]?.suggestedOp).toMatchObject({ type: "setTiming", start: 4 });
  });

  it("accepts the same clips on different tracks", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div id="a" class="card-host clip" data-start="1" data-duration="3" data-track-index="2"></div>
         <div id="b" class="card-host clip" data-start="2.5" data-duration="2" data-track-index="3"></div>`,
      ),
    );
    expect(checkTrackOverlap(ctx)).toHaveLength(0);
  });
});

describe("transform_conflict", () => {
  const script = `(function(){var tl=window.gsap.timeline({paused:true});
    function slide(sel,t){tl.fromTo(sel,{x:0},{x:80,duration:0.3},t);}
    slide("#moved",1);
    window.__timelines=window.__timelines||{};window.__timelines["t"]=tl;})();`;

  it("catches a CSS transform fighting a helper-authored tween", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="0" data-duration="3" data-track-index="2">
           <div id="moved" style="transform: translateY(20px);">x</div>
         </div>`,
        script,
      ),
    );
    const findings = checkTransformConflict(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ref.domId).toBe("moved");
    expect(findings[0]?.evidence["animatedProperties"]).toEqual(["x"]);
  });

  it("accepts a tween on an element with no inline transform", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="0" data-duration="3" data-track-index="2">
           <div id="moved" style="top: 20px;">x</div>
         </div>`,
        script,
      ),
    );
    expect(checkTransformConflict(ctx)).toHaveLength(0);
  });
});

describe("pacing", () => {
  it("reports a long fade", async () => {
    const script = `(function(){var tl=window.gsap.timeline({paused:true});
      tl.to("#thing",{opacity:0,duration:0.9},4);
      window.__timelines=window.__timelines||{};window.__timelines["t"]=tl;})();`;
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="0" data-duration="6" data-track-index="2">
           <div id="thing">x</div></div>`,
        script,
      ),
    );
    const findings = checkPacing(ctx);
    expect(findings.filter((f) => f.rule === "long_fade")).toHaveLength(1);
  });

  it("reports a long graphic-free stretch", async () => {
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-start="0" data-duration="2" data-track-index="2"></div>
         <div class="card-host clip" data-start="15" data-duration="2" data-track-index="2"></div>`,
      ),
    );
    expect(checkPacing(ctx).filter((f) => f.rule === "dead_space")).toHaveLength(1);
  });

  it("stands the cut rule down when nothing measured which clips are full-bleed", async () => {
    const script = `(function(){var tl=window.gsap.timeline({paused:true});
      tl.fromTo('.card-host[data-card-id="c1"]',{opacity:0},{opacity:1,duration:0.4},0);
      window.__timelines=window.__timelines||{};window.__timelines["t"]=tl;})();`;
    const ctx = await contextFor(
      compositionHtml(
        `<div class="card-host clip" data-card-id="c1" data-start="0" data-duration="3" data-track-index="2"></div>`,
        script,
      ),
    );
    expect(checkPacing(ctx).filter((f) => f.rule === "soft_cut")).toHaveLength(0);
  });

  it("merges overlapping spans", () => {
    expect(
      mergeSpans([
        [0, 2],
        [1, 3],
        [5, 6],
      ]),
    ).toEqual([
      [0, 3],
      [5, 6],
    ]);
  });
});

// ── Geometry-backed rules ─────────────────────────────────────────────────────

function element(over: Partial<MeasuredElement>): MeasuredElement {
  return {
    orderIndex: 10,
    domId: "el",
    hfId: "hf-el",
    tag: "div",
    classNames: [],
    rect: { x: 100, y: 800, width: 880, height: 200 },
    fontSizePx: 200,
    fontWeight: "700",
    color: "rgb(255, 255, 255)",
    backgroundColor: "rgba(0, 0, 0, 0)",
    borderRadiusPx: 0,
    effectiveOpacity: 1,
    text: "HELLO",
    isTextLeaf: true,
    ...over,
  };
}

function frame(elements: MeasuredElement[], video?: FrameGeometry["video"]): FrameGeometry {
  return {
    at: 1,
    stage: { x: 0, y: 0, width: 1080, height: 1920 },
    elements,
    video: video ?? {
      rect: { x: 0, y: 0, width: 1080, height: 1920 },
      objectFit: "cover",
      opacity: 1,
      orderIndex: 1,
    },
  };
}

describe("type scale", () => {
  it("reports a hero rendered under the portrait floor", async () => {
    const ctx = await contextFor(compositionHtml(""), [frame([element({ fontSizePx: 110 })])]);
    const findings = checkLayout(ctx);
    expect(findings.map((f) => f.rule)).toContain("hero_type_too_small");
    expect(findings[0]?.suggestedOp).toMatchObject({ type: "setStyle" });
  });

  it("accepts a small support word paired with a hero — that is word-scale contrast", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([
        element({ domId: "hero", fontSizePx: 200 }),
        element({
          domId: "lead",
          fontSizePx: 36,
          fontWeight: "400",
          rect: { x: 400, y: 740, width: 280, height: 45 },
          text: "took",
        }),
      ]),
    ]);
    expect(checkLayout(ctx).filter((f) => f.rule === "caption_type_too_small")).toHaveLength(0);
  });

  it("reports small type that is carrying the beat alone", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([
        element({
          domId: "only",
          fontSizePx: 30,
          fontWeight: "400",
          rect: { x: 100, y: 900, width: 400, height: 40 },
          text: "a whisper",
        }),
      ]),
    ]);
    expect(checkLayout(ctx).filter((f) => f.rule === "caption_type_too_small")).toHaveLength(1);
  });
});

describe("safe area", () => {
  it("errors on readable text cropped by the frame", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([element({ rect: { x: 900, y: 800, width: 400, height: 200 } })]),
    ]);
    const findings = checkLayout(ctx).filter((f) => f.rule === "text_outside_safe_area");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe("error");
  });

  it("tolerates optical bleed on a full-width hero", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([element({ rect: { x: -5, y: 800, width: 1090, height: 200 } })]),
    ]);
    expect(checkLayout(ctx).filter((f) => f.rule === "text_outside_safe_area")).toHaveLength(0);
  });

  it("ignores a low-opacity decorative echo sliding off frame", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([
        element({
          effectiveOpacity: 0.32,
          rect: { x: 200, y: 800, width: 1000, height: 200 },
        }),
      ]),
    ]);
    expect(checkLayout(ctx).filter((f) => f.rule === "text_outside_safe_area")).toHaveLength(0);
  });
});

describe("stack layout", () => {
  it("reports a portrait source docked into a small floating box", async () => {
    const ctx = await contextFor(compositionHtml(""), [
      frame([], {
        rect: { x: 302, y: 60, width: 475, height: 845 },
        objectFit: "cover",
        opacity: 1,
        orderIndex: 1,
      }),
    ]);
    expect(checkLayout(ctx).map((f) => f.rule)).toContain("stack_layout_dead_space");
  });

  it("accepts a full-bleed source", async () => {
    const ctx = await contextFor(compositionHtml(""), [frame([])]);
    expect(checkLayout(ctx).filter((f) => f.rule === "stack_layout_dead_space")).toHaveLength(0);
  });
});

describe("contrast maths", () => {
  it("computes a known WCAG ratio", () => {
    const white = relativeLuminance(255, 255, 255);
    const black = relativeLuminance(0, 0, 0);
    expect(contrastRatio(white, black)).toBeCloseTo(21, 1);
  });

  it("parses rgb and rgba", () => {
    expect(parseCssColor("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseCssColor("rgba(10, 20, 30, 0.42)")?.a).toBeCloseTo(0.42, 5);
  });

  it("maps a stage rect into source pixels under object-fit: cover", () => {
    const region = mapToSourcePixels(
      { x: 0, y: 0, width: 1080, height: 1920 },
      { x: 0, y: 0, width: 1080, height: 1920 },
      "cover",
      { width: 1280, height: 2276 },
    );
    // The whole frame maps back to the whole source, clamped to even pixels.
    expect(region?.width).toBe(1280);
    expect(region?.height).toBe(2276);
  });

  it("never produces a degenerate crop region", () => {
    const region = mapToSourcePixels(
      { x: 0, y: 1919, width: 1080, height: 1 },
      { x: 0, y: 0, width: 1080, height: 1920 },
      "cover",
      { width: 1280, height: 2276 },
    );
    expect(region!.width).toBeGreaterThanOrEqual(4);
    expect(region!.height).toBeGreaterThanOrEqual(4);
    expect(region!.y + region!.height).toBeLessThanOrEqual(2276);
  });

  it("composites a scrim over the footage but not a backdrop behind it", () => {
    const text = element({ orderIndex: 10 });
    const scrim = element({
      orderIndex: 5,
      isTextLeaf: false,
      text: null,
      backgroundColor: "rgba(10, 16, 31, 0.42)",
      rect: { x: 0, y: 0, width: 1080, height: 1920 },
    });
    const backdrop = element({
      orderIndex: 0,
      isTextLeaf: false,
      text: null,
      backgroundColor: "rgb(255, 255, 255)",
      rect: { x: 0, y: 0, width: 1080, height: 1920 },
    });
    const f = frame([backdrop, scrim, text]);
    const behind = effectiveBackground(f, text, { r: 200, g: 200, b: 200 });
    // Darkened by the scrim, and untouched by the white plate painted behind the video.
    expect(behind.r).toBeLessThan(200);
    expect(behind.r).toBeGreaterThan(100);
  });
});

describe("report assembly", () => {
  it("excuses a warning with a recorded exception but never an error", async () => {
    const html = compositionHtml(
      `<div id="a" class="card-host clip" data-start="1" data-duration="3" data-track-index="2"></div>
       <div id="b" class="card-host clip" data-start="2.5" data-duration="2" data-track-index="2"></div>
       <div class="card-host clip" data-start="15" data-duration="1" data-track-index="3"></div>`,
    );
    const composition = await openComposition(html);
    const ctx = buildValidationContext({
      composition,
      transcript,
      exceptions: [
        { rule: "dead_space", reason: "planned breathing beat" },
        { rule: "track_overlap", reason: "should not be honoured" },
      ],
    });
    const report = await validateContext(ctx);
    expect(report.excused.map((e) => e.rule)).toEqual(["dead_space"]);
    expect(report.findings.map((f) => f.rule)).toContain("track_overlap");
    expect(report.blocksExport).toBe(true);
  });

  it("names the rules it could not run instead of passing silently", async () => {
    const report = await validateContext(await contextFor(compositionHtml("")));
    expect(report.skipped.map((s) => s.rule)).toContain("hero_type_too_small");
    expect(report.skipped.map((s) => s.rule)).toContain("footage_contrast_low");
  });
});
