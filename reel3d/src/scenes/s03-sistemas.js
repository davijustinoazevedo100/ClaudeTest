// 03 SISTEMAS — 1,156 instanced columns in one draw call. Ripples fire from a
// new origin on every beat, crossed waves take over on bar 2, then the field
// rises into the spark seen from above and the camera dives into its core.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { E, inv, lerp, spline, diskSample, noise2, hash, smooth, TAU, HEX, scramble } from '../util.js';
import { F, rgba } from '../hud.js';

export const T0 = 8, T1 = 12;
const N = 34, COUNT = N * N;

// Height ramp: dark → blue → orange → lime, in linear light.
const RAMP = /* glsl */ `
  vec3 ramp(float h) {
    vec3 c = mix(vec3(0.03, 0.03, 0.04), vec3(0.018, 0.018, 0.75), smoothstep(0.45, 1.5, h));
    c = mix(c, vec3(1.0, 0.105, 0.013), smoothstep(1.5, 2.7, h));
    return mix(c, vec3(0.578, 1.0, 0.027), smoothstep(3.2, 4.3, h));
  }
`;

// The spark, as a top-down height mask (x right, -z up on screen).
function sparkMask(x, z) {
  const sx = x, sy = -z, r = Math.hypot(sx, sy);
  if (r < 2.1) return 4.6;
  for (let k = 0; k < 12; k++) {
    const th = Math.PI / 2 - k * TAU / 12, cx = Math.cos(th), cy = Math.sin(th);
    const long = k % 2 === 0, r0 = 2.9, L = long ? 12.8 : 8.6, hw = long ? 1.12 : 0.95;
    const along = Math.min(Math.max(sx * cx + sy * cy, r0), r0 + L);
    const d = Math.hypot(sx - cx * along, sy - cy * along);
    if (d < hw) return 3.5 - 0.05 * r;
  }
  return 0.22;
}

