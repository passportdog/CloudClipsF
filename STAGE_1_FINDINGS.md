# CloudClips Stage 1 — Findings

**Sprint:** prove one complete, persistent human-and-agent editing loop inside the forked
HyperFrames stack.
**Date:** 2026-08-12 · **Branch:** `claude/cloudclips-stage1-editing-loop-3d29nh`

---

## Executive decision: **INCOMPLETE**

Not a FAIL. Everything that could be evidenced was evidenced, and the load-bearing
question — _does the SDK's edit-and-persist machinery actually hold a real
agent-authored composition?_ — is answered yes, with a caveat that had to be fixed
before it was.

Two exit criteria could not be met, and neither is a technical result:

1. **The five clips were never provided.** They are not in the repository, not in
   `spike-handoff.zip`, and were not supplied when asked. The brief says to pause
   this section until they arrive; the verdict is INCOMPLETE by the brief's own rule.
2. **The manual edit (step 7) is simulated.** This sprint runs in a remote container
   with no inbound routing, so a Studio URL is not reachable by a human. The
   documented fallback was used: one user-origin `EditOp` dispatched
   programmatically, marked **simulated, pending human confirmation**. kenny was
   asked which of three routes to take and did not answer; the brief's own default
   was taken rather than stalling with nothing delivered.

Everything else passed, including the thing Gate 0 existed to catch — which fired.

---

## 1. Gate 0 — the load-bearing assumption

### Result: **PASS, after one blocker was found and resolved**

| Step                                   | Run 09                                        | Run 15                                                      |
| -------------------------------------- | --------------------------------------------- | ----------------------------------------------------------- |
| 1. `openComposition()` with fs persist | ✅ 178 elements, 20 clips                     | ✅ 217 elements                                             |
| 2. Serialize with zero edits           | ✅                                            | ✅                                                          |
| 3. Render both, compare                | ✅ **bit-identical MP4** (md5 `0b87beeb…`)    | ✅ visually identical (worst PSNR 91.6 dB, 0 pixels differ) |
| 4. One `setText`, verify isolation     | ✅ exactly 1 element changed, trace unchanged | ✅ exactly 1 element changed, trace unchanged               |

The round-trip is textually clean. Every difference between input and output is
accounted for: `<!doctype>` casing, void-element normalisation, HTML entities
decoded to UTF-8, `data-hf-id` stamping, trailing newline. **The GSAP timeline
script is byte-identical after round-trip** in both runs (7 680 → 7 680 chars;
9 993 → 9 993). No timeline mangling.

### The blocker Gate 0 caught

`getAllAnimationIds()` on Run 09 returns **25 ids, 6 of them `__unresolved__`** —
against **108 tweens the composition actually creates**. The spike's compositions
author most motion through single-call helper wrappers:

```js
function pop(sel, t, d) { tl.fromTo(sel, …, Q(t)); }   // target is a parameter
pop("#c14-editable", 46.44, 0.3);                      // one of ~90 call sites
```

The parser resolves tween identity statically, so a parameterised target cannot be
named. **19 of 108 tweens were individually addressable.** The sprint's own example
revision — _"make the EDITABLE slam hold 0.4s longer"_ — targets one of the 89 that
were not. Dispatching `setGsapTween` at the enclosing `__unresolved__` id would have
rewritten the shared helper body and silently changed every call site.

The SDK's _write_ path is sound (verified: a `setGsapTween` on an addressable tween
performs a single-token edit and leaves the raw `Q(45.6)` position expression
untouched). The _read_ path could not name most of the work.

### Resolution: Gate 0 option (b) + a mechanical (c)

Not an SDK fix — teaching the static parser to inline helper calls means changing a
parser shared by lint, Studio and the renderer, out of proportion to this sprint.
Instead, two new pieces, both inside `packages/cloudclips`:

**Timeline trace** (`src/timeline/trace.ts`) — executes the composition's own
timeline script against a recording `gsap` stub, on its own parsed DOM, with
`Math.random`/`Date` denied. Every tween is observed with its resolved selector,
vars and position regardless of how it was authored:

| Run | traced tweens | with a resolved selector | with a resolved position |
| --- | ------------- | ------------------------ | ------------------------ |
| 09  | 108           | 108                      | 108                      |
| 15  | 66            | 64 (2 object targets)    | 66                       |
| 03  | 133           | 133                      | 133                      |
| 17  | 18            | 18                       | 18                       |
| 18  | 39            | 39                       | 39                       |

