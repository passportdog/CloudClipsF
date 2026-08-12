# CloudClips Stage 1 — working notes

Running log of architectural decisions and blockers. Written as the sprint proceeds;
the final verdict lives in `STAGE_1_FINDINGS.md`.

---

## 0. Environment reconstruction (not a decision, a fact to record)

`spike-handoff.zip` ships composition HTML + prompts + transcript only. It does **not**
contain `source.mp4` or the reference MP4s named in the sprint brief. The compositions
reference three runtime assets that had to be recovered:

| Asset                               | Recovered from                                        | Verified                                                                                                                        |
| ----------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `input-video.mp4`                   | `Cloud_Clips_Ex.mp4` at repo root                     | 1280×2276, 30 fps, 57.173 s — matches the compositions' `data-duration="57.1"` and the transcript's last word ending at 56.29 s |
| `vendor/gsap.min.js`                | `skills/talking-head-recut/assets/vendor/gsap.min.js` | same path the authoring skill stages                                                                                            |
| `fonts/Inter-{400,700}-latin.woff2` | `skills/talking-head-recut/assets/fonts/`             | same                                                                                                                            |

Renders in this sprint are therefore **reconstructions**, not the spike's original MP4s.
No original MP4 exists to compare against, so "render matches the spike" is not claimable
and is not claimed anywhere in this sprint.

Sandbox quirks, same class as the spike's: no system `ffmpeg` (installed from apt) and no
Chrome (used the preinstalled `/opt/pw-browsers/chromium-1194/chrome-linux/chrome` via
`HYPERFRAMES_BROWSER_PATH`).

---

## 1. Gate 0 — the load-bearing assumption

### 1.1 Round-trip: PASS (both runs)

`openComposition()` parses both spike compositions and `serialize()` returns them intact.
Not byte-identical, and every difference is accounted for:

| Difference                                                | Cause                            | Semantic effect                    |
| --------------------------------------------------------- | -------------------------------- | ---------------------------------- |
| `<!doctype html>` → `<!DOCTYPE html>`                     | serializer casing                | none                               |
| `<meta charset="utf-8" />` → `<meta charset="utf-8">`     | void-element normalization       | none                               |
| `&rsquo;` `&hellip;` `&trade;` `&middot;` → literal UTF-8 | entity decoding                  | none (document is `charset=utf-8`) |
| `data-hf-id="hf-xxxx"` stamped on every element           | SDK identity stamping, by design | none                               |
| trailing newline dropped                                  | serializer                       | none                               |

**The GSAP timeline script is byte-identical after round-trip** for both runs
(Run 09: 7 680 chars in, 7 680 out; Run 15: 9 993 → 9 993). No timeline mangling.

Model sizes: Run 09 → 178 elements, 20 timed clips, 1 root; Run 15 → 217 elements.

### 1.2 BLOCKER FOUND — GSAP tween addressability

This is the one thing Gate 0 was there to catch, and it fired.

`comp.getAllAnimationIds()` on Run 09 returns **25 ids, 6 of which are `__unresolved__`**.
The composition actually creates **108 tweens**. The gap is structural, not a bug:

```js
function pop(sel, t, d) {                       // ← target is a parameter
  tl.fromTo(sel, { opacity: 0, scale: 0.86 },
    { opacity: 1, scale: 1, duration: d || 0.3, ease: "back.out(1.6)" }, Q(t));
}
…
pop("#c14-editable", 46.44, 0.3);               // ← one of ~90 call sites
```

The parser resolves tween identity statically. A parameterised target cannot be resolved,
so all ~90 helper-authored tweens collapse into 6 ids named `__unresolved__-fromTo-__raw:Q(t)`
and friends. Consequences:

- **19 of 108 tweens are individually addressable** via `setGsapTween` — only the ones
  written as literal `tl.fromTo("#c14-g1", …)` calls.
