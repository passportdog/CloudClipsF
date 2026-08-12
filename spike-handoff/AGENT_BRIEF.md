# CloudClips Spike — Composition Author Brief (shared by all runs)

You are authoring ONE HyperFrames composition: designed graphic overlays on a 57s talking-head clip.
Your run directory: `/root/cloudclips-spike/spike/runs/NN/` (NN given in your task).
Deliverables: `prompt.md` (your direction, restated + card plan), `public/index.html` (the composition). DO NOT RENDER. Lint + snapshot-check only.

## Scaffold (do this first)

```bash
NN=<your-run>
cd /root/cloudclips-spike/spike/runs/$NN
mkdir -p public && cd public
cp -r /root/cloudclips-spike/shared/public-template/fonts .
cp -r /root/cloudclips-spike/shared/public-template/vendor .
ln /root/cloudclips-spike/shared/public-template/input-video.mp4 input-video.mp4
```

## Source facts

- Canvas: 1080×1920 portrait, 30 fps, composition duration **57.1** (clamp everything ≤ 57.1).
- Video: `input-video.mp4` (1080×1920 after cover-crop; already dense-keyframed). Speaker: man, centered, cream wall, black tee. Face occupies upper ~40% (head roughly y 150–900 px). Hands appear bottom third sometimes.
- SAFE ZONES: bottom band y≥1200 is safest for cards; top strip y<140 is ok for small kickers; avoid covering the mouth (y≈700–950 center) unless the card is a deliberate fullscreen takeover (those are allowed and good — benchmarks use them constantly).
- Word-level transcript with timestamps: `/root/cloudclips-spike/shared/transcript.json` (flat array `{text,start,end}`). READ IT and sync animation hits to exact word times.
- Full transcript: "Every good short form content that you've seen this week took six hours and five different tools to make. Transcribe it here, cut it there, design the graphics somewhere else, then drag it all into a timeline and pray. I built CloudClips to stop that. You upload your raw footage, that's it. CloudClips reads what you actually said, every word, every pause, and it decides what each moment should look like. A stat becomes a card. A comparison becomes a diagram. And when you're just being human, it gets out of the way and just lets you talk. And then it builds the whole thing. Captions, graphics, timing, sound. Here's the parts that matters the most. It's not just the baked video. Every layer is still editable. You don't like a scene? Change it yourself. Or just ask. Six hours becomes six minutes. Upload your footage, get your edit back."
- Key beat times: hook stat 3.8–6.6 ("six hours…five different tools"); pipeline pain 6.9–15.0 (transcribe/cut/design/drag+pray); "I built CloudClips to stop that" 15.3–17.3; "upload raw footage that's it" 17.5–20.0; "reads every word every pause" 20.2–27.2; "stat→card" 27.4–28.8; "comparison→diagram" 29.0–30.9; "just being human…gets out of the way…lets you talk" 31.1–35.5; PAUSE 35.5–36.8; "builds the whole thing: captions graphics timing sound" 36.8–41.0; "not just the baked video" 41.3–44.9; "every layer still editable" 45.1–47.1; "change it yourself or just ask" 47.4–50.6; "six hours becomes six minutes" 50.9–53.2; "upload your footage get your edit back" 53.4–56.3.

## Quality target (what the user's benchmarks look like)

Professional short-form edits in the @theeditrooms style: bold word-synced TYPOGRAPHY doing the acting; full-bleed color scenes (solid brand color or white) that fully take over the frame for a phrase, cut against video moments with big overlaid kinetic captions; mixed type scale within one line (tiny "every single" + huge "WINS"); one disciplined brand palette per edit; occasional metaphoric visual (diagram, mockup, motif); confident holds; NO clip-art clutter. Corporate "webinar lower-third" energy is a FAIL. Timing precision to the spoken word is what sells it.

## Composition contract (violations = broken render; follow exactly)

Skeleton (copy this shape; study a complete working example at `/root/cloudclips-spike/spike/runs/01/public/index.html` for the mechanics only — DESIGN YOUR OWN VISUALS per your direction):

