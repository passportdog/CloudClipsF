# Run 03 — Swiss diagrammatic, medium density

## Direction (restated)

Diagrammatic Swiss system on white. Every substantive card carries a real diagram built from divs/SVG,
literal to the sentence being spoken. Medium editorial density: 10 cards. Stack recipe dominates —
video tweens to a framed inset in the top ~44% of the canvas (2px black hairline frame), the card
lives in the bottom 56% on pure white. Two fullscreen takeovers (CloudClips intro, close).
Clean full-bleed video breathing 33.5–36.8 while he says "lets you talk".

## Palette

- Background: `#ffffff` (stage itself is white so the shrunken video floats on white)
- Ink: `#111111`
- Muted: `#555555`
- Accent: `#e8190f` — signal red, exactly one key element per card
- Rules: 2px solid `#111` hairlines; strict grid, generous whitespace

## Fonts

Inter only (400 / 700, local woff2). Caps kickers letterspaced 0.24em; hero type 84–200px tight-tracked.

## Motion system (3 repeated patterns)

1. **grow-x / grow-y draw-ins** — rules, bars, waveform, timeline fills (scaleX/scaleY from 0, power2.out)
2. **node pops** — scale 0.6→1 back.out(1.6) for diagram nodes/slabs
3. **y-slide fades** — text lines (y 24→0 + opacity, power2/power3.out)

Video choreography: full-bleed 0–0.7 → inset (scale .44, top-center, hairline-framed) 0.7–33.0 →
full-bleed breathing 33.0–36.6 → inset again 36.6–end (close card covers it from 50.8).

## Card plan

| id      | window      | what appears                                                                                     | diagram                                                                                              | synced word (time)                                                                                                   |
| ------- | ----------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| card-01 | 0.90–6.70   | hook: kicker + "6H × 5 TOOLS" stat + 5-node toolchain map w/ arrows                              | 5 outlined nodes 01–05 chained by arrows, popping in sequence                                        | "six hours" 3.84 (6H), "five" 4.96 (×5 TOOLS red + node pops)                                                        |
| card-02 | 6.70–15.00  | pipeline pain: same map, now labeled, fragments/jitters apart                                    | TRANSCRIBE→CUT→DESIGN→TIMELINE nodes + red PRAY stamp; nodes jitter, arrows decay                    | "Transcribe" 6.88, "cut" 8.48, "design" 9.92, "timeline" 13.68, "pray" 14.40 (red stamp + jitter)                    |
| card-03 | 15.16–17.33 | FULLSCREEN takeover: 5 mini nodes absorbed into one red CloudClips slab                          | converge tween of 5 outlined squares into red slab                                                   | "cloud" 15.76 (slab pop), "stop that" 16.72 (tagline)                                                                |
| card-04 | 17.53–20.00 | upload: arrow-into-tray glyph + "UPLOAD RAW FOOTAGE" / "THAT'S IT."                              | div arrow dropping into outlined tray                                                                | "upload" 17.68, "that's it" 19.28 (red rule grow-x)                                                                  |
| card-05 | 20.24–27.24 | waveform strip (40 div bars) + word ticks + red pause brackets                                   | waveform draws in scaleY stagger; ticks pop; pause gaps bracketed red                                | "reads" 21.12 (title), "every word" 22.88 (ticks), "every pause" 23.92 (red brackets), "decides" 25.28 (sub)         |
| card-06 | 27.40–30.90 | split: A STAT → mini stat card ; A COMPARISON → mini bar chart drawing itself                    | stat card pops; 3 bars grow-y over hairline baseline (middle bar red)                                | "stat" 27.60, "card" 28.40 (pop), "comparison" 29.20, "diagram" 30.24 (bars draw)                                    |
| card-07 | 31.15–33.40 | minimal caption "WHEN YOU'RE JUST BEING HUMAN" that literally gets out of the way                | typographic only (rule + caps); card slides off on "out of the way", video tweens back to full-bleed | "human" 32.08 in, "gets out" 32.80 exit; breathing 33.5–36.8 clean                                                   |
| card-08 | 37.00–44.85 | 4-track timeline mock: CAPTIONS/GRAPHICS/TIMING/SOUND lanes filling left-to-right + red playhead | lane fills scaleX on each spoken word; playhead sweeps                                               | "builds" 37.52 (title), "Captions" 38.64, "graphics" 39.36, "timing" 40.00, "sound" 40.56, "baked video" 43.12 (sub) |
| card-09 | 45.05–50.60 | exploded layer stack, cursor arrow nudges the red GRAPHICS layer                                 | 4 offset slabs; SVG cursor slides in and shoves one layer                                            | "layer" 45.44 (stack in), "editable" 46.40, "change" 48.56 (nudge), "ask" 50.16 (sub)                                |
| card-10 | 50.80–57.10 | FULLSCREEN close: two proportional bars (6h vs 6min, 60× shorter, red) + CTA + wordmark          | 880px black bar vs 15px red bar, grow-x                                                              | "six hours" 50.88, "six minutes" 52.24 (red bar + hero), "upload" 53.44 (CTA), wordmark 55.50                        |

Speaker fully clean ≥3s: 33.5–36.8 (full-bleed, no cards). Deliberate closing beat: card-10 holds to 57.1.
