/*
 * CLAUDE — MOTION REEL 3D
 * ------------------------------------------------------------
 * A 30 second 3D showreel where every frame is a pure function of time:
 *
 *     reel.renderFrame(frame, samples)
 *
 * Seven three.js scenes, one camera rig each, no timeline and no imported
 * models, textures or HDRIs. Motion is easing, physics, noise and a few
 * camera splines, all written as code. The same code drives the live player
 * (index.html) and the offline renderer (render.mjs).
 *
 * Structure: 120 BPM, two bars per scene, and every cut lands on a downbeat.
 *    0  01 IGNIÇÃO      a spark assembles from a point of light
 *    4  02 TIPOGRAFIA   extruded type drops, squashes and flips in a studio
 *    8  03 SISTEMAS     1,156 instanced columns ripple, then draw the spark
 *   12  04 SHADERS      liquid chrome: noise blob → rounded cube → twist
 *   16  05 PARTÍCULAS   120k particles: burst → galaxy → knot → word
 *   20  06 CÂMERA       a hexagon tunnel at accelerating speed
 *   24  07 OLÁ          end card
 */
import * as THREE from 'three';
import { Pipeline, POST_DEFAULTS } from './post.js';
import { HUD } from './hud.js';
import { loadFont } from './text3d.js';
import { roomEnv, softboxEnv } from './env.js';
import { halton, shake, inv, E, HEX } from './util.js';
import * as s01 from './scenes/s01-ignicao.js';
import * as s02 from './scenes/s02-tipografia.js';
import * as s03 from './scenes/s03-sistemas.js';
import * as s04 from './scenes/s04-shaders.js';
import * as s05 from './scenes/s05-particulas.js';
import * as s06 from './scenes/s06-tunel.js';
import * as s07 from './scenes/s07-final.js';

export const W = 1920, H = 1080, FPS = 60, DUR = 30;
const SHUTTER = 0.5;            // 180°: each frame integrates half a frame of time

// Impacts shared by camera shake and lens aberration. They sit on the same
// beats as the hits in audio.py.
const HITS = [
  { t: 0.1, amp: 0.25, decay: 9 },
  { t: 1.0, amp: 0.5, decay: 8, ca: 2 },
  { t: 2.0, amp: 0.35, decay: 8, ca: 1.5 },
  { t: 4.0, amp: 0.9, decay: 7, ca: 4 },
  ...[0, 1, 2, 3, 4, 5].map(i => ({ t: 4.5 + i * 0.125, amp: 0.28, decay: 12, ca: 1 })),
  { t: 7.0, amp: 0.6, decay: 9, ca: 2.5 },
  { t: 8.0, amp: 0.7, decay: 7, ca: 3 },
  { t: 10.0, amp: 0.4, decay: 8, ca: 2 },
  { t: 12.0, amp: 0.7, decay: 7, ca: 3 },
  { t: 14.0, amp: 0.6, decay: 8, ca: 3 },
  { t: 16.0, amp: 1.0, decay: 6, ca: 5 },
  { t: 20.0, amp: 0.5, decay: 8, ca: 3 },
  { t: 21.0, amp: 0.6, decay: 8, ca: 3 },
  { t: 22.0, amp: 0.6, decay: 8, ca: 3 },
  { t: 23.0, amp: 0.8, decay: 8, ca: 4 },
  { t: 24.0, amp: 1.2, decay: 5, ca: 6 },
];

// Full-frame flashes in display space: [peak time, attack, decay, rgb, peak].
const PAPER = [242 / 255, 237 / 255, 228 / 255];
const FLASHES = [
  { t: 4.0, attack: 0.12, decay: 0.09, rgb: PAPER, peak: 1 },
  { t: 12.0, attack: 0.1, decay: 0.08, rgb: [1, 1, 1], peak: 0.9 },
  { t: 16.0, attack: 0.04, decay: 0.07, rgb: [1, 0.86, 0.75], peak: 0.85 },
  { t: 20.0, attack: 0.05, decay: 0.07, rgb: [1, 0.62, 0.42], peak: 0.6 },
  { t: 23.84, attack: 0.18, decay: 0.012, rgb: [1, 1, 1], peak: 1 },
  { t: 24.0, attack: 0.01, decay: 0.07, rgb: [1, 1, 1], peak: 0.9 },
];

