# Run 09 — Benchmark imitation: navy word-scale typography, rapid, semi-metaphorical

## Direction (restated)

- Editorial density: RAPID — ~17 timed moments, word-by-word sync to transcript.json.
- Visual system: navy `#14213d` + white + black-video moments. ONE typographic idea:
  dramatic WORD-SCALE CONTRAST — support words small (34–44px, weight 400), the key
  word of each phrase enormous (160–230px, weight 700), sometimes overlapping the small
  text. Inter only (400/700).
- Full-bleed color scenes alternate navy-bg/white-type ↔ white-bg/navy-type. Between
  them, video moments: 2–3 spoken words as large white type with soft shadow directly
  over the footage, slightly darkened by a scrim inside the card.
- Semi-metaphorical, exactly 3 composites:
  (a) 13.7 "timeline and pray" — TIMELINE built from 4 horizontal strips of the same
  glyphs that start aligned and slip apart on "pray" (14.4);
  (b) 45.1 "every LAYER" — LAYER duplicated 4× offset in depth (staggered
  translate/opacity) like stacked sheets;
  (c) 50.9–53.2 — "6 HOURS" → hard cut → "6 MINUTES"; the digit 6 is absolutely
  positioned and stays at the exact same position/size across the cut while the
  background and type color invert around it (two bg layers + tl.set swaps).
- Motion: hard cuts (0.10–0.13s card enters on full-bleeds), 0.25–0.35s pops
  (back.out / power3.out), occasional letter-spacing expand on the huge word
  (CLOUDCLIPS, BACK). Percussive; nothing slower than 0.55s.
- Breathing: video totally clean 30.85 → 36.70 (covers required 31.8–36.6) and
  25.0 → 27.44 and 41.3 → 43.05.

## Palette

- Navy `#14213d` (bg + type on white)
- White `#ffffff` (bg + type on navy)
- Video scrim `rgba(10,16,31,0.42)`; soft shadow on overlay type `0 10px 44px rgba(0,0,0,.6)`

## Fonts

Inter 400 (small support words), Inter 700 (huge key words). Nothing else.

## Card plan

| id      | start–end   | track | scene                                  | what appears                                                                                                     | synced words (transcript times)                                                  |
| ------- | ----------- | ----- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| card-01 | 0.60–3.98   | 2     | video+scrim                            | small white hook line, two word-groups                                                                           | "every good short" 0.64 · "you've seen this week" 2.56                           |
| card-02 | 3.84–5.03   | 3     | navy full-bleed                        | tiny "took" + huge SIX HOURS (stacked)                                                                           | "six" 3.84, "hours" 4.16                                                         |
| card-03 | 4.93–6.75   | 2     | white full-bleed                       | tiny "and" + huge FIVE TOOLS (navy)                                                                              | "five" 4.96, "tools" 5.60                                                        |
| card-04 | 6.84–13.75  | 3     | video+scrim                            | 4 replacing flashes: TRANSCRIBE it here / CUT it there / DESIGN the graphics / then drag it all into a…          | 6.88 · 8.48 · 9.92 · 12.32                                                       |
| card-05 | 13.60–15.33 | 2     | navy full-bleed                        | metaphor (a): TIMELINE in 4 strips, strips slip apart; small "…and pray."                                        | "timeline" 13.68, slip on "pray" 14.40                                           |
| card-06 | 15.20–17.50 | 3     | white full-bleed                       | small "I built" overlapping huge CLOUDCLIPS (letter-spacing expand); small "to stop that."                       | "I built" 15.28, "cloud clips" 15.76, "stop that" 16.72                          |
| card-07 | 17.60–20.10 | 2     | video+scrim                            | huge white UPLOAD. → THAT'S IT.                                                                                  | "upload" 17.68, "that's" 19.28                                                   |
| card-08 | 21.05–22.92 | 3     | navy full-bleed                        | small word-by-word "it reads what you actually" overlapping huge SAID.                                           | 21.12/21.44/21.92 words, "said" 22.24                                            |
| card-09 | 22.78–25.00 | 2     | white → navy (internal hard cut 23.92) | small "every" + huge WORD. → small "every" + huge PAUSE.                                                         | "every" 22.88, "word" 23.20 / "every" 23.92, "pause" 24.16                       |
| card-10 | 27.44–30.85 | 3     | white → navy (internal hard cut 29.20) | small "a stat becomes a" + huge CARD. → small "a comparison becomes a" + huge DIAGRAM.                           | "stat" 27.60, "card" 28.40 / "comparison" 29.20, "diagram" 30.24                 |
| card-11 | 36.70–38.60 | 2     | white full-bleed                       | small "and then it builds the" + huge WHOLE THING.                                                               | "builds" 37.52, "whole" 38.00                                                    |
| card-12 | 38.60–41.25 | 3     | video+scrim                            | 4 replacing white word flashes CAPTIONS. GRAPHICS. TIMING. SOUND.                                                | 38.64 · 39.36 · 40.00 · 40.56                                                    |
| card-13 | 43.05–45.05 | 2     | video+scrim                            | small "it's not just the" + huge BAKED + small "video."                                                          | 43.12, "baked" 43.84, "video" 44.48                                              |
| card-14 | 45.00–47.35 | 3     | navy → white (internal hard cut 46.40) | metaphor (b): small "every" overlapping LAYER + 3 depth ghosts → huge EDITABLE. (navy)                           | "every" 45.12, "layer" 45.44, ghosts 45.60+, "editable" 46.40                    |
| card-15 | 48.50–50.75 | 2     | video+scrim                            | "change it YOURSELF." → "or just ASK."                                                                           | "change" 48.56, "yourself" 48.96 / "or" 49.60, "ask" 50.16                       |
| card-16 | 50.80–53.48 | 3     | navy → white (internal hard cut 52.24) | metaphor (c): fixed 6 + HOURS, small "becomes", bg inverts, 6 holds, MINUTES                                     | "six" 50.88, "hours" 51.28, "becomes" 51.76, cut on "six" 52.24, "minutes" 52.64 |
| card-17 | 53.36–57.10 | 2     | navy full-bleed (close)                | small "upload your footage," → small "get your edit" + huge BACK. (letter-spacing expand) + tiny CloudClips mark | "upload" 53.44, "get your edit" 54.88, "back" 55.76                              |

Adjacent full-bleed scenes are butt-joined by a small overlap (the later card sits on a
different track index and later in DOM, entering with a 3-frame fade on top) so no video
flashes through the cut.

## Motion patterns (3, repeated)

1. Huge-word pop: `scale 0.86→1, opacity 0→1, 0.28–0.32s, back.out(1.6)`.
2. Small-word rise: `y 16→0, opacity 0→1, 0.22–0.25s, power2.out`, word-by-word.
3. Letter-spacing expand on a held huge word (CLOUDCLIPS, BACK): `-0.06em → -0.01em, 0.5s power2.out`.
