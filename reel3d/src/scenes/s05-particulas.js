// 05 PARTÍCULAS — 120,000 points in one draw call. Every particle carries its
// place in each formation (burst shell, spiral galaxy, (2,3) torus knot, the
// word IDEIAS sampled off extruded type); the vertex shader blends between
// them with a per-particle delay and stirs them with simplex noise while they
// travel. The galaxy turns differentially, the knot flows along itself, and
// at the end everything streams past the camera into the tunnel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { E, inv, spline, mulberry32, scramble, TAU } from '../util.js';
import { makeDust, makeBackdrop } from '../parts.js';
import { layoutWord } from '../text3d.js';
import { SNOISE } from '../glsl.js';
import { F, rgba } from '../hud.js';

export const T0 = 16, T1 = 20;
const COUNT = 120000;
const WORD = 'IDEIAS';
// formation changes: [start, stagger, duration] in seconds into the scene
const TR = {
  burst: [0.0, 0.08, 0.5],
  galaxy: [0.42, 0.3, 0.62],
  knot: [1.72, 0.26, 0.5],
  word: [2.42, 0.24, 0.42],
  stream: [3.62, 0.22, 1],
};
const MODES = [[0, 'EXPLOSÃO'], [0.5, 'GALÁXIA ESPIRAL'], [1.75, 'NÓ TOROIDAL (2,3)'], [2.45, 'TIPOGRAFIA'], [3.62, 'FLUXO → CÂMERA']];

function gauss(rand) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(TAU * rand());
}