function flashAt(t) {
  let a = 0, rgb = [1, 1, 1];
  for (const f of FLASHES) {
    const v = t < f.t ? E.inQuad(inv(f.t - f.attack, f.t, t)) : Math.exp(-(t - f.t) / f.decay);
    const k = v * f.peak;
    if (k > a) { a = k; rgb = f.rgb; }
  }
  return { a, rgb };
}

export async function createReel(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const ctx = {
    renderer, W, H, FPS,
    fonts: { black: await loadFont('fonts/InterDisplay-Black.typeface.json') },
    env: {
      room: roomEnv(pmrem),
      dark: softboxEnv(pmrem, {
        boxes: [
          { color: 0xffffff, intensity: 6, w: 30, h: 8, pos: [0, 30, 12] },
          { color: HEX.orange, intensity: 5, w: 12, h: 30, pos: [-34, 4, 10] },
          { color: 0x6a6aff, intensity: 4, w: 12, h: 30, pos: [34, 2, -6] },
          { color: 0xffffff, intensity: 3, w: 40, h: 3, pos: [0, -6, -40] },
        ],
      }),
      // product-shot strips: chrome reads as crisp lines flowing over a dark body
      chrome: softboxEnv(pmrem, {
        top: 0x3a3a48, bottom: 0x040405,
        boxes: [
          { color: 0xffffff, intensity: 1.8, w: 34, h: 22, pos: [-14, 30, 24] },
          { color: 0xffffff, intensity: 5, w: 70, h: 1.6, pos: [0, 18, -34] },
          { color: HEX.orange, intensity: 3.2, w: 9, h: 44, pos: [-38, 0, -6] },
          { color: HEX.blue, intensity: 4.5, w: 9, h: 44, pos: [38, 0, 4] },
          { color: 0xffffff, intensity: 2.2, w: 2.2, h: 40, pos: [24, 0, 30] },
          { color: HEX.lime, intensity: 2.5, w: 4, h: 4, pos: [18, -16, 32] },
          { color: 0x8890b8, intensity: 0.3, w: 70, h: 34, pos: [0, -6, 44] },
        ],
      }),
    },
  };
  pmrem.dispose();

  const scenes = [s01, s02, s03, s04, s05, s06, s07].map(m => m.create(ctx));
  const pipe = new Pipeline(renderer, W, H);
  const hud = new HUD(W, H, { fps: FPS, dur: DUR, scenes });

  // compile every scene once so the first real frame of each isn't a hitch
  for (const s of scenes) { s.update(s.t0 + 0.01); renderer.compile(s.scene, s.camera); }

  const sceneAt = t => scenes.find(s => t >= s.t0 && t < s.t1) || scenes[scenes.length - 1];

  // i / n: which sub-frame this is, so scenes can sample area lights
  function place(s, t, i = 0, n = 1, jx = 0, jy = 0) {
    s.update(t, i, n);
    const k = shake(t, HITS);
    const g = s.shakeGain ?? 1;
    s.camera.rotateY(k.x * 0.012 * g);
    s.camera.rotateX(k.y * 0.012 * g);
    s.camera.rotateZ(k.r * 0.01 * g);
    s.camera.updateMatrixWorld();
    if (jx || jy) s.camera.setViewOffset(W, H, jx, jy, W, H);
    else s.camera.clearViewOffset();
  }

  function renderFrame(frame, samples = 1) {
    const tc = frame / FPS;
    pipe.begin();
    for (let i = 0; i < samples; i++) {
      const off = samples > 1 ? ((i + 0.5) / samples - 0.5) * SHUTTER / FPS : 0;
      const t = Math.min(Math.max(tc + off, 0), DUR - 1e-4);
      const s = sceneAt(t);
      place(s, t, i, samples, samples > 1 ? halton(i + 1, 2) - 0.5 : 0, samples > 1 ? halton(i + 1, 3) - 0.5 : 0);
      pipe.add(s.scene, s.camera, 1 / samples);
    }
    const s = sceneAt(tc);
    place(s, tc);
    hud.draw(tc, s);
    const p = { ...POST_DEFAULTS, ...(s.post ? s.post(tc) : {}) };
    for (const h of HITS) if (h.ca && tc >= h.t) p.ca += h.ca * Math.exp(-(tc - h.t) * 7);
    const f = flashAt(tc);
    if (f.a > p.flash) { p.flash = f.a; p.flashColor = f.rgb; }
    pipe.finish(p, hud.texture, tc);
  }

  return { renderFrame, scenes, renderer, W, H, FPS, DUR };
}
