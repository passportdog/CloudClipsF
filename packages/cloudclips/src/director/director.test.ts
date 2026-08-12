/**
 * Director tests.
 *
 * The load-bearing property is that a revision aimed at something that is not
 * there fails loudly and changes nothing — a silent partial edit is how an
 * agent quietly corrupts someone's work.
 */

import { describe, expect, it } from "vitest";
import { openComposition, type Composition } from "@hyperframes/sdk";
import { flattenTimeline } from "../timeline/flatten.js";
import { traceTimeline } from "../timeline/trace.js";
import { applyRevision, planRevision } from "./index.js";

const ORIGIN = "test:agent";

function source(): string {
  return `<!doctype html><html><head></head><body>
<div id="stage" data-composition-id="t" data-start="0" data-duration="10" data-fps="30" data-width="1080" data-height="1920">
  <div class="card-host clip" data-card-id="card-14" data-start="4" data-duration="2.35" data-track-index="3">
    <div id="c14-every">every</div>
    <div id="c14-editable">EDITABLE</div>
  </div>
  <div class="card-host clip" data-card-id="card-15" data-start="7.5" data-duration="2" data-track-index="2">
    <div id="c15-ask">ASK</div>
  </div>
  <script src="vendor/gsap.min.js"></script>
  <script>
    (function () {
      var tl = window.gsap.timeline({ paused: true });
      var host = function (id) { return '.card-host[data-card-id="' + id + '"]'; };
      function pop(sel, t, d) {
        tl.fromTo(sel, { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: d || 0.3, ease: "back.out(1.6)" }, t);
      }
      function exit(id, t) { tl.to(host(id), { opacity: 0, duration: 0.3 }, t); }
      pop("#c14-every", 4.1, 0.2);
      pop("#c14-editable", 5.4, 0.3);
      exit("card-14", 6.05);
      pop("#c15-ask", 7.6);
      window.__timelines = window.__timelines || {};
      window.__timelines["t"] = tl;
    })();
  </script>
</div></body></html>`;
}

/** Tweens that differ between two traces, positionally matched. */
function changedTweens(
  before: ReturnType<typeof traceTimeline>,
  after: ReturnType<typeof traceTimeline>,
) {
  expect(after.tweens).toHaveLength(before.tweens.length);
  return after.tweens.filter((t, i) => JSON.stringify(t) !== JSON.stringify(before.tweens[i]));
}

/** The composition as CloudClips stores it: timeline flattened on ingest. */
async function ingested(edit?: (html: string) => string): Promise<Composition> {
  const flat = flattenTimeline(edit ? edit(source()) : source());
  if (!flat.ok) throw new Error(`fixture is not flattenable: ${flat.reason}`);
  return openComposition(flat.html);
}

describe("target resolution", () => {
  it("fails safely when the target does not exist", async () => {
    const composition = await ingested();
    const before = composition.serialize();

    const result = applyRevision(
      composition,
      { instruction: "x", intents: [{ kind: "setText", target: "#gone", value: "hi" }] },
      { origin: ORIGIN },
    );

    expect(result.refused).toBe(true);
    expect(result.applied).toEqual([]);
    expect(result.plan.problems[0]?.code).toBe("E_TARGET_NOT_FOUND");
    expect(composition.serialize()).toBe(before);
  });

  it("fails safely when the target exists but has no tween", async () => {
    const composition = await ingested();
    const result = planRevision(composition, {
      instruction: "x",
      intents: [{ kind: "retimeTween", target: "c15-ask", atSeconds: 99 }],
    });
    expect(result.complete).toBe(false);
    expect(result.problems[0]?.code).toBe("E_NO_TWEEN_ON_TARGET");
  });

  it("refuses the whole revision when only part of it resolves", async () => {
    const composition = await ingested();
    const before = composition.serialize();

    const result = applyRevision(
      composition,
      {
        instruction: "two things",
        intents: [
          { kind: "setText", target: "c14-editable", value: "STILL EDITABLE" },
          { kind: "setText", target: "does-not-exist", value: "nope" },
        ],
      },
      { origin: ORIGIN },
    );

    expect(result.refused).toBe(true);
    expect(composition.serialize()).toBe(before);
  });

  it("applies the resolvable part when the caller explicitly allows it", async () => {
    const composition = await ingested();
    const result = applyRevision(
      composition,
      {
        instruction: "two things",
        intents: [
          { kind: "setText", target: "c14-editable", value: "STILL EDITABLE" },
          { kind: "setText", target: "does-not-exist", value: "nope" },
        ],
      },
      { origin: ORIGIN, allowPartial: true },
    );
    expect(result.refused).toBe(false);
    expect(result.applied).toHaveLength(1);
    expect(composition.getElements().find((e) => e.attributes["id"] === "c14-editable")?.text).toBe(
      "STILL EDITABLE",
    );
  });
});

