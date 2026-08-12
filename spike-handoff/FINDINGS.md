# CloudClips Stage 0 — Spike Findings

**Question:** Can an AI agent + HyperFrames produce motion-graphics editing good enough to ship?
**Setup:** 57s talking-head clip (your CloudClips pitch), word-level Parakeet transcript, 20 independent agent-authored compositions via the `/talking-head-recut` contract, all rendered locally to 1080×1920@30 MP4. Benchmarks: the three @theeditrooms-style reference edits you provided (kinetic word-synced typography, full-bleed color scenes cut against graded footage, metaphoric inserts).

**Answer up front: 4 of 20 clear the "I would post this" bar (exit bar was 3). The gap to benchmark quality is mostly a direction/prompting problem, partly a HyperFrames capability gap, and not meaningfully a model problem.** Details below.

---

## Scored table

Scores are against the benchmark bar, judged from dense frame sheets (1.5fps full-run) + 8fps motion bursts at five windows per run. POST = I would publish it as-is or with <15 min of polish.

| #   | Direction                                           | Score          | Verdict                                                                                                                                                                                   |
| --- | --------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | Warm editorial info-cards, medium, literal          | 3              | Clean and word-synced, but "friendly SaaS webinar" energy — competent, not covetable                                                                                                      |
| 02  | **Forest-green kinetic typography, rapid, literal** | **4 · POST**   | Benchmark-adjacent: inverting green/white takeovers, word-scale contrast, clean smash cut at 52.24                                                                                        |
| 03  | Swiss diagrammatic, stack layout                    | 2.5            | Portrait source docks as a small floating column in dead white space; diagrams too faint/small                                                                                            |
| 04  | Terminal editing-as-code, pip                       | 3              | Coherent conceit, good close; mono text too small for phone, speaker vanishes too long                                                                                                    |
| 05  | Whiteboard hand-drawn, sparse, metaphorical         | 3              | Charming clock/polaroid moments; handwriting under-sized; breathing rhythm works                                                                                                          |
| 06  | Editorial serif luxury, sparse                      | 3.5            | Elegant scrim + pipeline poem + coral takeover; a touch static; near-post                                                                                                                 |
| 07  | Spotlight dark glass, metaphorical                  | 2.5            | Glass panels sink into the black t-shirt — legibility fail; bloom takeover and glow close are lovely                                                                                      |
| 08  | XHS social pop, rapid                               | 3              | Real sticker energy ("6 HRS?!" burst, PRAY slap); chips too small and low-contrast over the shirt                                                                                         |
| 09  | **Navy word-scale typography, rapid**               | **4.5 · POST** | Best of set. Percussive small-word/huge-word system, TIMELINE slip-apart, LAYER depth echo; the "6" hop across the money cut is the one flaw                                              |
| 10  | Minimal B/W huge type, sparse                       | 3              | Right concept, timid execution — heroes render ~half the directed size; the tiny-text-in-white-ocean card reads as dead air                                                               |
| 11  | Three-act style arc (editorial→audit→whiteboard)    | 3              | Acts land and transitions are felt, but every act is quieter than its single-style sibling                                                                                                |
| 12  | Audit dossier, deadpan                              | 3              | Coherent and funny in intent (DEFICIENT / CASE CLOSED stamps); cream-on-cream contrast and small type mute it                                                                             |
| 13  | Geom color-clash                                    | 3.5            | Energetic; equalizer + quadrant grid + strong black close; micro-labels in the bands too small                                                                                            |
| 14  | Blueprint diagram-first                             | 2.5            | Same stack-layout failure as 03 — small floating video in vast navy; intricate linework nobody can read at phone size                                                                     |
| 15  | **Product-UI mockup (the app demos itself)**        | **4 · POST**   | Believable fake-app demo: ticking 6:00:00 counter, dropzone, waveform analysis, render queue, chat "just ask", timer rolling to 0:06:00. Best conceptual fit for a CloudClips launch post |
| 16  | Caption-hybrid (continuous captions + cards)        | 3.5            | The hybrid rhythm works and sync is tight; captions ~⅔ the size they should be; invented "72%" stat on the mockup card                                                                    |
| 17  | Sparse luxury glass                                 | 2              | Panels nearly invisible over dark clothing — the restraint direction collapsed into "barely there"                                                                                        |
| 18  | Rapid staccato mono micro-tags                      | 2.5            | The ping-pong rhythm exists but every tag is a whisper; needed 2× the size to register                                                                                                    |
| 19  | Time-motif (clock carried through)                  | 3.5            | The recurring dial genuinely binds the piece; concentric editable rings + reverse sweep finale are the standout diagram idea of the set                                                   |
| 20  | **Director's-cut synthesis**                        | **4 · POST**   | Disciplined 3-color system, hard-cut takeovers, aligned "6" money cut, thesis silence at 31.8–36.6; heroes slightly under-scaled vs direction                                             |