**Timeline flattener** (`src/timeline/flatten.ts`) — re-emits the timeline as literal
`tl.<method>(selector, …, position)` calls replayed from the trace. Equivalence is
proved, not assumed: the output is re-traced and must produce an identical call
trace, and the flattener _refuses_ rather than approximating when a composition does
build-time DOM work, animates an object target, or uses a function value carrying a
closure.

| Run | addressable before | after         | outcome                          |
| --- | ------------------ | ------------- | -------------------------------- |
| 09  | 19 / 25            | **108 / 108** | flattened                        |
| 03  | 115 / 117          | 133 / 133     | flattened                        |
| 17  | 10 / 12            | 18 / 18       | flattened                        |
| 18  | 10 / 12            | 39 / 39       | flattened                        |
| 15  | 40 / 40            | —             | **refused** (`E_BUILD_TIME_DOM`) |

**The flattened Run 09 renders to a byte-identical MP4** (md5 `0b87beeb…`, same as
the original and the round-trip). That is a stronger equivalence proof than the
frame-diff the brief asked for.

**Forward rule for the Director contract:** emit literal `tl.fromTo("#id", …, 12.34)`
calls — no helper wrappers around tween calls, no computed positions. A few hundred
output tokens, and it buys targeted revision.

---

## 2. What was implemented

One new package, `packages/cloudclips`. **No existing package's source was modified.**

```
packages/cloudclips/src/
  project.ts              project record, open/save/close/reopen, origin-tagged history log
  transcript.ts           word timings + the grounding index
  timeline/trace.ts       motion read-model (execute-and-record)
  timeline/flatten.ts     ingest normalisation, with a proof and refusals
  timeline/fnSafety.ts    closure analysis for GSAP function-based values
  measure/geometry.ts     browser geometry + preview frames (runtime injected, media proxy)
  validate/               12 guardrail rules + context, sampling, report assembly
  director/               revision intents → existing EditOps, agent origin
  critic.ts               findings → deterministic corrections → verify → revert on regression
  compare/frameDiff.ts    raw-RGB frame comparison via ffmpeg
  tokens.ts               context-shape accounting
```

76 unit tests, all passing. `oxlint` clean, `oxfmt` clean, `tsc --noEmit` clean.

---

## 3. Verified boundary

| CloudClips owns                      | HyperFrames owns                              |
| ------------------------------------ | --------------------------------------------- |
| Project identity (`cloudclips.json`) | Composition source (`index.html`)             |
| Source-video reference               | Canvas, preview, rendering                    |
| Transcript + word timestamps         | Layers, timing, keyframes, element properties |
| Composition **placement**            | Composition **contents**                      |
| Origin-tagged edit log               | Patch/inverse-patch content                   |
| Save/reopen lifecycle                | In-session autosave + undo                    |
| Guardrails, critic, exceptions       | Lint, `check`, runtime validation             |
| Export orchestration + records       | The renderer                                  |

No duplicated state. The project record holds references only — paths, ids, counts,
an outcome code. The trace and the digest are recomputed on demand, never cached, so
neither can become a second source of truth.

**The one sync rule:** the SDK's undo stack is in-memory and does not survive a
reopen, so CloudClips persists every patch event to `.cloudclips/history.jsonl`.
**The SDK is the authority** — its own `patches`/`inversePatches` are stored verbatim
with only `seq`, `at`, `origin` and an optional note added. The log is append-only
and never read back into a session, so it cannot drift.

**The one write CloudClips makes to composition HTML** is ingest normalisation, once,
before the file becomes project state. Full reasoning in `STAGE_1_NOTES.md` §2.

---

## 4. The loop — all 12 steps, with Run 09

Evidence: `stage1/evidence/loop/loop-result.json`, `stage1/evidence/loop/history.jsonl`.

