# Run 15 — Product-UI mockup: the app demos itself (medium, literal)

## Direction (restated)

The overlay track is a fake CloudClips product UI: every card is a believable dark-SaaS app panel, so the talking-head clip becomes a live demo of software that doesn't exist yet. MEDIUM density, 10 cards. The story maps 1:1 to app screens: the painful 5-tab "your workflow" screen with a 6-hour counter → tabs light up one-by-one as he names them → the CloudClips window opens center-screen → footage uploads → analysis (waveform + word/pause chips) → auto-generated scene blocks → the panel minimizes itself and gets out of the way (clean video 33.6–37.3) → render queue flipping to green checks → editor view with draggable timeline blocks + chat input → fullscreen 6:00:00 → 0:06:00 close with a button-styled CTA.

## Visual system

Modern SaaS dark UI. Panel bg `#16181d`, radius 14px, 1px border `rgba(255,255,255,.09)`, soft shadow. Text `#e7e9ee`, muted `#8b93a3`, primary accent `#5b8cff`, success `#34d399`, error/badge `#f87171`. Font: **Inter only** (400/700), tabular numerals for timers. Real UI furniture throughout: window-chrome dots, tabs, dashed dropzone, progress bars, waveform + sweeping playhead, checkbox rows, timeline scrubber, chat input with send button, cursor pointer.

## Motion grammar (3 repeated patterns)

1. **Panel enter/exit**: scale .96 + y14 → 1/0, 0.32s power2.out; exit opacity 0.3s power2.in. Card-03 window scales .88→1.
2. **Fill/sweep**: progress bars scaleX 0→1, playhead x sweep (finite, linear), counters via deterministic numeric tween + rounded formatting.
3. **Item pop**: chips/checks fade+y8 or scale .6→1, 0.25–0.3s power2.out. One `back.out` allowed: the red "6h elapsed" badge pop.
   Nothing bouncy otherwise; Hope™ tab gets one rotation wobble on "pray".

## Layout

Panels float in the bottom 45% (root tops ≥ y1190) over full-bleed video, except card-03 (center app window, deliberate 2.2s takeover) and card-10 (fullscreen dark close). Speaker fully clean 33.6–37.3 (>3s).

## Card plan

| id      | start–end  | what appears                                                                                                                                                                               | synced word (t)                                                                         |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| card-01 | 0.9–6.6    | "your workflow" panel: chrome dots, 5 app tabs (Transcribe.app, Cut.pro, Design.io, Timeline.app, Hope™), big elapsed counter ticking 0:00:00→6:00:00                                      | count runs "six" 3.84 → "make" 6.32; tabs pre-set                                       |
| card-02 | 6.9–15.0   | same workflow panel; tabs highlight one-by-one; red badge "6h elapsed" pops; Hope™ wobbles                                                                                                 | Transcribe 6.88, cut 8.48, design 9.92, timeline 13.68, badge 13.68, wobble "pray" 14.4 |
| card-03 | 15.16–17.4 | CloudClips app window opens center-screen: chrome dots, CC logo, dashed dropzone "Drop raw footage"                                                                                        | "cloud clips" 15.76 (window scales in at card start)                                    |
| card-04 | 17.6–20.0  | lower upload panel: file chip `raw_take_03.mp4` drops into dropzone, progress fills, "Uploaded ✓ — that's it"                                                                              | chip drops "upload" 17.68, bar fills 18.1–19.1, status "that's" 19.28                   |
| card-05 | 20.9–27.2  | analysis panel: waveform with word ticks, sweeping playhead; chips "152 words ✓", "14 pauses ✓", "moment map ready"                                                                        | chips at 22.88 / 23.92 / 26.3; playhead sweeps 21.0→26.6                                |
| card-06 | 27.4–31.0  | scene-plan list: blocks "[card] 6h stat" and "[diagram] before/after" slide in, tagged `auto`                                                                                              | "card." 28.4, "diagram." 30.24                                                          |
| card-07 | 31.1–33.6  | third block "[nothing] — you talking" tagged `auto · left alone`; panel then minimizes itself to the corner and vanishes → clean video to 37.3                                             | block on "human" 32.08, minimize 33.2–33.55                                             |
| card-08 | 37.5–41.2  | render-queue panel: 4 rows (captions/graphics/timing/sound) flip to ✓ on their words; footer flips to "Export ready"                                                                       | 38.64 / 39.36 / 40.0 / 40.56; footer 40.7                                               |
| card-09 | 43.1–50.6  | editor view: mini timeline, 5 colored scene blocks + playhead, chat input; cursor drags block 2 on "change it yourself"; chat types "make scene 2 a diagram" + send pulse on "or just ask" | drag 48.56, typing 49.84, send pulse 50.3                                               |
| card-10 | 50.9–56.6  | fullscreen dark close: giant timer rolls 6:00:00 → 0:06:00, CTA button "Upload footage — get your edit back", CloudClips wordmark                                                          | countdown 51.0–53.1 ("six hours…six minutes"), CTA "Upload" 53.44                       |