**Distribution:** 2.0×1 · 2.5×4 · 3×7 · 3.5×5 · 4×2 · 4.5×1 → median 3, mean 3.15.

## How many I would actually post: **4 of 20** (02, 09, 15, 20)

Harsh reading: 09 is the only one I'd post without touching. 02, 15, 20 each need one small human pass (a size bump here, a cut tightened there). 06, 13, 16, 19 are a single revision cycle away — with an iterate-after-watching loop (which this spike deliberately banned), I'd expect 7–8/20. None of the 20 is embarrassing; the floor is "competent but forgettable," not "broken." **Exit bar (≥3 postable) met.**

## What consistently WORKED

- **Word-level sync is a solved problem and it's the single biggest quality lever.** Every run that quantized entrances to exact word starts (±0.05s) reads professional in motion. Parakeet timestamps were accurate enough that nothing landed visibly off-beat in 20 runs.
- **Full-bleed typographic takeovers with background inversion** (02, 09, 20) is the pattern that closes most of the benchmark gap. Alternating bg/fg each scene creates rhythm for free; hard cuts (≤0.12s) beat fades every time.
- **Word-scale contrast** — 36px lead-in + 160-230px hero word — instantly reads as "designed" rather than "captioned."
- **The planned breathing beat.** Every run kept 31.8–36.5 ("it gets out of the way… lets you talk") graphic-free, and several exit their card ON that line. It lands as wit in all of them. Timing rule: silence must start within ~0.5s of the setup word.
- **The money cut** (6 HOURS → 6 MINUTES at 52.24 with the digit anchored across an inversion) worked in 3 of 4 attempts and is a reusable closing signature.
- **Deterministic counters/timers** (count-up, 6:00:00→0:06:00 rolls) rendered flawlessly via onUpdate objects — seek-safe, no jitter in any run.
- **One palette + two fonts + 2-3 repeated motion patterns.** Single-system runs (02, 09, 13, 15, 19) beat the style-switching run (11) — coherence outscored variety every time.
- **Conceit-driven systems** (15's fake app UI, 19's clock motif, 12's audit deadpan) give the agent a generator for every beat instead of 10 one-off decisions; 15 and 19 are the proof.
- **The toolchain is stable.** 20/20 compositions lint-cleaned by their authoring agent rendered on the first attempt, rc=0, correct duration, audio intact. Zero render failures across the whole spike.

## What consistently BROKE

- **Stack layout + portrait source = dead space.** The skill's stack recipe (video to "top 44%") assumes a landscape-ish source; a 9:16 source shrinks to a small floating column surrounded by emptiness (03, 14 — both sub-3 for exactly this). The recut skill never warns about this.
- **Contrast against the actual footage.** Dark glass panels over a black t-shirt (07, 17) are illegible; lint's WCAG check runs against declared colors, not sampled video luminance, so it can't catch it. Any overlay idiom needs a fill/scrim floor derived from the footage.
- **Type timidity.** Agents systematically render type at ~50-70% of directed sizes when a panel feels crowded (10, 16, 18). Direction-level px numbers aren't enough; hard minimums ("hero ≥180px, caption ≥56px, else redesign the panel") need to be validated, not requested.
- **Invented placeholder stats.** Asked to mock "a stat becomes a card," three runs fabricated numbers (37%, 48%, 72%) that don't exist in the video. Harmless here, deadly in a product. Grounding rule required: mockup content must come from the transcript.
- **Environment/contract errors that lint caught** (all fixed pre-render, but every one cost an agent iteration): same-track clip overlaps (4 runs), `gsap_css_transform_conflict` (CSS transform + tween on the same element, run 08), `letter-spacing` tween rejected as a layout-property animation (run 09 — worked around with per-glyph x), visible `/*` in card copy tripping a comment check (run 04).
- **Environment quirks (this sandbox, not HyperFrames):** HuggingFace blocked → `hyperframes transcribe` (whisper-cpp) unusable; substituted sherpa-onnx Parakeet producing the same flat word JSON. Chrome-for-testing download timed out; solved via `HYPERFRAMES_BROWSER_PATH` pointing at a preinstalled headless shell.
- **ASR nits:** "cloud clips" lowercase and the speaker's own "here's the parts that matters" came through verbatim — product-name normalization is a needed transcript pass (skill Step 5 covers this; agents mostly remembered).
- **Fades as default.** Without an explicit "cut in ≤0.12s" instruction, agents reach for 0.35-0.5s fades, which is exactly the difference between "template" and "edit."

## The reusable primitives I'd extract (productization set)

Timing/rhythm: **1)** word-pop caption (phrase chunk + accent word + scrim pill) · **2)** full-bleed type takeover w/ inversion pairing + hard cut · **3)** word-scale contrast lockup · **4)** breathing-beat (planned zero-graphics window w/ exit-on-word) · **5)** money-cut (anchored element across a bg inversion).
Data/diagram: **6)** count-up / timer roll · **7)** bar-pair comparison draw-in · **8)** waveform strip with word ticks · **9)** layer-stack exploded view · **10)** checklist ticks on word times · **11)** equalizer bars (finite) · **12)** orbit chips around a motif anchor.
Card furniture: **13)** chip/tag stack (sequential list on words) · **14)** stamp slam · **15)** wordmark sting (letter-spaced logo + rule draw) · **16)** SVG draw-path annotate (underline/circle/arrow) · **17)** grounded mockup mini-card (content from transcript only).
Video treatment: **18)** video reframe tween (full-bleed ↔ inset/pip w/ frame chrome, portrait-aware bounds) · **19)** dim-scrim under overlay text · **20)** UI conceit kit (cursor nudge + chat pill typing for "just ask" moments).