function buildAttributes(font) {
  const rand = mulberry32(51);
  const rnd = new Float32Array(COUNT * 4), gal = new Float32Array(COUNT * 3), knot = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    for (let a = 0; a < 4; a++) rnd[i * 4 + a] = rand();
    // galaxy: three log-ish spiral arms, a puffy core and a sprinkle of field stars
    if (rand() < 0.1) {
      gal[i * 3] = 0.5 + 6.5 * rand();
      gal[i * 3 + 1] = TAU * rand();
      gal[i * 3 + 2] = gauss(rand) * 0.35;
    } else {
      const r = 0.06 + 5.4 * rand() ** 1.5;
      const arm = Math.floor(rand() * 3);
      gal[i * 3] = Math.max(0.03, r + gauss(rand) * 0.12);
      gal[i * 3 + 1] = arm * TAU / 3 + r * 0.95 + gauss(rand) * (0.12 + 0.3 * Math.exp(-r * 0.5));
      gal[i * 3 + 2] = gauss(rand) * (0.05 + 0.32 * Math.exp(-r * 1.3));
    }
    // knot: angle along the curve, angle around the tube, distance from its axis
    knot[i * 3] = TAU * rand();
    knot[i * 3 + 1] = TAU * rand();
    knot[i * 3 + 2] = 0.3 * (rand() < 0.75 ? 0.85 + 0.15 * rand() : Math.sqrt(rand()));
  }

  // the word: sample the surface of extruded type, weighted toward the face
  const lay = layoutWord(font, WORD, { size: 2.0, depth: 0.32, bevel: 0.02, curveSegments: 8 });
  const parts = lay.letters.map(l => {
    const g = l.geo.clone();
    g.translate(l.x, -lay.capHeight / 2, 0);
    return g;
  });
  const merged = mergeGeometries(parts);
  const nz = merged.attributes.normal;
  const w = new Float32Array(nz.count);
  for (let v = 0; v < nz.count; v++) {
    const z = nz.getZ(v);
    w[v] = z > 0.9 ? 5 : z < -0.9 ? 0.15 : 1;
  }
  merged.setAttribute('w', new THREE.BufferAttribute(w, 1));
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(merged)).setWeightAttribute('w').setRandomGenerator(mulberry32(77)).build();
  const pos = new Float32Array(COUNT * 3), p = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    sampler.sample(p);
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
  }
  merged.dispose();
  parts.forEach(g => g.dispose());

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  geo.setAttribute('aGal', new THREE.BufferAttribute(gal, 3));
  geo.setAttribute('aKnot', new THREE.BufferAttribute(knot, 3));
  return geo;
}

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040406);
  const camera = new THREE.PerspectiveCamera(35, ctx.W / ctx.H, 0.1, 400);
  scene.add(makeBackdrop({ inner: 0x10101c, outer: 0x030304 }));

  const U = {
    uU: { value: 0 }, uTime: { value: 0 }, uSize: { value: 0.03 }, uScale: { value: 1000 }, uGain: { value: 1 },
    uTrB: { value: new THREE.Vector3(...TR.burst) }, uTr1: { value: new THREE.Vector3(...TR.galaxy) },
    uTr2: { value: new THREE.Vector3(...TR.knot) }, uTr3: { value: new THREE.Vector3(...TR.word) },
    uTrS: { value: new THREE.Vector3(...TR.stream) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */ `
      uniform float uU, uTime, uSize, uScale, uGain;
      uniform vec3 uTrB, uTr1, uTr2, uTr3, uTrS;
      attribute vec4 aRnd;
      attribute vec3 aGal, aKnot;
      varying vec3 vCol;
      ${SNOISE}
      const float PI = 3.14159265;
      const vec3 ORANGE = vec3(1.0, 0.104, 0.0137);
      const vec3 BLUE = vec3(0.09, 0.09, 1.0);
      const vec3 LIME = vec3(0.578, 1.0, 0.027);
      const vec3 PAPER = vec3(0.888, 0.846, 0.776);
      float prog(vec3 tr, float d) { return clamp((uU - tr.x - tr.y * d) / tr.z, 0.0, 1.0); }
      float inOut(float x) { return x < 0.5 ? 16.0 * x * x * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 5.0) / 2.0; }
      float outExpo(float x) { return x >= 1.0 ? 1.0 : 1.0 - pow(2.0, -10.0 * x); }
      mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
      mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
      mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
      vec3 knotC(float f) { float r = 2.0 + cos(3.0 * f); return vec3(r * cos(2.0 * f), r * sin(2.0 * f), -sin(3.0 * f)); }
      void main() {
        float h = fract(aRnd.x * 91.7 + aRnd.w * 13.3);
        // burst shell
        float z = aRnd.y * 2.0 - 1.0, ph = aRnd.z * 6.2831853;
        vec3 dir = vec3(sqrt(1.0 - z * z) * cos(ph), z, sqrt(1.0 - z * z) * sin(ph));
        vec3 pB = dir * (2.2 + 2.2 * aRnd.w * aRnd.w);
        // galaxy, inner orbits faster
        float th = aGal.y - uTime * 1.6 / (0.5 + aGal.x);
        vec3 pG = rotZ(0.22) * rotX(0.42) * vec3(aGal.x * cos(th), aGal.z, aGal.x * sin(th));
        // torus knot with a tube, flowing along itself
        float f = aKnot.x + uTime * 0.32;
        vec3 c0 = knotC(f);
        vec3 T = normalize(knotC(f + 0.01) - c0);
        vec3 N = normalize(cross(T, vec3(0.0, 0.0, 1.0)));
        vec3 Bn = cross(T, N);
        vec3 pK = rotX(0.5 + 0.12 * sin(uTime * 0.9)) * rotY(0.25) * rotZ(-uTime * 0.6) * (c0 + (N * cos(aKnot.y) + Bn * sin(aKnot.y)) * aKnot.z) * 0.92;
        vec3 pW = position;

        float eB = outExpo(prog(uTrB, aRnd.x));
        float e1 = inOut(prog(uTr1, aRnd.x));
        float e2 = inOut(prog(uTr2, aRnd.y));
        float e3 = inOut(prog(uTr3, h));
        vec3 p = mix(pB * eB, pG, e1);
        p = mix(p, pK, e2);
        p = mix(p, pW, e3);
        float turb = 0.3 * sin(PI * eB) + 0.8 * sin(PI * e1) + 0.85 * sin(PI * e2) + 0.6 * sin(PI * e3);
        vec3 q = p * 0.42 + vec3(0.0, 0.0, uTime * 0.7);
        p += turb * vec3(snoise(q), snoise(q + 17.1), snoise(q + 31.7));
        // stream into the camera
        float s = max(0.0, uU - uTrS.x - uTrS.y * aRnd.z);
        p.z += 60.0 * s * s;
        p.xy = p.xy * (1.0 + 3.0 * s + 14.0 * s * s) + (aRnd.yz - 0.5) * s * 9.0;

        // colour per formation
        vec3 cB = mix(ORANGE * 1.6, PAPER * 1.4, aRnd.z * aRnd.z);
        float r = aGal.x;
        vec3 cG = mix(PAPER * 1.5, ORANGE * 1.3, smoothstep(0.1, 1.1, r));
        cG = mix(cG, BLUE * 1.5 + 0.06, smoothstep(2.0, 4.6, r));
        vec3 cK = mix(BLUE * 1.6 + 0.05, PAPER * 1.1, 0.5 + 0.5 * sin(aKnot.x * 2.0));
        cK = fract(aRnd.w * 71.3 + aRnd.y * 7.1) > 0.93 ? LIME * 1.5 : cK;
        vec3 cW = h < 0.14 ? ORANGE * 1.5 : PAPER * 1.15;
        vec3 col = mix(cB, cG, e1);
        col = mix(col, cK, e2);
        col = mix(col, cW, e3);
        col = mix(col, ORANGE * 1.4 + PAPER * 0.2, smoothstep(0.0, 0.25, s));

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // dense formations get dimmer, finer points so they stay legible
        float gain = mix(mix(mix(1.0, 0.85, e1), 0.32, e2), 0.23, e3);
        gain = mix(gain, 0.5, smoothstep(0.0, 0.2, s));
        float px = uSize * (0.55 + 0.9 * aRnd.w) * mix(1.0, 0.75, e3) * uScale / -mv.z;
        gl_PointSize = clamp(px, 1.5, 40.0);
        // keep energy constant when a point is clamped up to the minimum size
        vCol = col * uGain * gain * min(1.0, px / 1.5) * smoothstep(0.2, 1.2, -mv.z) * (0.75 + 0.5 * aRnd.y);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = exp(-dot(d, d) * 14.0);
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const points = new THREE.Points(buildAttributes(ctx.fonts.black), mat);
  points.frustumCulled = false;
  scene.add(points);

  const dust = makeDust({ count: 1200, box: [30, 18, 30], seed: 31, gain: 0.3 });
  scene.add(dust.points);

  function update(t) {
    const u = t - T0;
    U.uU.value = u;
    U.uTime.value = u;
    const az = spline(u, [[0, 0.35], [1.2, 0.1], [2.2, -0.28], [3.0, 0.0], [4, 0.0]]);
    const el = spline(u, [[0, 0.22], [1.3, 0.42], [2.2, 0.16], [3.0, 0.03], [4, 0.0]]);
    const R = spline(u, [[0, 14.5], [1.4, 13.2], [2.3, 12.2], [3.2, 11.8], [4, 9.0]]);
    camera.position.set(Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, Math.cos(az) * Math.cos(el) * R);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    U.uScale.value = ctx.H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    dust.update(t, camera, ctx.H);
  }

  return {
    id: '05', name: 'PARTÍCULAS', t0: T0, t1: T1, scene, camera, update,
    post: t => ({ bloom: 0.42, bloomRadius: 0.45, bloomThreshold: 1.15, vignette: 0.42, exposure: 1.0 + 0.6 * E.inQuad(inv(19.75, 20, t)) }),
    drawHUD(hud, t, { c, accent }) {
      const u = t - T0, g = hud.g;
      const a = inv(0.1, 0.35, u) * (1 - inv(3.7, 3.9, u));
      if (a <= 0) return;
      g.globalAlpha = a;
      const x = 136, y = 150;
      hud.font(`400 12px ${F.mono}`, 1.8);
      g.textBaseline = 'middle';
      const rows = [['PARTÍCULAS', Math.round(COUNT * E.outExpo(inv(0.05, 0.7, u))).toLocaleString('pt-BR')], ['DRAW CALLS', '1'], ['FORMA', '']];
      rows.forEach(([k, v], r) => { g.fillStyle = rgba(c, 0.6); hud.text(k, x, y + r * 22); g.fillStyle = rgba(c); hud.text(v, x + 130, y + r * 22); });
      let mode = MODES[0], idx = 0;
      MODES.forEach((m, i) => { if (u >= m[0]) { mode = m; idx = i; } });
      g.fillStyle = rgba(accent);
      hud.text(scramble(mode[1], u, mode[0], 0.02, 0.12), x + 130, y + 44);
      // one segment per formation, the live one filled
      for (let i = 0; i < MODES.length; i++) {
        const sx = x + i * 46, sy = y + 76;
        g.fillStyle = i === idx ? rgba(accent) : rgba(c, i < idx ? 0.55 : 0.18);
        g.fillRect(sx, sy, 40, 3);
      }
    },
  };
}