| #   | Step                         | Result                                                                         |
| --- | ---------------------------- | ------------------------------------------------------------------------------ |
| 1   | Open                         | 178 elements · timeline flattened on ingest · **108/108 tweens addressable**   |
| 2   | Preview against `source.mp4` | 8 preview frames + 48 measured frames, footage visible in all 48               |
| 3   | Save                         | 42 330 bytes, 0 history entries (no edits yet)                                 |
| 4   | Close                        | session disposed                                                               |
| 5   | Reopen                       | 178 elements                                                                   |
| 6   | **Verify unchanged**         | digest identical (`7404822ea98557ed`)                                          |
| 7   | Manual edit **[SIMULATED]**  | `#c17-l1` "upload your footage," → "drop your footage in," under `ORIGIN_USER` |
| 8   | Save + reopen                | ✅ persisted · 1 user-origin entry · 1 patch                                   |
| 9   | Agent revision               | "make the EDITABLE slam hold 0.4s longer" → 2 ops, agent origin                |
| 10  | Save + reopen                | ✅ card-14 now 45.00 → 47.75 s (was 47.35) · manual edit still present         |
| 11  | Export MP4                   | 24.7 MB · 57.1 s · 288 s render                                                |
| 12  | Preview/export parity        | worst 31.7 dB, best 59.3 dB — see §7                                           |

### Step 9 in detail — the targeted-revision proof

The Director resolved `holdLonger` into exactly two existing `EditOp`s:

```
setTiming     target hf-is0n (card-14)                    duration 2.35 → 2.75
setGsapTween  .card-host[data-card-id="card-14"]-to-47067-visual   position 47.067 → 47.467
```

Proving "unrelated content untouched" needed two different instruments, because
**patch inspection is not sufficient for timeline edits**: the SDK emits a GSAP
change as a single `replace` on `/script/gsap` carrying the whole script. Patch
paths show _that_ the timeline changed, not _what_ in it changed. So:

- **Element diff** — every element's text, inline styles and attributes compared
  before and after: **0 elements outside card-14 changed.**
- **Trace diff** — all 108 traced calls compared: **exactly 1 differed**, the
  card-14 exit tween moving 47.067 → 47.467 s. Every other tween byte-identical.

This is why the trace exists. Without it, "the agent only touched what it was asked
to touch" would be an assertion rather than a measurement.

---

## 5. Visual guardrails

12 rules. Errors block export (output would be broken, misleading or unreadable);
warnings are craft judgements a human can overrule with a recorded exception.

**Errors** — `fabricated_content` · `transform_conflict` · `track_overlap` ·
`text_outside_safe_area`
**Warnings** — `hero_type_too_small` · `caption_type_too_small` ·
`stack_layout_dead_space` · `footage_contrast_low` · `soft_cut` · `long_fade` ·
`speaker_hidden_too_long` · `dead_space`

### Against the known-weak spike runs

Evidence: `stage1/evidence/validator-results.json`.

| Run    | Known defect (FINDINGS.md)                                             | Errors | Warnings                                      | Caught?                                                                            |
| ------ | ---------------------------------------------------------------------- | ------ | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| **09** | _reference, best of set (4.5)_                                         | **0**  | 24 → 3 with the project's recorded exceptions | passes clean on errors; the 21 excused warnings are type-floor calls               |
| **03** | "portrait source docks as a small floating column in dead white space" | 2      | 24                                            | ✅ `stack_layout_dead_space`                                                       |
| **17** | "panels nearly invisible over dark clothing"                           | 0      | 6                                             | ✅ `footage_contrast_low` (panel at 1.28:1 against the footage) + 2 × `dead_space` |
| **18** | "every tag is a whisper; needed 2× the size"                           | 0      | 38                                            | ✅ `caption_type_too_small` ×20                                                    |
| **15** | product-demo reference                                                 | 2      | 30                                            | ✅ `fabricated_content` on "1.2 GB" and "14 pauses"                                |

All three required detections fire. Run 09 produces zero errors.

### Three calibration decisions worth recording

Each was made because the naive reading of the rule condemned the composition the
spike scored highest — which would have made the validator useless.

1. **`caption_type_too_small` applies only when the small type carries the beat
   alone.** A 36 px lead-in above a 200 px hero word is _word-scale contrast_, which
   FINDINGS names as the thing that "instantly reads as designed." The floor fires
   when nothing bigger accompanies it.
2. **`text_outside_safe_area` measures the delivery frame with a 1.5 % optical-bleed
   tolerance, and only for text at ≥ 0.9 opacity.** Full-bleed display type touching
   the edges is the highest-scoring idiom in the spike; and Run 09's LAYER metaphor
   slides three low-opacity depth echoes off frame _on purpose_.
