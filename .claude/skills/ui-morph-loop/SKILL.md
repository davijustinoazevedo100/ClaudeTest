---
name: ui-morph-loop
description: Cria um vídeo em loop de UI motion estilo Dribbble — UMA forma que nunca corta e vira botão, loader, player, slider, toggle, abas, gráfico, ⌘K, toast, sincronizada no BPM de uma música, com cursor clicando e arrastando de verdade, springs, câmera com zoom e renderização offline por código (HTML + Playwright + ffmpeg + numpy). Use quando pedirem "UI morph", "uma forma que vira vários componentes", "animação de interface em loop", "motion de UI no beat", "estilo One Shape", "Dribbble UI motion", ou qualquer loop de interface sincronizado com música. Also triggers in English: UI morph loop, one shape morphing through UI states, beat-synced interface animation, springs and cursor-driven UI motion video.
---

# UI Morph Loop

One shape, never cut. Every state is the same element morphing its size, radius and colour while its
content swaps with a short blur. A cursor drives every change with real clicks and drags. The loop is
7 bars at ~120 BPM (28 beats, 14 s), something happens on every beat, and the last frame is the first.

`template/` is a complete, working project (the "One Shape" loop: button → loader → check → island →
player → scrub → volume → toggle → tabs → chart → ⌘K → toast → button). Copy it and change the states;
do not start from a blank file. Reply in the user's language.

## 1. Ask for the inputs first

Before any code, ask (AskUserQuestion works well, one round):

1. **States**: 8–12 UI states the shape becomes (button, loader, player, slider, toggle, tabs, chart,
   command palette, toast, island, calendar, stepper, checkout…). Offer the template's 12 as default.
2. **Colour**: pure black and white, or one accent colour (a hex). The accent goes only on "on"
   moments (check, toggle-on, fill, chart line, active tab), never on chrome.
3. **Song**: royalty-free, about 120 BPM. In a cloud sandbox Mixkit/Pixabay/Jamendo are usually
   blocked by the network policy: say so, and offer (a) upload to the working branch, (b) allow the
   host in the environment's network settings, (c) a synthesized placeholder
   (`audio/temptrack.py`) clearly labelled as such until the real song arrives. Never claim a
   placeholder is the final soundtrack.

## 2. Show the state list on the beat grid before writing code

Present a table and wait for the go-ahead. One row per beat (28 rows, `bar.beat`, seconds, state, what
happens on the beat, UI sound). Rules for the grid:

- 120 BPM → 0.5 s per beat; 7 bars = 28 beats = 14.0 s. Times are nominal until the song is measured.
- **Something happens on every beat** (a morph, a click, a draw, a swap). No dead time.
- Roughly 2–3 beats per state. A click lands *on* the beat; the press starts ~0.12 s before it.
- Mark every colour flip and which beats have clicks, drags, hovers, typing.
- The last beats morph back to the first state with the cursor already resting on it at zero speed.

## 3. Build

```
cp -r .claude/skills/ui-morph-loop/template  <project>/      # e.g. motion/
```

Read `references/engine.md` before editing `index.html`: it explains the engine that is already in the
template (springs, Track/Win, two-edge blob, hand-offs, colour flips, camera, cursor, drags, loop
seam). Keep those blocks; rewrite the state-specific ones (layout constants, shape keys, content
elements, content windows, camera keys, cursor moves, sound events). Work in this order: layout
constants → shape keys → blob (if a fill/knob/indicator carries across states) → content elements and
windows → camera → cursor → sound events.

Non-negotiables (these define the style):

- **One HTML file, 1440×1440. `seek(t)` computes every style from `t` alone.** No CSS transitions,
  no timers, no state between frames. `seek(T)` must equal `seek(0)`.
- **Springs are closed-form step responses.** A value with many targets = its last target plus one
  spring per change, and each change is also summed from the previous loop so the value is periodic.
  Shape springs: response ≈ 0.36 s, damping ratio ≈ 0.84 (<1 % overshoot). Never bouncy easing.
- **Two edges, two springs** for the toggle knob and the tab indicator: the leading edge rides a fast
  spring and stretches ahead of the trailing one (liquid).