export function create(ctx) {
  const scene = new THREE.Scene();
  const bg = new THREE.Color(0x060608);
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 22, 52);
  scene.environment = ctx.env.dark;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(40, ctx.W / ctx.H, 0.1, 400);

  scene.add(new THREE.HemisphereLight(0x8a90ff, 0x0c0906, 0.4));
  const key = new THREE.DirectionalLight(0xfff0e0, 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 1, far: 80 });
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 2;
  scene.add(key);
  const KEY = new THREE.Vector3(-12, 24, 9);

  const geo = new RoundedBoxGeometry(0.86, 1, 0.86, 2, 0.07);
  geo.translate(0, 0.5, 0);
  const heights = new Float32Array(COUNT).fill(0.3);
  const aH = new THREE.InstancedBufferAttribute(heights, 1);
  aH.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aH', aH);

  // Columns stretch by moving their top vertices, so the rounded edges keep
  // their radius at any height. The shadow pass gets the same displacement.
  const displace = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aH;\nvarying float vH;\nvarying float vUp;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position);\nif (position.y > 0.5) transformed.y += aH - 1.0;\nvH = aH; vUp = normal.y;');
  };
  const uGlow = { value: 1 };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.15 });
  mat.onBeforeCompile = sh => {
    displace(sh);
    sh.uniforms.uGlow = uGlow;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nvarying float vH;\nvarying float vUp;\n' + RAMP)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = ramp(vH);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ramp(vH) * (0.08 + 2.6 * smoothstep(1.3, 3.8, vH)) * smoothstep(0.6, 0.95, vUp) * uGlow;');
  };
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = displace;

  const field = new THREE.InstancedMesh(geo, mat, COUNT);
  field.customDepthMaterial = depthMat;
  field.castShadow = field.receiveShadow = true;
  field.frustumCulled = false;
  const cells = [];
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = i - (N - 1) / 2, z = j - (N - 1) / 2;
      m4.makeTranslation(x, 0, z);
      field.setMatrixAt(cells.length, m4);
      const r = Math.hypot(x, z);
      cells.push({ x, z, r, spark: sparkMask(x, z), jit: hash(i * 57 + j, 3) });
    }
  }
  scene.add(field);

  // a ripple from a new origin on every beat of bar 1, two more on bar 2
  const RIPPLES = [[0, 0, 0], [0.5, -7, -5], [1.0, 6, 6], [1.5, -4, 8], [2.0, 0, 0], [2.5, 5, -6]];

  function heightAt(c, u) {
    let hA = 0.35 + 0.18 * noise2(c.x * 0.25, c.z * 0.25 + u * 0.6, 2);
    for (const [t0, ox, oz] of RIPPLES) {
      const tau = u - t0;
      if (tau <= 0) continue;
      const d = Math.hypot(c.x - ox, c.z - oz) - 13 * tau;
      hA += 2.7 * Math.exp(-(d * d) / 2.6) * Math.exp(-tau * 1.15);
    }
    const hB = 0.4 + 3.0 * (0.5 + 0.5 * Math.sin(0.55 * c.x - 5.5 * u)) * (0.5 + 0.5 * Math.sin(0.5 * c.z + 4.2 * u + 0.3 * c.x));
    const wB = smooth(inv(1.85, 2.2, u)) * (1 - smooth(inv(2.85 + c.r * 0.018, 3.25 + c.r * 0.018, u)));
    const wS = E.outBack(inv(2.85 + c.r * 0.018, 3.3 + c.r * 0.018, u), 1.6);
    let h = lerp(hA, hB + (hA - 0.35) * 0.6, wB);
    h = lerp(h, c.spark + 0.15 * Math.sin(u * 9 + c.jit * 6), wS);
    return Math.max(0.06, h);
  }

  function update(t, i = 0, n = 1) {
    const u = t - T0;
    for (let k = 0; k < COUNT; k++) heights[k] = heightAt(cells[k], u);
    aH.needsUpdate = true;
    uGlow.value = 1 + 2.2 * E.inQuad(inv(3.5, 4.0, u));

    const [dx, dz] = diskSample(i, n);
    key.position.set(KEY.x + dx * 2.5, KEY.y, KEY.z + dz * 2.5);

    // low glide → crane → top-down on the spark → dive into its core
    const px = spline(u, [[0, -15], [1.9, -8.5], [2.8, -3.5], [3.4, 0], [3.75, 0], [4.0, 0]]);
    const py = spline(u, [[0, 4.6], [1.9, 3.3], [2.8, 15], [3.4, 46], [3.75, 46], [4.0, 4]]);
    const pz = spline(u, [[0, 15], [1.9, 9.5], [2.8, 8.5], [3.4, 0.5], [3.75, 0.5], [4.0, 0.05]]);
    const tx = spline(u, [[0, 2], [1.9, 0], [3.4, 0]]);
    const tz = spline(u, [[0, -2], [1.9, 0], [3.4, 0]]);
    camera.position.set(px, py, pz);
    const top = smooth(inv(2.6, 3.4, u));
    camera.up.set(0, 1 - top, -top).normalize();
    camera.lookAt(tx, 0, tz);
    camera.rotateY(1.7 * (1 - E.outExpo(inv(0, 0.32, u))));      // whip pan in
    camera.rotateZ(0.5 * E.inCubic(inv(3.75, 4.0, u)));
    camera.updateProjectionMatrix();
    scene.fog.near = 22 + Math.max(0, py - 6) * 1.4;
    scene.fog.far = scene.fog.near + 32;
  }

  const MODES = [[0, 'ONDA RADIAL'], [2.0, 'INTERFERÊNCIA'], [2.9, 'FORMA · FAÍSCA']];

  return {
    id: '03', name: 'SISTEMAS', t0: T0, t1: T1, scene, camera, update,
    post: t => ({ bloom: 0.7, bloomRadius: 0.45, bloomThreshold: 0.9, vignette: 0.38, exposure: 1 + 1.2 * E.inExpo(inv(11.6, 12.0, t)) }),
    hudAlpha: t => 1 - inv(11.7, 11.95, t),
    drawHUD(hud, t, { c, accent }) {
      const u = t - T0, g = hud.g;
      const a = inv(0.15, 0.4, u) * (1 - inv(3.6, 3.85, u));
      if (a <= 0) return;
      g.globalAlpha = a;
      const x = 136, y = 150;
      hud.font(`400 12px ${F.mono}`, 1.8);
      g.fillStyle = rgba(c, 0.6);
      g.textBaseline = 'middle';
      const rows = [['INSTÂNCIAS', Math.round(COUNT * E.outExpo(inv(0.15, 0.9, u))).toLocaleString('pt-BR')], ['DRAW CALLS', '1'], ['PADRÃO', '']];
      rows.forEach(([k, v], r) => { g.fillStyle = rgba(c, 0.6); hud.text(k, x, y + r * 22); g.fillStyle = rgba(c); hud.text(v, x + 130, y + r * 22); });
      let mode = MODES[0];
      for (const m of MODES) if (u >= m[0]) mode = m;
      g.fillStyle = rgba(accent);
      hud.text(scramble(mode[1], u, mode[0], 0.02, 0.12), x + 130, y + 44);
      // live slice through the middle row of the field
      const bw = 7, bh = 54, by = y + 120;
      g.fillStyle = rgba(c, 0.18);
      g.fillRect(x, by + 1, N * bw, 1);
      for (let k = 0; k < N; k++) {
        const h = heights[k * N + (N >> 1)];
        const v = Math.min(1, h / 4.6);
        g.fillStyle = v > 0.55 ? rgba(accent) : rgba(c, 0.75);
        g.fillRect(x + k * bw, by - v * bh, bw - 2, v * bh);
      }
      g.fillStyle = rgba(c, 0.5);
      hud.font(`400 10px ${F.mono}`, 1.5);
      hud.text('ALTURA · LINHA 17', x, by + 16);
    },
  };
}