3. **`soft_cut` and `speaker_hidden_too_long` require measured geometry.** In these
   compositions every card host is declared at full frame size, including translucent
   scrims over visible footage. Declared size cannot distinguish a scene change from
   an overlay, so without measurement these rules stand down rather than fire on
   every entrance. Rules that cannot run are reported as `skipped` — a clean report
   never quietly means "we did not look".

### Two bugs the calibration work surfaced

- **Paint order was being ignored.** `#stage` carries `background: #000` _behind_ the
  footage in every spike composition. Treating it as an overlay reported the speaker
  as hidden in all five runs. Fixed by recording each element's document-order index
  and compositing only what is painted after the video.
- **Scrims must be composited, not skipped.** Judging Run 09's overlay type against
  the raw footage frame condemned it; judging it against footage + its
  `rgba(10,16,31,.42)` scrim clears it, while Run 17's 10 %-white glass still fails.
  That distinction is the whole rule.

**Known limitation:** `text-shadow` and stroke are not modelled, so type legible
purely because of a heavy drop shadow can still be reported. That is one reason
`footage_contrast_low` is a warning.

---

## 6. Critic cycle

`runCriticCycle` produces structured findings (element ref + rule + severity +
suggested `EditOp` where deterministic), applies the mechanical ones as targeted
patches under the agent origin, and **verifies**: when a re-measure is available it
re-validates and reverts _every_ correction if any new error appeared. A correction
that changes layout (`hero_type_too_small`, `caption_type_too_small`) is not applied
at all without a re-measure — it is left for review rather than applied blind.

It never regenerates. Findings with no determinate fix — `fabricated_content` above
all — are reported and keep blocking export.

### One cycle against Run 18, the "every tag is a whisper" composition

Evidence: `stage1/evidence/critic-cycle-run18.json`.

```
critic: 0 error(s), 38 warning(s) → 0 error(s), 21 warning(s)
  fixed  caption_type_too_small on c01-tag via setStyle (1 patch)     ×16
  left   22 finding(s): no deterministic correction — needs a human decision
```

16 targeted corrections applied, verified by re-measurement, none reverted. Each is
one `setStyle` op producing one patch, with its inverse recorded:

```json
op:      { "type": "setStyle", "target": "hf-8nda", "styles": { "fontSize": "56px" } }
patch:   [{ "op": "add",    "path": "/elements/hf-8nda/inlineStyles/fontSize", "value": "56px" }]
inverse: [{ "op": "remove", "path": "/elements/hf-8nda/inlineStyles/fontSize" }]
```

That is the spike's own diagnosis of Run 18 — "needed 2× the size to register" —
fixed mechanically, one property at a time, fully reversible.

The remaining 22 findings are `footage_contrast_low`, which has no determinate
correction: choosing between a scrim, a colour change and a reposition is a design
decision, so the critic reports and stops. Note `hero_type_too_small` appears in the
_after_ report — enlarging the tags promoted two of them into hero territory, where a
stricter floor applies. The cycle is honest about that rather than hiding it.

Against Run 09 the same cycle reports **0 errors, 3 warnings, nothing to fix** — the
correct outcome for the reference composition, and a weaker demonstration, which is
why Run 18 is shown.

---

## 7. Preview / export parity

Frames are decoded to raw RGB through ffmpeg on both sides, so a browser PNG and an
MP4 frame are directly comparable.

Frames where a full-bleed graphic covers the footage — pure composition, no video —
compare at **47–59 dB PSNR with under 0.5 % of pixels differing**. The graphics layer
is essentially exact.

Frames showing footage sit at **31–40 dB**, mean absolute difference ≤ 2.2/255. That
residual is **codec, not composition**: see the caveat below.

### The codec caveat (environment, not product)

Playwright's Chromium is built without proprietary codecs and cannot decode H.264, so
`<video src="input-video.mp4">` paints black in this sandbox. The first measured pass
made this unmistakable — 9.15 dB on footage-visible frames, 47–59 dB where the
footage was covered. Serving a VP9 proxy under the same URL (the same fix
`hyperframes snapshot --proxy` applies) moved that frame from 9.15 dB to 40.05 dB.

So the parity number is preview-decoding-VP9 against export-decoding-H.264 of the
same source. **Rendering is unaffected** — the producer decodes with ffmpeg, never
the browser. On a machine with a full Chrome build this comparison would be tighter,
and re-running it there is a cheap way to close the gap.

---

## 8. Token baseline