- Root: `<div id="stage" data-composition-id="talking-head-recut" data-start="0" data-duration="57.1" data-fps="30" data-width="1080" data-height="1920">` directly in body (no template wrapper). `data-start="0"` on the root is REQUIRED.
- Video: `<div class="video-wrapper" id="video-wrap"><video id="bg-video" src="input-video.mp4" muted playsinline data-start="0" data-duration="57.1" data-track-index="1"></video></div>`
- Audio: `<audio id="source-audio" src="input-video.mp4" data-start="0" data-duration="57.1" data-track-index="10" data-volume="1"></audio>`
- Every card: `<div class="card-host clip" data-card-id="card-XX" data-start="S" data-duration="D" data-track-index="2">` — the `clip` class is mandatory; the framework gates visibility to the time window. Card inner HTML: `<div class="card" data-card-id="card-XX"><div class="root">…</div></div>`.
- ALL card CSS scoped as `.card[data-card-id="card-XX"] …` in the page `<style>`.
- One `<script src="vendor/gsap.min.js">` + one inline `<script>` building ONE `gsap.timeline({paused:true})` synchronously, registered as `window.__timelines["talking-head-recut"]`. No async/setTimeout/Promises/media play().
- Quantize every timeline time to 1/30s: `Math.round(t*30)/30`.
- Card enter/exit: `tl.fromTo('.card-host[data-card-id="card-XX"]', {opacity:0}, {opacity:1,…}, T)` … exit `tl.to(...,{opacity:0},T_end-0.3)`. Never tween `display`/`visibility` (`autoAlpha` allowed on non-clip inner elements).
- NEVER pair a CSS `transform:` initial value with a GSAP tween of the same property on the same element — set initial state inside `fromTo`.
- Animate transforms/opacity (`x,y,scale,rotation,opacity`); `width/height` tweens only for small bars/rules (grow-x/grow-y pattern).
- No `Math.random()`, no `Date.now()`, no `repeat:-1`, no external URLs (fonts/CDN/images), no inline event handlers. Fonts available locally: Inter 400/700, Caveat 400/700, Virgil, LXGW WenKai TC — via `@font-face` from `fonts/`.
- `html,body` font-family must list concrete font names (not a CSS var).
- Every element id unique across the whole page.
- Fullscreen scene fills: paint background on the card `.root` (absolute inset:0), never on `#stage` root itself.
- Video "moves"/shrinks/dims via GSAP on `#video-wrap` (and you may tween its `opacity` or add CSS `filter` via className set at boundaries — e.g. `tl.set('#video-wrap',{className:'video-wrapper dimmed'},T)`); predefine such classes in CSS.
- To dim video under a full-caption moment, prefer a semi-opaque scrim layer inside the card (background: rgba(...)), or className swap on #video-wrap at timeline boundaries.

## Craft rules (what separates 4–5/5 from 2/5)

1. Sync every entrance to the exact word start from transcript.json (±0.05s). A hit landing mid-word reads amateur.
2. One brand palette, stated in prompt.md. 2 fonts max. Repeat 2–3 motion patterns; don't invent a new one per card.
3. Enters 0.3–0.5s, exits 0.25–0.35s, ease power2/power3/back. Nothing slower than 0.6s.
4. Type scale: hero words 110–220px, support 30–44px, kickers 22–28px letterspaced caps. Mixed scale within a line is highly encouraged.
5. Contrast: text must pass against its actual background (video = mid-tone cream/black — use scrims or solid cards).
6. Leave the speaker fully clean for at least one stretch ≥3s (your direction says where).
7. End with a deliberate closing beat; never just stop.

## Verify loop (mandatory, still no render)

```bash
cd /root/cloudclips-spike/spike/runs/$NN/public
export HYPERFRAMES_BROWSER_PATH=/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell
npx hyperframes lint            # fix every ERROR; warnings studio_missing_editable_id / timeline_track_too_dense are acceptable
npx hyperframes snapshot . --at <t>   # run 3-4 times at your most complex card midpoints
```

Then READ each snapshot PNG (you can view images) and check: text inside canvas, no overlap with face/mouth, contrast OK, sizes read on a phone. Fix and re-snapshot until right. Delete `snapshots/` dir when done.

Final check: card times within [0,57.1], monotonic ids card-01…card-NN, prompt.md written with: direction, palette, fonts, card plan table (id, start–end, what appears, synced word).
