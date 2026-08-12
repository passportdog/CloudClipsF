import { describe, expect, it } from "vitest";
import { traceTimeline, tracesEqual, traceDiff, extractTimelineScript } from "./trace.js";
import { flattenTimeline, buildFlatScript } from "./flatten.js";
import { analyzeFunctionSource } from "./fnSafety.js";

/** A composition in the shape the spike's agents wrote: helper-wrapped tweens. */
function helperAuthored(): string {
  return `<!doctype html><html><head></head><body>
<div id="stage" data-composition-id="t" data-start="0" data-duration="5" data-width="1080" data-height="1920">
  <div class="card-host clip" data-card-id="card-01" data-start="0" data-duration="2" data-track-index="2">
    <div id="hero">HELLO</div>
  </div>
  <script src="vendor/gsap.min.js"></script>
  <script>
    (function () {
      var tl = window.gsap.timeline({ paused: true });
      var Q = function (t) { return Math.round(t * 30) / 30; };
      var host = function (id) { return '.card-host[data-card-id="' + id + '"]'; };
      function pop(sel, t, d) {
        tl.fromTo(sel, { opacity: 0 }, { opacity: 1, duration: d || 0.3, ease: "power2.out" }, Q(t));
      }
      pop(host("card-01"), 0.5);
      pop("#hero", 0.62, 0.25);
      window.__timelines = window.__timelines || {};
      window.__timelines["t"] = tl;
    })();
  </script>
</div>
</body></html>`;
}

describe("timeline trace", () => {
  it("resolves helper-authored tweens the static parser cannot name", () => {
    const trace = traceTimeline(helperAuthored());
    expect(trace.tweens).toHaveLength(2);
    expect(trace.tweens[0]?.selector).toBe('.card-host[data-card-id="card-01"]');
    expect(trace.tweens[0]?.position).toBeCloseTo(0.5, 5);
    expect(trace.tweens[1]?.selector).toBe("#hero");
    expect(trace.tweens[1]?.duration).toBe(0.25);
    expect(trace.timelineIds).toEqual(["t"]);
  });

  it("applies a helper's default argument the way the browser would", () => {
    const trace = traceTimeline(helperAuthored());
    expect(trace.tweens[0]?.duration).toBe(0.3);
  });

  it("refuses a non-deterministic timeline instead of tracing it", () => {
    const html = helperAuthored().replace("Math.round(t * 30) / 30", "Math.random()");
    expect(() => traceTimeline(html)).toThrow(/non-deterministic/);
  });

  it("reports a composition with no timeline script", () => {
    expect(() => traceTimeline("<html><body><p>hi</p></body></html>")).toThrow(
      /no inline timeline script/,
    );
  });

  it("finds identical traces equal and unequal traces different", () => {
    const a = traceTimeline(helperAuthored());
    const b = traceTimeline(helperAuthored());
    expect(tracesEqual(a, b)).toBe(true);

    const changed = traceTimeline(helperAuthored().replace("0.62, 0.25", "0.62, 0.9"));
    expect(tracesEqual(a, changed)).toBe(false);
    expect(traceDiff(a, changed).join()).toMatch(/args/);
  });

  it("extracts the last inline script, not a vendor src script", () => {
    expect(extractTimelineScript(helperAuthored())).toContain("gsap.timeline");
  });
});

describe("timeline flattener", () => {
  it("makes every tween a literal call and proves the trace is unchanged", () => {
    const original = traceTimeline(helperAuthored());
    const result = flattenTimeline(helperAuthored());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.tweenCount).toBe(2);
    expect(result.html).toContain('tl.fromTo(".card-host[data-card-id=\\"card-01\\"]"');
    expect(result.html).not.toContain("function pop");
    expect(tracesEqual(original, traceTimeline(result.html))).toBe(true);
  });

  it("refuses a composition that builds DOM at script time", () => {
    const html = helperAuthored().replace(
      "var tl = window.gsap.timeline({ paused: true });",
      "document.createElement('div');\n      var tl = window.gsap.timeline({ paused: true });",
    );
    const result = flattenTimeline(html);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("E_BUILD_TIME_DOM");
  });

  it("refuses a tween whose target is an object rather than a selector", () => {
    const html = helperAuthored().replace(
      'pop("#hero", 0.62, 0.25);',
      "var counter = { v: 0 };\n      tl.to(counter, { v: 10, duration: 1 }, 1);",
    );
    const result = flattenTimeline(html);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("E_OBJECT_TARGET");
  });

  it("keeps a self-contained function value but refuses one carrying a closure", () => {
    const selfContained = helperAuthored().replace(
      'pop("#hero", 0.62, 0.25);',
      'tl.fromTo("#hero", { x: function (i) { return i * 4; } }, { x: 0, duration: 0.2 }, 1);',
    );
    expect(flattenTimeline(selfContained).ok).toBe(true);

    const closure = helperAuthored().replace(
      'pop("#hero", 0.62, 0.25);',
      'var k = 4;\n      tl.fromTo("#hero", { x: function (i) { return i * k; } }, { x: 0, duration: 0.2 }, 1);',
    );
    const result = flattenTimeline(closure);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("E_FUNCTION_VALUE");
  });

  it("emits a script that re-registers the timeline ids", () => {
    const trace = traceTimeline(helperAuthored());
    expect(buildFlatScript(trace)).toContain('window.__timelines["t"] = tl;');
  });
});

describe("function closure analysis", () => {
  it("accepts a function of its own parameters", () => {
    expect(analyzeFunctionSource("function (i) { return -(i - 4.5) * 9; }").safe).toBe(true);
  });

  it("accepts deterministic globals", () => {
    expect(analyzeFunctionSource("function (i) { return Math.sin(i); }").safe).toBe(true);
  });

  it("rejects a function reading an outer binding", () => {
    const result = analyzeFunctionSource("function () { return counter.v; }");
    expect(result.safe).toBe(false);
    expect(result.freeIdentifiers).toContain("counter");
  });

  it("does not mistake a property name for a free identifier", () => {
    expect(analyzeFunctionSource("function (o) { return o.counter; }").safe).toBe(true);
  });

  it("treats unparseable source as unsafe", () => {
    expect(analyzeFunctionSource("function ( {{{").safe).toBe(false);
  });
});