Evidence: `stage1/evidence/token-baseline.json`. Deterministic character-based
estimate (4 chars/token) — this sprint makes no model calls, so these compare
_shapes of context_, not a provider's bill.

### Where a generation's context goes

| Part                                  | Tokens     | Share                |
| ------------------------------------- | ---------- | -------------------- |
| Authoring contract (`AGENT_BRIEF.md`) | 2 032      | 16 %                 |
| Transcript (as shipped, pretty JSON)  | 2 090      | 17 %                 |
| References (Run 09 direction)         | 1 339      | 11 %                 |
| **Output** (composition HTML)         | **7 023**  | **56 %**             |
| **Total, one pass**                   | **12 484** | cacheable share 44 % |

### The finding that matters

**One pass costs ~12.5k tokens. The spike reported 70k–145k per composition.** The
context is not the cost — **the iteration is**. That is 6–12 passes' worth, which
matches FINDINGS' own note that "each agent ran its own lint + snapshot self-review
loop (typically 1–4 visual fixes caught before render)": every fix re-emitted the
whole ~7k-token composition.

So the lever is not a smaller prompt. It is **not rewriting the file to fix it.**

### Reductions implemented

| Change                                                     | Effect                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| Compact transcript (`start end text` lines vs pretty JSON) | 2 090 → 640 tokens, **−1 450 per pass**                          |
| Stable contract + transcript + references first in context | 44 % of a generation is byte-identical across passes → cacheable |
| **Revision as intents against a clip fragment**            | **18 057 → 474 tokens, 38×**                                     |

One clip is **3.1 %** of the composition (217 vs 7 023 tokens). A revision reads that
fragment and emits a JSON intent; deterministic code turns it into ops. No
agent-architecture redesign — the Director's intent vocabulary is 224 tokens.

---

## 9. Five-clip repeatability — **NOT RUN**

**Blocked: the clips do not exist in this repository or the handoff.**

The brief says to request them and pause. Requested, and kenny did not respond, so
the section is paused as instructed. **This is why the verdict is INCOMPLETE.**

**The exact ask:** five talking-head clips, 15–60 s, MP4, plus a transcript each (or
say the word and CloudClips will run `hyperframes transcribe`). Given those, the
harness that produced §4 runs per clip unchanged and fills this table:

| clip | render | save/reopen | manual edit held | agent edit held | preview≈export | fabrications | postable after 1 revision | gen tokens | rev tokens | interventions |
| ---- | ------ | ----------- | ---------------- | --------------- | -------------- | ------------ | ------------------------- | ---------- | ---------- | ------------- |

Human-polish time and postability verdicts are kenny's to give.

---

## 10. Evidence per exit criterion

| Criterion                                                        | Verdict                           | Evidence                                                                                                               |
| ---------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Gate 0 round-trip passes for Run 09 and Run 15                   | ✅ **PASS**                       | bit-identical MP4 for 09; 91.6 dB worst-case for 15; GSAP script byte-identical for both; `setText` isolation verified |
| Full 12-step loop passes with Run 09                             | ⚠️ **PASS with step 7 simulated** | `stage1/evidence/loop/loop-result.json` — all 12 steps recorded; step 7 marked simulated                               |
| 5/5 clips render, survive save/reopen, hold manual + agent edits | ❌ **NOT RUN**                    | clips never provided                                                                                                   |
| Zero fabricated content                                          | ✅ **PASS**                       | Run 09 reports 0 `fabricated_content`; the rule catches the real cases in runs 03 and 15                               |
| Preview and export materially match                              | ✅ **PASS, with a codec caveat**  | graphics-only frames 47–59 dB; footage frames 31–40 dB, residual is VP9-vs-H.264 decode                                |
| ≥4/5 postable after one critic revision, <15 min polish          | ❌ **NOT ASSESSABLE**             | needs clips and kenny's judgement                                                                                      |
| No firewalled capability was added                               | ✅ **PASS**                       | see §11                                                                                                                |

---

## 11. Scope firewall

Nothing on the forbidden list was added. No generative-video provider, no image
generation, no background removal, no Brand Memory, no multiple visual styles, no
generated B-roll, no sound-design automation, no fine-tuning, no HTML/code editor, no
replacement renderer, no Agentic Edit Graph, no multi-agent director.

Two additions are worth naming explicitly so they can be challenged:

