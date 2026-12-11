# Audio and render pipeline

## Song and beat grid (`audio/analyze.py`, numpy only)
1. Decode with ffmpeg to 22.05 kHz mono, STFT (1024/128), log-compressed spectral flux per band.
2. Tempo: autocorrelation of the onset curve with 1×/2×/4× lag weights and a gentle prior around 120 BPM.
3. Phase: `beat_o = low(<120 Hz) + mid(1–4 kHz)` onset strength. **Do not include hi-hats**: they run on
   8ths/offbeats and pulled the fit half a beat off in testing. Comb search for phase, then a weighted
   least-squares fit of `t_k = t0 + k·P` to refined (parabolic) peaks, trimming outliers.
4. `LATENCY = −0.012`: the flux peak precedes the true onset by ~12 ms with this STFT (measured on a
   synthetic kick track). Calibrate again if the STFT size changes.
5. Downbeat: beat-synchronous chroma novelty + low-end onset, averaged per phase `j::4`.
6. Loop window: the 7 bars with the best loudness/contrast; `--start-bar N` overrides.
7. **Validate on `audio/temptrack.py` first** (exact 120 BPM, known downbeats): expect tempo within
   ~0.01 %, first beat within a few ms, downbeat phase correct. Only then run on the real song.
8. If the song's BPM is not 120 (say 112–128), nothing else changes: the page reads `--beat`.
   The 28-beat grid stretches with it; the loop length is `28 × beat`.

## UI sounds (`audio/sfx.py`) and mix (`audio/mix.py`)
- Sounds are synthesized (no samples): `click`, `grab`, `drop`, `limit`, `toggle`, `tick`, `key`,
  `enter`, `success`, `pop`. `peaks.json` stores each sound's peak offset — `success` peaks at 54 ms,
  so aligning by first sample would be 54 ms late.
- `mix.py` places each sound so its **peak** lands on the event time (wrapping around the loop),
  pans cursor sounds toward the cursor's screen x (±0.45), keeps keys centred, music bed at 0.5,
  UI at 0.8, normalizes to −1 dBFS.
- Loop seam: the last beat crossfades into the audio that precedes the start downbeat in the song, so the
  end of the file flows into its beginning exactly as the song does.
- Check: every UI peak within 0.00 ms of its event; UI sits ~6–9 dB over the music at the event.

## Render (`render.mjs`)
- Playwright + the pre-installed Chromium; `deviceScaleFactor: 1`, `--font-render-hinting=none`.
  CDP `Page.captureScreenshot` with `optimizeForSpeed` ≈ 55 ms per 1440² frame.
- 4 subframes per frame, shutter 180°, centred on the frame time:
  `t = (f + ((j + .5)/4 − .5)·0.5)·DT`. Subframes stream into ffmpeg
  `tmix=frames=4:weights=1 1 1 1,select=eq(mod(n\,4)\,3)` (verified on synthetic frames: each output is the
  mean of its group). Each worker owns a contiguous frame range and one ffmpeg.
- **N whole frames span one loop**: `N = round(T·60)`, `DT = T/N`. The video is then slightly stretched
  (≈0.004 %), and the encode applies `atempo = N/60/T` to the audio so both stay locked.
- Encode: `-c:v libx264 -preset slow -crf 14 -tune animation`, bt709 tagged, `scale=out_color_matrix=bt709:out_range=tv`.
  Audio: `-filter:a atempo=…,apad -t N/60` (NOT `-shortest`, which dropped a frame).
- 840 frames × 4 subframes with 3 workers on 4 cores ≈ 95 s.

## Verification checklist
- `render.mjs check`: slope / speedJump small and located on the shape (spring tails), not on the cursor.
- Frame difference 839→0 ≤ ordinary steps (template: 0.018 mean vs 0.03–1.6).
- `ffprobe`: video `nb_frames=840`, both streams 14.000000 s.
- Extract frames from the MP4 at fast moments; text must be crisp at rest, blur only on enter/exit.
- Smoke-test preview (no `?render`): HUD updates, space plays, no console errors.

## Environment notes (cloud sandbox)
- Mixkit/Pixabay/jsdelivr may be blocked. Geist: `npm pack geist` → `Geist-Variable.woff2` (≈70 KB).
- Playwright is at `/opt/node-tools/node_modules/playwright` (render.mjs falls back to it).
- You cannot listen to audio; say so, and report measurements instead.
- The user follows the session in an app that opens files only inside the working directory and the
  scratchpad: write previews/contact sheets there, and send the MP4 with SendUserFile.
