// 01 IGNIÇÃO — a point of light, a gyroscope of rings, then twelve rays.
// Ends by flying the camera into the core, which whites out into scene 02.
import * as THREE from 'three';
import { E, inv, lerp, pulse, TAU, HEX, scramble } from '../util.js';
import { makeSpark, makeDust, makeBackdrop } from '../parts.js';
import { F, rgba } from '../hud.js';

export const T0 = 0, T1 = 4;

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HEX.ink);
  scene.environment = ctx.env.dark;
  scene.environmentIntensity = 1.0;
  const camera = new THREE.PerspectiveCamera(35, ctx.W / ctx.H, 0.02, 400);

  scene.add(makeBackdrop({ inner: 0x1c1613, outer: 0x050506 }));
  const key = new THREE.DirectionalLight(0xfff1e6, 2.2);
  key.position.set(3, 5, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8088ff, 3.2);
  rim.position.set(-5, 1, -4);
  scene.add(rim);

  const rig = new THREE.Group();
  scene.add(rig);
  const spark = makeSpark({ coreGlow: 4 });
  rig.add(spark.group);

  // comet heads that lead each ray out
  const tipGeo = new THREE.SphereGeometry(0.06, 16, 8);
  const tips = spark.items.map(() => {
    const m = new THREE.Mesh(tipGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.paper) }));
    spark.group.add(m);
    return m;
  });

  // gyroscope: three glowing rings on their own axes
  const rings = [
    { k: 1.5, col: HEX.paper, ax: 0.3, ay: 1.1, wx: 1.7, wy: 0.9, r0: 0.55, r1: 2.05, t0: 0.5 },
    { k: 2.6, col: HEX.orange, ax: 1.2, ay: 0.2, wx: -1.2, wy: 1.5, r0: 0.72, r1: 2.35, t0: 0.625 },
    { k: 1.1, col: HEX.paper, ax: 0.8, ay: 2.0, wx: 0.8, wy: -1.9, r0: 0.9, r1: 2.65, t0: 0.75 },
  ].map(r => {
    r.mesh = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.0065, 8, 256),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(r.col).multiplyScalar(r.k) }),
    );
    scene.add(r.mesh);
    return r;
  });

  // shockwaves in the spark plane, one per bar: a bright rim with a soft wake
  const waves = [1.0, 2.0].map(t0 => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(HEX.orange).multiplyScalar(2.2) }, uOpacity: { value: 1 } },
      vertexShader: 'varying float vR; void main(){ vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; varying float vR; void main(){ float a = pow(smoothstep(0.55, 1.0, vR), 6.0); gl_FragColor = vec4(uColor * a * uOpacity, 1.0); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.0, 192, 1), mat);
    rig.add(m);
    return { m, mat, t0 };
  });

  const dust = makeDust({ count: 1800, box: [26, 16, 26], seed: 11, gain: 0.55 });
  scene.add(dust.points);

  const BEATS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5];

  function update(t) {
    const u = t - T0;

    // core: pops on, then thumps on every beat
    const thump = BEATS.reduce((a, b) => a + pulse(u, b, 10), 0);
    spark.core.scale.setScalar(Math.max(1e-3, E.outBack(inv(0.1, 0.45, u), 2.6) * (1 + 0.22 * thump)));

    // rays shoot out clockwise from 12 o'clock on beat 2, then breathe
    for (let k = 0; k < 12; k++) {
      const s0 = 1.0 + k * 0.035;
      const p = inv(s0, s0 + 0.5, u);
      const breathe = 1 + 0.06 * Math.sin(u * 6 - k * TAU / 12) * inv(1.6, 2.1, u);
      const e = E.outBack(p, 2.0) * breathe;
      spark.setRay(k, e);
      const it = spark.items[k];
      const L = (it.isLong ? spark.long : spark.short) * Math.max(e, 0);
      const tip = tips[k];
      const glow = p > 0 && p < 1 ? Math.pow(1 - p, 1.5) : 0;
      tip.visible = glow > 0.01;
      tip.position.set(Math.cos(it.theta), Math.sin(it.theta), 0).multiplyScalar(spark.r0 + L + 0.05);
      tip.material.color.set(HEX.paper).multiplyScalar(14 * glow);
      tip.scale.setScalar(0.6 + glow);
    }

    // the whole spark: slow drift, a half-turn tumble on bar 2, spin-up at the end
    rig.rotation.set(
      0.25 * Math.sin(Math.PI * E.inOutCubic(inv(2.0, 3.0, u))),
      Math.PI * E.inOutCubic(inv(2.0, 3.0, u)),
      -0.12 * u - TAU * 0.6 * E.inCubic(inv(3.0, 4.0, u)),
    );

    // rings: born small around the core, pushed out by the rays, swallowed at the end
    for (const r of rings) {
      const born = E.outExpo(inv(r.t0, r.t0 + 0.6, u));
      const pushed = E.outCubic(inv(1.0, 1.6, u));
      const gone = E.inBack(inv(2.3, 2.8, u), 2);
      const R = lerp(r.r0, r.r1, pushed) * born * (1 - gone);
      r.mesh.visible = R > 1e-3;
      r.mesh.scale.setScalar(Math.max(R, 1e-3));
      r.mesh.rotation.set(r.ax + r.wx * u, r.ay + r.wy * u, 0);
    }

    for (const w of waves) {
      const p = inv(w.t0, w.t0 + 0.9, u);
      w.m.visible = p > 0 && p < 1;
      w.m.scale.setScalar(0.5 + 6.5 * E.outCubic(p));
      w.mat.uniforms.uOpacity.value = (1 - p) ** 2;
    }

    // camera: a slow orbit and dolly, then a dive into the core
    const s = E.inOutSine(inv(0, 3.0, u));
    const yaw = lerp(-0.42, 0.18, s), elev = lerp(0.2, 0.06, s);
    let dist = lerp(9.6, 7.8, s);
    const dive = E.inExpo(inv(3.0, 3.97, u));
    dist = lerp(dist, 0.32, dive);
    camera.position.set(Math.sin(yaw) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.cos(yaw) * Math.cos(elev) * dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.rotateZ(-0.5 * dive * dive);
    camera.fov = 35 + 10 * dive;
    camera.updateProjectionMatrix();

    dust.update(t, camera, ctx.H);
  }

  return {
    id: '01', name: 'IGNIÇÃO', t0: T0, t1: T1, scene, camera, update,
    post: t => ({ bloom: 0.75, bloomRadius: 0.32, bloomThreshold: 0.95, vignette: 0.4, exposure: 1.0 + 0.6 * E.inExpo(inv(3.4, 4.0, t)) }),
    hudAlpha: t => 1 - inv(3.5, 3.9, t),
    drawHUD(hud, t, { c, accent }) {
      // editorial caption to the left of the spark
      const a = inv(2.5, 2.7, t) * (1 - inv(3.3, 3.5, t));
      if (a <= 0) return;
      const g = hud.g, x = 136, y = 520, slide = 24 * (1 - E.outExpo(inv(2.5, 3.1, t)));
      g.globalAlpha = a;
      g.fillStyle = rgba(accent);
      g.fillRect(x, y - 78, 46 * E.outExpo(inv(2.5, 2.95, t)), 3);
      g.textBaseline = 'alphabetic';
      g.fillStyle = rgba(c);
      hud.font(`italic 400 64px ${F.serif}`, 0);
      hud.text('Claude apresenta', x + slide, y);
      hud.font(`500 14px ${F.mono}`, 3.2);
      g.globalAlpha = a * 0.8;
      hud.text(scramble('UM REEL EM TRÊS DIMENSÕES', t, 2.6, 0.02, 0.12), x, y + 44);
    },
  };
}