- **The timeline flattener** writes composition HTML. It is allowed under "HyperFrames
  integration glue" and is the direct, minimal answer to a Gate 0 blocker; it is a
  provably-equivalent replay, not authoring. It runs once at ingest and refuses
  rather than approximating.
- **`measureGeometry`** drives a headless browser. It is not a renderer: it injects
  HyperFrames' own runtime artifact and seeks through the runtime's own transport.
  It exists because four of the spike's discovered failures are only visible in a
  laid-out page.

---

## 12. Known defects and deviations

1. **Step 7 is simulated.** Marked in the loop record and everywhere it is reported.
   The moment kenny can reach a Studio instance, `bun scripts/loop.ts
--manual-edit=human` re-runs the loop with a real edit.
2. **Run 15 cannot be flattened** (`E_BUILD_TIME_DOM` — it builds waveform bars and
   splits chat text at script time). It keeps its 40 statically-addressable ids and
   its 66 traced tweens, so validators see all of it, but a Director revision aimed
   at a helper-authored tween in Run 15 fails with an explanatory error. This is
   correct behaviour, not a silent limitation, and the forward authoring rule
   prevents it recurring.
3. **SDK read-model inconsistency (upstream, reported not fixed).**
   `HyperFramesElement.duration` derives from `data-end` only
   (`packages/sdk/src/document.ts:188`), so it reads `null` for every clip in a
   composition using `data-duration`. `getElementTimings()` and the `setTiming` write
   path both handle `data-duration` correctly, so nothing is broken — but a consumer
   trusting `element.duration` gets `null` where a duration exists. CloudClips reads
   timing through `getElementTimings()` for this reason.
4. **Patch paths are coarse for GSAP edits.** The SDK emits a timeline change as one
   `replace` on `/script/gsap`. Fine for undo, insufficient for "prove only this
   tween changed" — hence the trace diff. Worth an upstream conversation.
5. **Spike artifacts were reconstructed.** `spike-handoff.zip` contains no
   `source.mp4` and no reference MP4s. `Cloud_Clips_Ex.mp4` (1280×2276, 30 fps,
   57.173 s) matches the compositions' `data-duration="57.1"` and the transcript, and
   gsap + Inter came from `skills/talking-head-recut/assets/`. Renders in this sprint
   are therefore reconstructions; no claim is made that they match the spike's
   original MP4s, because those do not exist here to compare against.
6. **`text-shadow` is not modelled** in the contrast rule (see §5).
7. **Run 09 needs 24 recorded exceptions to pass clean.** The brief's numeric floors
   (hero ≥ 180 px, caption ≥ 56 px) are stricter than the practice of the composition
   the spike scored 4.5/5. The floors were kept as specified and the exceptions
   recorded, rather than loosening the rule — but this is a real tension and someone
   should decide which number is right.

---

## 13. Recommendation for the next sprint

**Get the five clips.** Everything else in this sprint is machinery waiting for
input; §9 runs unchanged the day they arrive, and until then no claim about
repeatability or postability means anything.

Then, in order:

1. **Confirm step 7 with a human**, once, on a machine where Studio is reachable.
   It is a five-minute task that converts the loop's one asterisk into a plain pass.
2. **Wire `AskAgentModal.onSubmit` to the Director.** It is unwired today
   (`packages/studio/src/components/AskAgentModal.tsx:38`) and the Director's
   `applyRevision(composition, request, {origin})` is exactly the shape it needs.
   That closes the loop inside the UI rather than in a script.
3. **Adopt the flat-timeline authoring convention in the Director's generation
   contract** — literal `tl.fromTo("#id", …, 12.34)` calls, no helper wrappers. It is
   the difference between 19 and 108 addressable tweens on a typical composition.
4. **Attack iteration count, not prompt size.** The token finding is that one pass
   costs 12.5k and the spike spent 70k–145k; the cost is 6–12 whole-file rewrites.
   Route self-review fixes through the critic's targeted patches (38× cheaper per
   revision) and measure the pass count directly.
5. **Decide the type floors.** Either the 180/56 px numbers are the house rule and
   Run 09 is an exception, or Run 09's practice is the house rule and the numbers
   move. Right now both are asserted at once.

---

_Artifacts: `stage1/evidence/` (loop result, history log, validator results, critic
cycle, token baseline, preview frames) · `stage1/workspace/` (projects and renders) ·
`STAGE_1_NOTES.md` (decisions and blockers as they happened) ·
`packages/cloudclips/` (implementation, 76 tests)._
