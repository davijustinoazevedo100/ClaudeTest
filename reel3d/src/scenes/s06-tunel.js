// 06 CÂMERA — a flight down a hexagonal tunnel that never ends: rings and
// speed dashes are placed relative to the camera and wrap, so the corridor is
// infinite with a fixed instance count. The camera accelerates on a cubic,
// rolls harder and harder and widens its lens into a warp. On each downbeat a
// 3D sign pops up ahead, counter-rolled so it reads upright on arrival, and
// splits apart letter by letter as the camera flies through it.
import * as THREE from 'three';
import { E, inv, pulse, hash, TAU, HEX } from '../util.js';
import { buildWord } from '../text3d.js';
import { F, rgba } from '../hud.js';

export const T0 = 20, T1 = 24;
const R = 4.6, SP = 2.4, NR = 44, ND = 700, WL = 90;

// distance travelled, speed, roll and lens as functions of scene time
const dist = u => 6 * u + 4 * u * u + 1.6 * u * u * u;
const speed = u => 6 + 8 * u + 4.8 * u * u;
const roll = u => 0.12 * u + 0.11 * u * u
  + 0.5 * (E.outBack(inv(1.0, 1.25, u), 2) + E.outBack(inv(2.0, 2.25, u), 2) + E.outBack(inv(3.0, 3.25, u), 2));
