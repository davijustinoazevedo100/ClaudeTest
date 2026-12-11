// 02 TIPOGRAFIA — extruded type in a seamless paper studio. The letters drop
// on eighth notes and squash on landing, flip in a wave, fan out, then snap
// back on the downbeat. A whip pan carries the cut into scene 03.
import * as THREE from 'three';
import { E, inv, spline, bump, diskSample, TAU, HEX } from '../util.js';
import { buildWord } from '../text3d.js';
import { F, rgba } from '../hud.js';

export const T0 = 4, T1 = 8;

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HEX.paper);
  scene.environment = ctx.env.room;
  scene.environmentIntensity = 0.5;
  const camera = new THREE.PerspectiveCamera(30, ctx.W / ctx.H, 0.1, 300);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc2ad, 1.15));
  const key = new THREE.DirectionalLight(0xfff3e6, 2.7);
  key.position.set(-6, 11, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 3;
  scene.add(key);
  const KEY = new THREE.Vector3(-6, 11, 7);

  // the floor only exists as shadow, so the paper backdrop stays seamless
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.ShadowMaterial({ color: 0x5a3a22, opacity: 0.3 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const face = new THREE.MeshPhysicalMaterial({ color: HEX.orange, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.16 });
  const side = new THREE.MeshPhysicalMaterial({ color: 0xb8340a, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const word = buildWord(ctx.fonts.black, 'CLAUDE', { size: 2.1, depth: 0.75, bevel: 0.05, curveSegments: 14, castShadow: true, receiveShadow: true }, [face, side]);
  scene.add(word.group);
  const N = word.rigs.length;

  const land = i => 0.5 + i * 0.125;          // eighth notes from beat 2
  const flip = i => 1.5 + i * 0.07;
  const FLIP = 0.62;

  function update(t, i = 0, n = 1) {
    const u = t - T0;
    const [dx, dz] = diskSample(i, n);
    key.position.set(KEY.x + dx * 2.2, KEY.y, KEY.z + dz * 2.2);
    const fan = E.inOutCubic(inv(2.45, 2.9, u)) * (1 - E.outBack(inv(3.0, 3.32, u), 2.6));

    word.rigs.forEach((L, i) => {
      const { rig, spin } = L;
      let y = 0, sy = 1, rx = 0, rz = 0;

      // drop: gravity fall, stretched while fast, squash and settle on impact
      const t1 = land(i), D = 0.42;
      if (u < t1) {
        const p = inv(t1 - D, t1, u);
        y = 7.5 * (1 - p * p);
        sy = 1 + 0.28 * p * p;
        rx = 0.9 * (1 - p) ** 2 * (i % 2 ? 1 : -1);
        rz = 0.4 * (1 - p) ** 2 * (i % 2 ? -1 : 1);
      } else {
        sy -= 0.4 * Math.exp(-(u - t1) * 9) * Math.cos((u - t1) * 19);
      }

      // flip: crouch, jump, full forward somersault, land and squash again
      const f0 = flip(i), q = inv(f0, f0 + FLIP, u);
      sy *= 1 - 0.16 * bump(u, f0 - 0.1, f0 + 0.02);
      if (q > 0 && q < 1) {
        y += 2.4 * Math.sin(Math.PI * q);
        sy *= 1 + 0.18 * Math.sin(Math.PI * q) * (1 - q);
      }
      rx -= TAU * E.inOutCubic(q);
      const tl = f0 + FLIP;
      if (u > tl) sy -= 0.3 * Math.exp(-(u - tl) * 10) * Math.cos((u - tl) * 20);

      // snap back slam on the downbeat
      if (u > 3.0) sy -= 0.12 * Math.exp(-(u - 3.0) * 10) * Math.cos((u - 3.0) * 22);

      const off = i - (N - 1) / 2;
      rig.position.set(L.x * (1 + 0.5 * fan) + off * 0.25 * fan, y, -Math.abs(off) * 0.9 * fan);
      rig.rotation.set(0, (i % 2 ? 1 : -1) * 0.8 * fan, 0);
      rig.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
      spin.rotation.set(rx, 0, rz);
    });

    // camera: low and wide for the drops, around for the flips, up for the fan
    const az = spline(u, [[0, -0.46], [1.5, -0.2], [2.4, 0.2], [3.4, 0.62], [3.75, 0.66]]);
    const el = spline(u, [[0, 0.05], [1.5, 0.1], [2.4, 0.2], [3.4, 0.46], [3.75, 0.47]]);
    const R = spline(u, [[0, 15.2], [1.5, 13.6], [2.4, 13.2], [3.4, 15.5], [3.75, 15.4]]);
    const ty = spline(u, [[0, 1.1], [1.5, 1.05], [2.4, 1.3], [3.4, 0.6], [3.75, 0.6]]);
    camera.position.set(Math.sin(az) * Math.cos(el) * R, ty + Math.sin(el) * R, Math.cos(az) * Math.cos(el) * R);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, ty, 0);
    camera.rotateY(-1.7 * E.inExpo(inv(3.68, 4.0, u)));      // whip pan out
    camera.fov = 30;
    camera.updateProjectionMatrix();
  }

  // tracked type specs, riding on the letters while they flip
  const anchor = new THREE.Vector3();
  const at = (i, dx, dy, dz = 0.4) => {
    const r = word.rigs[i].rig;
    r.updateMatrixWorld();
    return anchor.set(dx, dy, dz).applyMatrix4(r.matrixWorld);
  };

  return {
    id: '02', name: 'TIPOGRAFIA', t0: T0, t1: T1, scene, camera, update,
    shakeGain: 0.8,
    hudTheme: () => 'ink',
    post: () => ({ bloom: 0.12, bloomThreshold: 2.0, bloomRadius: 0.3, vignette: 0.1, exposure: 1.04, ca: 0.8, grain: 0.03 }),
    drawHUD(hud, t, { c, accent }) {
      const cap = word.capHeight;
      hud.callout(t, 4.56, 4.98, at(0, 0.5, cap * 1.02), camera, 70, -100, 'SQUASH & STRETCH', c, 'VOLUME CONSERVADO: X·Y·Z = 1');
      hud.callout(t, 5.02, 5.46, at(1, -0.3, cap * 1.02), camera, -60, -110, 'INTER DISPLAY BLACK', c, '2.048 UPM · 111 GLIFOS');
      hud.callout(t, 5.08, 5.48, at(2, 0.62, 0.05), camera, 40, 120, 'KERNING A·U  −100', c, 'PARES DA FONTE, VIA HARFBUZZ');
      hud.callout(t, 6.98, 7.5, at(5, 0.5, cap * 0.9), camera, 90, -100, 'EXTRUSÃO 0,75 · BISEL 0,05', c, 'NORMAIS VINCADAS A 57°');
    },
  };
}