describe("retimeTween", () => {
  it("changes only the named tween's duration", async () => {
    const composition = await ingested();
    const before = traceTimeline(composition.serialize());

    applyRevision(
      composition,
      {
        instruction: "slow the slam",
        intents: [{ kind: "retimeTween", target: "c14-editable", bySeconds: 0.4 }],
      },
      { origin: ORIGIN },
    );

    const changed = changedTweens(before, traceTimeline(composition.serialize()));
    expect(changed).toHaveLength(1);
    expect(changed[0]?.selector).toBe("#c14-editable");
    expect(changed[0]?.duration).toBeCloseTo(0.7, 5);
  });

  it("asks which tween when the element has more than one", async () => {
    const composition = await ingested((html) =>
      html.replace(
        'pop("#c14-editable", 5.4, 0.3);',
        'pop("#c14-editable", 5.4, 0.3);\n      pop("#c14-editable", 5.9, 0.2);',
      ),
    );

    const plan = planRevision(composition, {
      instruction: "x",
      intents: [{ kind: "retimeTween", target: "c14-editable", bySeconds: 0.2 }],
    });
    expect(plan.problems[0]?.code).toBe("E_AMBIGUOUS_TWEEN");

    const disambiguated = planRevision(composition, {
      instruction: "x",
      intents: [{ kind: "retimeTween", target: "c14-editable", bySeconds: 0.2, atSeconds: 5.9 }],
    });
    expect(disambiguated.complete).toBe(true);
  });

  it("explains itself when the timeline was never flattened", async () => {
    const composition = await openComposition(source());
    const plan = planRevision(composition, {
      instruction: "x",
      intents: [{ kind: "retimeTween", target: "c14-editable", bySeconds: 0.4 }],
    });
    expect(plan.problems[0]?.code).toBe("E_NO_TWEEN_ON_TARGET");
    expect(plan.problems[0]?.message).toMatch(/flattened/);
  });
});

describe("holdLonger", () => {
  it("extends the enclosing clip and pushes its exit back by the same amount", async () => {
    const composition = await ingested();
    const before = traceTimeline(composition.serialize());

    const result = applyRevision(
      composition,
      {
        instruction: "make the EDITABLE slam hold 0.4s longer",
        intents: [{ kind: "holdLonger", target: "c14-editable", bySeconds: 0.4 }],
      },
      { origin: ORIGIN },
    );
    expect(result.refused).toBe(false);
    expect(result.applied.map((op) => op.type)).toEqual(["setTiming", "setGsapTween"]);

    const card = composition.getElements().find((e) => e.attributes["data-card-id"] === "card-14");
    const timing = composition.getElementTimings()[card!.id];
    expect(timing?.exitAt).toBeCloseTo(6.75, 5);

    const changed = changedTweens(before, traceTimeline(composition.serialize()));
    expect(changed).toHaveLength(1);
    expect(changed[0]?.selector).toBe('.card-host[data-card-id="card-14"]');
    expect(changed[0]?.position).toBeCloseTo(6.45, 5);
  });

  it("leaves every other clip's timing and motion alone", async () => {
    const composition = await ingested();
    const otherBefore = composition
      .getElements()
      .find((e) => e.attributes["data-card-id"] === "card-15");
    const timingBefore = composition.getElementTimings()[otherBefore!.id];

    applyRevision(
      composition,
      {
        instruction: "hold it",
        intents: [{ kind: "holdLonger", target: "c14-editable", bySeconds: 0.4 }],
      },
      { origin: ORIGIN },
    );

    expect(composition.getElementTimings()[otherBefore!.id]).toEqual(timingBefore);
    expect(composition.getElements().find((e) => e.attributes["id"] === "c15-ask")?.text).toBe(
      "ASK",
    );
  });

  it("refuses when the target is not inside a clip", async () => {
    const composition = await ingested((html) =>
      html.replace('<div id="c14-every">every</div>', ""),
    );
    // The stage itself is not a clip.
    const plan = planRevision(composition, {
      instruction: "x",
      intents: [{ kind: "holdLonger", target: "stage", bySeconds: 0.4 }],
    });
    expect(plan.problems[0]?.code).toBe("E_NO_CLIP_FOR_TARGET");
  });
});

describe("dispatch discipline", () => {
  it("emits one patch event for a multi-op revision", async () => {
    const composition = await ingested();
    let events = 0;
    composition.on("patch", () => {
      events += 1;
    });

    applyRevision(
      composition,
      {
        instruction: "hold it",
        intents: [{ kind: "holdLonger", target: "c14-editable", bySeconds: 0.4 }],
      },
      { origin: ORIGIN },
    );
    expect(events).toBe(1);
  });

  it("tags the revision with the origin it was given", async () => {
    const composition = await ingested();
    const origins: unknown[] = [];
    composition.on("patch", (e) => origins.push(e.origin));

    applyRevision(
      composition,
      { instruction: "x", intents: [{ kind: "setText", target: "c15-ask", value: "ASK." }] },
      { origin: ORIGIN },
    );
    expect(origins).toEqual([ORIGIN]);
  });
});