const SIGNS = [
  { u: 1, top: 'SEM', main: 'TIMELINE', size: 1.05 },
  { u: 2, top: 'SEM', main: 'SOFTWARE 3D', size: 0.85 },
  { u: 3, top: 'SÓ', main: 'CÓDIGO', size: 1.8, topSize: 0.62 },
];
const PASS = 0.46;   // the camera reaches each sign this long after it pops

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040406);
  scene.fog = new THREE.Fog(0x040406, 6, 62);
  const camera = new THREE.PerspectiveCamera(58, ctx.W / ctx.H, 0.05, 200);

  // ---- rings: hexagons (6 segments around), thin square tube
  const ringGeo = new THREE.TorusGeometry(R, 0.032, 4, 6);
  const rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), NR);
  rings.frustumCulled = false;
  scene.add(rings);

  // ---- rails along the six corners, following the camera
  const railPts = [];
  for (let k = 0; k < 6; k++) {
    const a = k * TAU / 6;
    railPts.push(Math.cos(a) * R, Math.sin(a) * R, 40, Math.cos(a) * R, Math.sin(a) * R, -160);
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPts, 3));
  const rails = new THREE.LineSegments(railGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(HEX.paper).multiplyScalar(0.4) }));
  rails.frustumCulled = false;
  scene.add(rails);

  // ---- speed dashes near the walls; motion blur turns them into streaks
  const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), ND);
  dashes.frustumCulled = false;
  const dash = [];
  const col = new THREE.Color();
  for (let i = 0; i < ND; i++) {
    const a = hash(i, 1) * TAU, r = 1.6 + 2.7 * Math.sqrt(hash(i, 2));
    dash.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, base: hash(i, 3) * WL, len: 0.25 + 0.5 * hash(i, 4) });
    const pick = hash(i, 5);
    col.set(pick < 0.55 ? HEX.paper : pick < 0.8 ? HEX.orange : pick < 0.95 ? 0x6a6aff : HEX.lime).multiplyScalar(0.8 + 1.8 * hash(i, 6));
    dashes.setColorAt(i, col);
  }
  scene.add(dashes);

  // ---- signs
  const signs = SIGNS.map(S => {
    const faceA = new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.orange).multiplyScalar(1.6), fog: false });
    const sideA = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8a2a08), fog: false });
    const faceB = new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.paper).multiplyScalar(1.5), fog: false });
    const sideB = new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.orange).multiplyScalar(0.9), fog: false });
    const o = { depth: 0.35, bevel: 0, curveSegments: 7 };
    const A = buildWord(ctx.fonts.black, S.top, { ...o, size: S.topSize ?? 0.42 }, [faceA, sideA]);
    const B = buildWord(ctx.fonts.black, S.main, { ...o, size: S.size }, [faceB, sideB]);
    const gap = 0.28;
    const yB = -(A.capHeight + gap + B.capHeight) / 2;
    A.group.position.y = yB + B.capHeight + gap;
    B.group.position.y = yB;
    const group = new THREE.Group();
    group.add(A.group, B.group);
    group.position.z = -dist(S.u + PASS);
    group.rotation.z = roll(S.u + PASS - 0.12);
    scene.add(group);
    const letters = [...A.rigs.map(r => ({ ...r, line: 1 })), ...B.rigs.map(r => ({ ...r, line: -1 }))];
    letters.forEach((L, i) => { L.seed = hash(i, S.u * 7); });
    return { ...S, group, letters };
  });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  const look = new THREE.Vector3();
  const beatFlash = u => [1, 2, 3].reduce((a, b) => a + pulse(u, b, 5), 0);

  function update(t) {
    const u = t - T0;
    const d = dist(u), camZ = -d;
    const n16 = Math.floor(u * 8), t16 = u - n16 / 8;
    const flash = beatFlash(u);

    // rings: absolute index k so colours never jump when the window slides
    const k0 = Math.ceil(d / SP) - 1;
    for (let j = 0; j < NR; j++) {
      const k = k0 + j, z = -k * SP;
      e.set(0, 0, k * 0.03);
      m4.compose(pv.set(0, 0, z), q.setFromEuler(e), sv.set(1, 1, 1));
      rings.setMatrixAt(j, m4);
      const sec = Math.floor(k / 12) % 3;
      col.set(sec === 0 ? HEX.orange : sec === 1 ? HEX.paper : 0x5a5aff);
      // light up from the camera outwards at the start
      const wake = inv(0, 0.3, 0.12 + 1.8 * u - Math.max(0, camZ - z) / 60);
      let b = 0.55 + 0.9 * flash;
      if ((k & 7) === (n16 & 7)) b += 3.2 * Math.exp(-t16 * 22);
      rings.setColorAt(j, col.multiplyScalar(b * wake));
    }
    rings.instanceMatrix.needsUpdate = true;
    rings.instanceColor.needsUpdate = true;
    rails.position.z = camZ;

    for (let i = 0; i < ND; i++) {
      const D = dash[i];
      const z = -(d + ((D.base - d) % WL + WL) % WL);
      m4.compose(pv.set(D.x, D.y, z), q.identity(), sv.set(0.018, 0.018, D.len));
      dashes.setMatrixAt(i, m4);
    }
    dashes.instanceMatrix.needsUpdate = true;

    for (const S of signs) {
      const pop = E.outBack(inv(S.u - 0.05, S.u + 0.14, u), 2.2);
      S.group.visible = pop > 0;
      S.group.scale.setScalar(Math.max(pop, 1e-3));
      const ahead = camZ - S.group.position.z;           // > 0 while the sign is in front
      const p = 1 - THREE.MathUtils.clamp(ahead / 7, 0, 1);
      const p2 = p * p;
      for (const L of S.letters) {
        const side = Math.sign(L.x) || (L.seed < 0.5 ? -1 : 1);
        L.rig.position.set(L.x * (1 + 0.9 * p2) + side * 5.5 * p2 * p, L.line * 2.6 * p2 * p, (L.seed - 0.5) * 3 * p2);
        L.spin.rotation.set(L.line * -1.1 * p2, side * 1.3 * p2, (L.seed - 0.5) * 1.6 * p2);
      }
    }

    const sx = 0.35 * Math.sin(u * 1.7), sy = 0.25 * Math.sin(u * 1.3 + 1);
    camera.position.set(sx, sy, camZ);
    camera.up.set(0, 1, 0);
    camera.lookAt(look.set(sx * 0.3, sy * 0.3, camZ - 10));
    camera.rotateZ(roll(u));
    camera.fov = 58 + 24 * E.inQuad(inv(2.7, 3.84, u)) + 3 * flash;
    camera.updateProjectionMatrix();
  }

  return {
    id: '06', name: 'CÂMERA', t0: T0, t1: T1, scene, camera, update,
    post: t => {
      const u = t - T0;
      return {
        bloom: 0.5, bloomRadius: 0.45, bloomThreshold: 1.25, vignette: 0.5,
        ca: 1.0 + 3.0 * E.inQuad(inv(2.0, 3.84, u)),
        exposure: 1.0 + 0.4 * E.inQuad(inv(3.5, 3.84, u)),
        fade: t >= 23.85 ? 1 : 0,
      };
    },
    drawHUD(hud, t, { c, accent }) {
      const u = t - T0, g = hud.g;
      const a = inv(0.1, 0.35, u);
      if (a <= 0) return;
      g.globalAlpha = a;
      const x = 136, y = 150;
      hud.font(`400 12px ${F.mono}`, 1.8);
      g.textBaseline = 'middle';
      const rows = [
        ['VELOCIDADE', `${speed(u).toFixed(1).replace('.', ',')} U/S`],
        ['FOV', `${camera.fov.toFixed(0)}°`],
        ['ROLAGEM', `${(roll(u) * 180 / Math.PI).toFixed(0)}°`],
      ];
      rows.forEach(([k, v], r) => { g.fillStyle = rgba(c, 0.6); hud.text(k, x, y + r * 22); g.fillStyle = rgba(c); hud.text(v, x + 130, y + r * 22); });
      // speed bar, ticks every 10 units/s
      const bw = 260, by = y + 76, v = Math.min(1, speed(u) / 110);
      g.fillStyle = rgba(c, 0.18);
      g.fillRect(x, by, bw, 3);
      for (let k = 0; k <= 11; k++) g.fillRect(x + k * bw / 11, by - 4, 1, 4);
      g.fillStyle = rgba(accent);
      g.fillRect(x, by, bw * v, 3);
    },
  };
}