- The sprint's own example agent revision — _"make the EDITABLE slam hold 0.4s longer"_ —
  targets `pop("#c14-editable", 46.44, 0.3)`, which is **not addressable**. Dispatching
  `setGsapTween` against the enclosing `__unresolved__` id would rewrite the shared helper
  body and silently change every one of its ~30 call sites.

Verified working on the addressable subset (`#c14-g1-fromTo-__raw:Q(45.6)`): `can()` returns
`{ok:true}` and `dispatch` performs a single-token edit (`duration: 0.3` → `0.9`) leaving the
raw `Q(45.6)` position expression untouched. So the SDK's write path is sound; the _read_
path cannot name most of the work.

### 1.3 Resolution: (b) authoring convention + a deterministic flattener

Gate 0 offers three exits: (a) SDK fix, (b) authoring-convention change, (c) re-author.
Taking **(b) as the forward rule and a mechanical (c) for the existing spike compositions**.
Explicitly _not_ (a): teaching the static parser to inline helper calls means changing a
parser shared by lint, Studio, and the renderer — out of proportion to this sprint, and the
scope firewall.

Two pieces, both new and both inside `packages/cloudclips`:

**1. Timeline trace (`src/timeline/trace.ts`) — a motion read-model.**
Executes the composition's own timeline script against a recording `gsap` stub, on the
composition's own parsed DOM, with `Math.random`/`Date` denied. Every tween is observed with
its _resolved_ selector, vars and position — regardless of how it was authored.

Measured across all five handed-off runs:

| Run | traced calls | tweens with a resolved selector               | with a resolved position |
| --- | ------------ | --------------------------------------------- | ------------------------ |
| 09  | 108          | 108                                           | 108                      |
| 15  | 66           | 64 (2 object targets — the count-up counters) | 66                       |
| 03  | 133          | 133                                           | 133                      |
| 17  | 18           | 18                                            | 18                       |
| 18  | 39           | 39                                            | 39                       |

The static parser sees 19 addressable tweens in Run 09; the trace sees 108. This read-model
is what the validators and the critic run against — it is the only way the "cut > 0.12 s",
"fade > 0.5 s" and "speaker hidden" rules can see helper-authored motion at all.

**2. Timeline flattener (`src/timeline/flatten.ts`) — ingest normalisation.**
Re-emits the timeline script as a flat sequence of literal `tl.<method>(selector, …, position)`
calls replayed from the trace, making every tween individually addressable by the existing
SDK ops. Equivalence is _proved_, not assumed: the flattened script is re-traced and must
produce a byte-identical call trace. Refuses (and says why) when a composition does
build-time DOM work or animates object targets — Run 15 is refused on both counts, and keeps
its 40 statically-addressable ids.

**Forward rule for the Director contract:** emit literal `tl.fromTo("#id", …, 12.34)` calls.
No helper wrappers around tween calls, no computed positions. This costs the authoring agent
a few hundred output tokens and buys targeted revision.

### 1.4 SDK read-model inconsistency (minor, reported not fixed)

`HyperFramesElement.duration` is derived from `data-end` only
(`packages/sdk/src/document.ts:188`), so it reads `null` for every clip in the spike
compositions, which use `data-duration`. Both `getElementTimings()` and the `setTiming`
write path (`engine/mutate.ts:468`) handle `data-duration` correctly, so nothing is broken —
but a consumer trusting `element.duration` gets `null` where a duration exists. CloudClips
reads timing through `getElementTimings()` for this reason. Not fixed here: it is upstream
surface, unrelated to an exit criterion.

---

## 2. Integration boundary

Everything CloudClips adds lives in `packages/cloudclips`. No existing package's
source was modified.

### Who owns what

