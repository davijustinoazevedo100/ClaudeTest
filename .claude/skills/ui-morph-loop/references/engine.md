# The engine in `template/index.html`

Everything below already exists in the template, in this order (search for the `// ───` headers).
Keep the engine, replace the states.

## Time and grid
```js
const B = +P.get('beat') || 0.5;   // measured beat period from the song (render.mjs passes --beat)
const T = 28 * B;                  // the loop: 7 bars of 4/4
const at = (bar, beat, frac = 0) => ((bar - 1) * 4 + beat - 1 + frac) * B;
const E = { click1: at(1,1), check: at(1,3), … };   // every event, named, on the grid
```
All timing is derived from `E`. A press starts `PRESS = 0.12 s` before the click lands on its beat.

## Springs (closed form, no integration)
```js
step(dt, {r, z})          // step response at rest→1; r = response period (s), z = damping ratio
free(dt, x0, v0, {r, z})  // free response from displacement x0 and velocity v0 (rubber-band release)
```
Presets used: `shape {0.36, 0.84}` (<1 % overshoot), `cam {0.66, 0.96}`, `press {0.12, 0.9}`,
`lead {0.2, 0.82}`, `trail {0.42, 0.9}`, `in {0.26, 1}`, `out {0.15, 1}`, `back {0.32, 0.74}`
(release of a stretched pill: a visible but small wobble).

## Track: one value, many targets, periodic
```js
new Track(SP.shape).to(E.island, 56).to(E.expand, 212)…
at(t) = base + Σ delta_k · ( step(t − t_k) + step(t − t_k + T) )
```
`base` is the last key's value; each key's `delta` is relative to the previous key (cyclic). The
second term brings the previous loop's springs in, so the value is periodic and the seam is smooth
in position *and* speed. Keys closer than a spring's settle time sum correctly (linearity).
Use a different spring per key (`.to(t, v, sp)`) when a change should be faster or slower.

## Win: enter/exit windows for content
```js
win(a, b, springIn = SP.in, springOut = SP.out).at(t)   // 0..1, spring in at a, faster spring out at b
```
Every text/icon inside a morphing container has its own Win, staggered 25–35 ms. `show(el, v, z)` sets
opacity and `blur((1−v)·BLUR/z)`; `visibility:hidden` below 0.002 so hidden elements cost nothing.

## The shape
Tracks `cx, cy, w, h, r` (+ `press`, `hover`) keyed per state with `key(E.x, {…})`. Anchor the edge that
should stay fixed (left edge for the toggle, right edge for tabs, top edge for the palette) by
solving `cx = anchor ± w/2` in the keys. `shapeAt(t)` also applies the rubber-band stretch.

## The blob: one element that carries across states
Progress fill → volume fill → toggle knob → tab indicator is a single rect `{x0,y0,x1,y1,r}`:
- Each state has a driver (`progressRect`, `fillRect`, `knobRect`) computed from a value or from
  edge Tracks (`K.l`, `K.r`, `K.t`, `K.b`, `K.rad`).
- **Two edges, two springs**: `knob(E.flip, { l:[−102, SP.trail], r:[−50, SP.lead] })` — the edge
  moving in the direction of travel gets the fast spring, the other the slow one.
- `handoff(t, ts, from, to, sp)` = new driver + the old offset decaying on a spring, so switching
  drivers never jumps.

## Colour flips
Never interpolate ink↔paper. `FLIPS = [{t, to, kind:'grow'|'sweep', o:{x,y}}]`:
- base colour = the old one; a `#reveal` layer holds the new colour, clipped by
  `inset(top right bottom left round r)` computed by `flipRegion(f, p, shapeRect)` — `grow` scales
  the shape's own rect from the origin point `o` (so the new colour has the shape's silhouette),
  `sweep` fills left→right behind the knob.
- `OVERGROW = 1.12` finishes the reveal before the spring's slow tail; `done` switches the base colour.
- The blob has its own flip (`BLOB_FLIPS`) inside the same region, so a fill inverts with its track.
- Pick the origin from the action: where the cursor let go, the card centre, the chosen row.

## Camera
Tracks `fx, fy` and `lz = log(zoom)` (zooming in log space keeps speed perceptually even).
`cam(E.x, {fx, fy, z})` per state. World: `translate(720,720) scale(z) translate(−fx,−fy)`. Zoom so
the state fills ~70–80 % of the frame. Pre-move the camera on a grab if a drag will leave the
frame (the volume over-drag shifts `fx` at `vgrab`).

## Cursor
`moves = [{t0,t1,x,y,arc}]`, min-jerk interpolation with a slight bow (`arc`) so paths aren't
straight lines. `cursorAt(t)` is a pure function. Rules:
- It arrives `PRESS + 0.02 s` before the click; it never teleports; it rests at zero speed on the
  first state at the loop seam (`seam` check compares position *and* speed).
- It scales to 0.86 on press (`CP`), and fades out while typing (macOS hides it) via `cursorVis`.
- `solveMove(t0, x0, x1, xCross, tCross)` inverts the min-jerk curve so the cursor **crosses a
  given x exactly on a given beat** (volume hits max on the beat, tooltip snaps on the beat).

## Drags = direct manipulation
While held, the value is a function of the cursor: `progress(t) = (cursorAt(t).x − BAR.l) / BAR.w`.
On release it continues from there. A stretch past max: `rubber(x) = (1 − 1/(0.8x/RB + 1))·RB`; on
release `free(t − tRel, x_rel, v_rel, SP.back)` with `v_rel` measured numerically from the held curve.

## Snapping tooltips, typing, lists
- Tooltip day = nearest to the cursor; find the crossing times by scanning `cursorAt` (`crossing()`),
  then use them as `Win` boundaries and `Track` keys so sound and visuals share one clock.
- Typing: a `Win` per character; caret x is a `Track` keyed on the key beats using real text metrics
  (`measureText`, after fonts load). List rows filter with slot Tracks (`slotTracks[i]`), rows leaving
  fade with their own window while survivors slide to their new slots.

## Seam
`sample(t)` lists the on-screen quantities; `loopCheck()` compares `T−d` with `d` for slope and
speed jump. In the template the worst slope is ~1.5 px/s and speed jump is a few px/s²; anything
larger means a key or window is not periodic. Also `seek(T) === seek(0)` frame for frame.

## Sound events
`SOUNDS = [[E.x, 'click'], …]` is exported by `render.mjs events` together with a pan derived from the
cursor's screen x at that moment (keyboard sounds centred). Sounds that depend on a measured time
(`SNAP.fri`, `SNAP.sat`) use the same variables as the visuals.