- **Drags are direct manipulation**: while the cursor is held the value is computed from its position;
  on release it springs back from where it was, with the speed it had. Past-max pulls use a rubber band.
- **Colour flips never fade through grey.** The new colour grows inside the shape from the point of
  the action (clip-path inset on a reveal layer), or sweeps in behind the knob.
- **Text that swaps inside a morphing container gets its own enter and exit window** (blur + fade +
  slight scale, 25–35 ms stagger), so old and new never overlap. Blur radius is divided by the camera
  zoom so the on-screen blur is constant.
- **The camera zooms so each state fills the frame.** World transform = translate(720,720)
  scale(z) translate(−fx,−fy); the cursor lives in screen space but rides the world point it touches.
- **Never `will-change`** on anything the camera scales (text rasterizes blurry).
- Tokens: canvas `#E8E5E0` (light warm grey), ink `#0C0C0C`, paper `#FFFFFF`, **Geist** (variable,
  weights 450–620, tight tracking −0.01 em), soft two-layer shadow. One icon stroke weight
  everywhere (≈1.6–1.9 at 20–24 px, round caps/joins); Geist has no ⌘, so draw it as SVG at the
  K's stroke weight.
- Banned: bouncy easing, particle bursts, glows, gradients on UI chrome, mismatched icon strokes,
  dead time, anything that looks like a template.

## 4. Review before the full render

Render one frame per beat and look at all 28 (never skip this):

```
node render.mjs stills --out /tmp/stills && python3 tools/contact.py /tmp/stills sheet.png --cols 7 --size 300
```

Then render 8-frame strips (every 40–60 ms) across each morph (`render.mjs frames --t a,b,c…`) — most
problems (grey flashes, overlapping text, cursor leaving the frame, clipped content, a label still
visible while another arrives) only show *between* beats. Fix anything off the grid, cramped, or hard
to read; re-render. `node render.mjs check` prints the loop-seam numbers.

## 5. Audio

`references/pipeline.md` has the details. Short version:

1. `python3 audio/analyze.py song.mp3` → `grid.json` (tempo, beat period, start downbeat, best 7 bars).
   Validate the analyzer on the synthetic track first (known tempo/phase) before trusting it.
2. The page takes the measured beat: `--beat <period>`; `node render.mjs events` exports every UI sound
   with its time and pan from the same timeline the animation uses.
3. `audio/sfx.py` synthesizes the UI sounds and measures each one's **peak**; `audio/mix.py` places
   every sound by that peak, not its first sample, and crossfades the last beat of the loop into the
   bar before the start so the audio loops too.
4. You cannot listen. Verify by measurement (peaks within 0.00 ms of events, UI vs music level) and
   tell the user you could not hear it.

## 6. Render and verify

`./build.sh` does grid → sounds → events → mix → seam check → frames → MP4
(4 subframes per frame averaged with ffmpeg `tmix`, 60 fps, H.264 bt709). Then check:

- `ffprobe`: 840 video frames and audio both exactly 14.000 s (use `-t` + `apad`, not `-shortest`).
- Seam: mean pixel difference of frame N−1 → 0 must be no larger than any ordinary step.
- Pull frames from the MP4 itself (not the PNGs) and look at fast moments for blur and legibility.
- Open `index.html` once in preview mode (no `?render`) to confirm it plays with no console errors.

Deliver the MP4 (SendUserFile) and say what is a placeholder, what could not be verified (hearing the
mix), and how to swap in the real song (`SONG=… ./build.sh`). Commit/push only as the environment
instructs.

## Pitfalls we already hit

- `-shortest` dropped the last frame (839 instead of 840): stretch audio to the frame count and cut
  with `-t`.
- A single hash-based "equalizer" looked dead before play: give it a resting state.
- The cursor left the frame during an over-drag: move the camera on the grab, not after.
- Fading shape colour through grey: use the grow-from-point reveal.
- jsdelivr/Google font CDNs may be blocked: get Geist from the npm `geist` package
  (`npm pack geist`, `dist/fonts/geist-sans/Geist-Variable.woff2`, SIL OFL).
- Hi-hats pull a beat tracker half a beat off the grid: fit the phase on low + mid bands only.