| CloudClips owns                                      | HyperFrames owns                              |
| ---------------------------------------------------- | --------------------------------------------- |
| Project identity (`cloudclips.json`)                 | Composition source (`index.html`)             |
| Source-video reference                               | Canvas, preview, rendering                    |
| Transcript + word timestamps                         | Layers, timing, keyframes, element properties |
| Composition **placement** (which file, where)        | Composition **contents**                      |
| Origin-tagged edit log (`.cloudclips/history.jsonl`) | Patches / inverse-patches (their content)     |
| Save/reopen lifecycle                                | In-session autosave + undo stack              |
| Guardrails, critic findings, exceptions              | Lint, `check`, runtime validation             |
| Export orchestration + export records                | The renderer                                  |

### No duplicated state, and one deliberate exception

The project record holds **references only** — paths, ids, counts, an outcome
code. Nothing inside the composition is mirrored. Every read of composition
content goes through the SDK session; every write goes through `dispatch()`.

The one place CloudClips writes composition HTML is **ingest normalisation**
(`createProject` → `flattenTimeline`), which runs once, before the file becomes
project state. After that the file belongs to HyperFrames.

Two derived things CloudClips computes but does not store:

- **The timeline trace** (`session.trace()`) is recomputed from the composition
  on every call. It is a projection, never a cache — a cached motion model would
  be a second source of truth for what the timeline does.
- **The structural digest** (`session.digest()`) is likewise computed on demand.
  It hashes element identity, text, styles, timing and the call trace — not the
  HTML bytes, because serializer formatting is not content and a save/reopen
  check that trips on entity encoding proves nothing.

### The sync rule, where one is needed

The SDK's undo stack is in-memory and does not survive a reopen. CloudClips
therefore persists every patch event to `.cloudclips/history.jsonl`, tagged with
its origin. The **SDK is the authority** — CloudClips stores the SDK's own
`patches`/`inversePatches` verbatim and adds only `seq`, `at`, `origin` and an
optional human note. The log is append-only and is never read back into the
session, so it cannot drift from the composition; it is a record, not a state.

Origins: `ORIGIN_USER` is the SDK's own `ORIGIN_LOCAL` (so Studio edits land in
the same bucket without translation); `ORIGIN_AGENT` is `"cloudclips:agent"`.
Both are passed to `openComposition`'s `trackedOrigins`, so both enter undo.

### What the Director is not

It defines no op types, no command objects, and no second write path. A revision
is `RevisionIntent[]` → resolve against the live document → existing `EditOp[]` →
`composition.batch(() => dispatch(op, {origin}))`. The before/after record is the
SDK's patch pair. See `src/director/index.ts`.

---

## 3. Preview measurement and the codec problem

`measureGeometry` / `capturePreviewFrames` serve the project over a local HTTP
server with HyperFrames' own runtime injected (`getHyperframeRuntimeScript()` —
the same artifact `bundleToSingleHtml` inlines) and seek via
`window.__player.renderSeek`, the same entry point the CLI's capture path uses.
This is glue, not a second renderer: no clip-visibility logic, no timeline
implementation, no compositing.

**Codec caveat, environment-specific.** Playwright's Chromium is built without
proprietary codecs and cannot decode H.264, so `<video src="input-video.mp4">`
paints black in this sandbox. Left uncorrected, a preview-vs-export comparison
measures the browser's codec support rather than the composition: the first
measured pass returned 9.15 dB PSNR on footage-visible frames and 47–59 dB on
frames where a full-bleed graphic covered the footage — an unmistakable
signature. `measureGeometry` therefore accepts `mediaProxies`, which serves a
VP9 stand-in under the original URL. This is the same problem HyperFrames' own
CLI solves with `hyperframes snapshot --proxy`. **Rendering is unaffected** —
the producer decodes with ffmpeg, never the browser.

---

## 4. Sandbox notes

- `ffmpeg`/`ffprobe` installed from apt (7.1). The Playwright-bundled ffmpeg is a
  minimal build that cannot demux MP4.
- Chrome via `HYPERFRAMES_BROWSER_PATH=/opt/pw-browsers/chromium-1194/chrome-linux/chrome`.
- Render cost here: ~5 min per 57 s 1080×1920 composition on 4 cores, consistent
  with the spike's 266–576 s range.