Each of these appeared in ≥2 runs and survived rendering; together they cover ~90% of everything the 20 runs did.

## Cost & wall-clock

- **Render:** 266–576s per run on this 2-core sandbox (median 287s ≈ 4.8 min for 57s@30fps 1080×1920; first render pays ~2 extra min of frame-extraction that later runs reuse from cache). Total render time for 20 runs: **106.7 min.** Output 16–41MB each. Zero cloud cost — all local CPU.
- **Authoring:** one agent per composition, ~4–13 min and ~70k–145k tokens each (~2.1M tokens for the 19 delegated runs). Each agent ran its own lint + snapshot self-review loop (typically 1–4 visual fixes caught before render).
- **End-to-end:** transcription ~1 min; a full 20-run sweep fits in ~3 hours wall-clock with authoring pipelined against a single sequential renderer.

## Honest gap diagnosis: prompting, HyperFrames, or model?

**Mostly prompting/direction (say 60%).** The same model produced a 2 and a 4.5 in the same hour; the difference was entirely the brief. Runs directed with the benchmark's actual grammar (takeovers, inversion, word-scale, hard cuts) landed near the bar; runs directed with the skill's default "info card" grammar landed in webinar territory no matter how well executed. The craft rules that separate 4s from 3s (hard cuts, type floors, contrast-vs-footage, grounded content) are all encodable — this spike effectively discovered the Director prompt you'd productize.

**Partly HyperFrames capability (30%).** What the benchmarks do that no overlay-card composition can: speaker cutout composited onto graphic backgrounds, footage grading/B&W with color-accent words, textured b-roll inserts (brick wall, chess piece), real motion blur, and sound design on the cuts. HyperFrames can dim/scrim/reframe the clip but the recut idiom keeps the footage rectangle sacred — that's a real ceiling at the very top of the benchmark bar. (The `media-use` treatments and background-removal path exist and were out of scope here; they're the obvious Stage 1 experiment.) Also concrete: stack-layout bounds are landscape-biased, and contrast linting ignores actual footage luminance.

**Barely model (10%).** Zero hallucinated API usage, 20/20 first-render successes, accurate word-sync, and self-caught visual defects via snapshots. Model failures were taste-level (timid type, fade defaults) and consistently fixable by direction. One real content risk surfaced: fabricated placeholder stats.

**Bottom line:** the loop you want to productize — read footage → design beats → write composition → render — held up across 20 unattended runs with a 20% direct hit rate and a clear, mechanical path to raising it. The week didn't kill the three-month plan; it wrote the Director's style guide for it.

---

_Artifacts: `spike/runs/NN/{prompt.md, public/index.html, output.mp4, render.log}` for all 20 runs; shared transcript at `shared/transcript.json`; authoring contract at `spike/AGENT_BRIEF.md`. The forked repo was not touched._
