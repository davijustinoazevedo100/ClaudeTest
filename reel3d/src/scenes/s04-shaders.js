// 04 SHADERS — liquid chrome. Every vertex is moved on the GPU: simplex noise
// for the organic phase, a superellipsoid that turns the sphere into a
// rounded cube on bar 2, then a twist about Y. Normals are rebuilt from two
// neighbouring samples of the same function, so lighting follows the shape.
// Thin strip lights reflect as crisp lines; three satellites orbit with
// comet trails. It ends by imploding into a point that bursts as scene 05.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { E, inv, lerp, spline, pulse, smooth, TAU, HEX } from '../util.js';
import { makeDust, makeBackdrop } from '../parts.js';
import { SNOISE } from '../glsl.js';

export const T0 = 12, T1 = 16;
const DETAIL = 64;
const VERTS = 10 * (DETAIL + 1) ** 2 + 2, TRIS = 20 * (DETAIL + 1) ** 2;
const CUBE_N = 8, CUBE_K = 0.8, BLOB = 1.45;

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050507);
  scene.environment = ctx.env.chrome;
  scene.environmentIntensity = 1.0;
  const camera = new THREE.PerspectiveCamera(30, ctx.W / ctx.H, 0.05, 400);
  scene.add(makeBackdrop({ inner: 0x12121f, outer: 0x030304 }));

  // ---- the blob
  let geo = new THREE.IcosahedronGeometry(1, DETAIL);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo);
  geo.computeVertexNormals();
  const U = {
    uTime: { value: 0 }, uAmp: { value: 0.14 }, uFreq: { value: 0.95 },
    uCube: { value: 0 }, uTwist: { value: 0 }, uScale: { value: 1 },
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xe6e6ee, metalness: 1, roughness: 0.16,
    iridescence: 0.6, iridescenceIOR: 1.4, iridescenceThicknessRange: [250, 700],
  });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uAmp, uFreq, uCube, uTwist, uScale;
        ${SNOISE}
        vec3 shape(vec3 p) {
          vec3 a = max(abs(p), vec3(1e-4));
          float s = pow(pow(a.x, ${CUBE_N}.0) + pow(a.y, ${CUBE_N}.0) + pow(a.z, ${CUBE_N}.0), ${(1 / CUBE_N).toFixed(6)});
          vec3 q = mix(p, p / s * ${CUBE_K}, uCube);
          float ang = uTwist * q.y, cs = cos(ang), sn = sin(ang);
          q.xz = vec2(cs * q.x - sn * q.z, sn * q.x + cs * q.z);
          float n = snoise(p * uFreq + vec3(0.0, uTime * 0.35, uTime * 0.2))
                  + 0.15 * snoise(p * uFreq * 2.1 - vec3(uTime * 0.3));
          return q * (1.0 + uAmp * n) * uScale;
        }`)
      .replace('#include <beginnormal_vertex>', `
        vec3 bp = normalize(position);
        vec3 tg = normalize(cross(bp, abs(bp.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 bt = cross(bp, tg);
        vec3 P = shape(bp);
        vec3 P1 = shape(normalize(bp + tg * 0.01));
        vec3 P2 = shape(normalize(bp + bt * 0.01));
        vec3 objectNormal = normalize(cross(P1 - P, P2 - P));
        if (dot(objectNormal, P) < 0.0) objectNormal = -objectNormal;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = P;');
  };
  const blobMesh = new THREE.Mesh(geo, mat);
  blobMesh.scale.setScalar(BLOB);
  blobMesh.frustumCulled = false;
  scene.add(blobMesh);

  // the same shape on the CPU, without the noise, so callouts sit on the surface
  const shapeJS = (d, out) => {
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    const s = (ax ** CUBE_N + ay ** CUBE_N + az ** CUBE_N) ** (1 / CUBE_N);
    const k = lerp(1, CUBE_K / s, U.uCube.value);
    const x = d.x * k, y = d.y * k, z = d.z * k;
    const a = U.uTwist.value * y, cs = Math.cos(a), sn = Math.sin(a);
    return out.set(cs * x - sn * z, y, sn * x + cs * z).multiplyScalar(U.uScale.value);
  };

  // ---- satellites with comet trails, and their orbits drawn as thin lines
  const TRAIL = 26;
  const sats = [
    { a: 3.0, b: 2.6, rx: 0.5, rz: 0.25, w: 1.7, ph: 0.0, r: 0.085, col: HEX.orange, k: 3.6 },
    { a: 3.6, b: 3.2, rx: -0.35, rz: -0.5, w: -1.15, ph: 2.1, r: 0.07, col: HEX.lime, k: 2.6 },
    { a: 2.6, b: 2.35, rx: 1.1, rz: 0.9, w: 2.3, ph: 4.0, r: 0.06, col: 0x8a8aff, k: 4.0 },
  ];
  const satGeo = new THREE.SphereGeometry(1, 20, 10);
  const trails = new THREE.InstancedMesh(satGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), sats.length * TRAIL);
  trails.frustumCulled = false;
  const col = new THREE.Color();
  sats.forEach((s, k) => {
    s.q = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.rx, 0, s.rz));
    for (let j = 0; j < TRAIL; j++) trails.setColorAt(k * TRAIL + j, col.set(s.col).multiplyScalar(s.k * (1 - j / TRAIL) ** 1.5 + 0.15));
    const pts = [];
    for (let i = 0; i < 256; i++) {
      const a = i / 256 * TAU;
      pts.push(new THREE.Vector3(Math.cos(a) * s.a, 0, Math.sin(a) * s.b).applyQuaternion(s.q));
    }
    s.line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: new THREE.Color(HEX.paper).multiplyScalar(0.45), transparent: true, opacity: 0.3, depthWrite: false }));
    scene.add(s.line);
  });
  scene.add(trails);

  const dust = makeDust({ count: 1400, box: [26, 15, 26], seed: 23, gain: 0.35 });
  scene.add(dust.points);

  const v = new THREE.Vector3(), m4 = new THREE.Matrix4(), qI = new THREE.Quaternion(), sv = new THREE.Vector3();
  const BEATS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];

  function update(t) {
    const u = t - T0;
    const kick = BEATS.reduce((a, b) => a + pulse(u, b, 7), 0);
    const born = E.outBack(inv(0.0, 0.4, u), 2.0);
    const gone = E.inBack(inv(3.62, 3.97, u), 2.6);
    const cube = E.outBack(inv(2.0, 2.4, u), 1.6) * (1 - E.inOutCubic(inv(3.5, 3.8, u)));
    U.uTime.value = u * 1.3;
    U.uFreq.value = 0.62;
    U.uAmp.value = lerp(0.17 + 0.08 * kick, 0.015 + 0.02 * kick, smooth(inv(1.95, 2.3, u))) + 0.3 * E.inQuad(inv(3.5, 3.9, u));
    U.uCube.value = cube;
    U.uTwist.value = 1.5 * E.inOutCubic(inv(2.55, 3.2, u)) + 3.5 * E.inCubic(inv(3.45, 3.95, u));
    U.uScale.value = Math.max(0.001, born * (1 - gone)) * (1 + 0.035 * kick);
    // quarter turns on the offbeats once it is a cube
    const snap = E.outBack(inv(2.5, 2.78, u), 2) + E.outBack(inv(3.0, 3.28, u), 2);
    blobMesh.rotation.set(0.32 * smooth(inv(1.8, 2.4, u)) + 0.15 * Math.sin(u * 0.7), u * 0.35 + snap * Math.PI / 2, 0);

    sats.forEach((s, k) => {
      const shrink = Math.max(0.001, 1 - E.inCubic(inv(3.45, 3.95, u)));
      s.line.scale.setScalar(shrink);
      s.line.material.opacity = 0.3 * inv(0.1, 0.5, u) * shrink;
      for (let j = 0; j < TRAIL; j++) {
        const tt = u - j * 0.02;
        const a = s.w * tt + s.ph;
        v.set(Math.cos(a) * s.a, 0, Math.sin(a) * s.b).applyQuaternion(s.q).multiplyScalar(shrink);
        const r = s.r * (1 - j / TRAIL) ** 1.2 * E.outBack(inv(0.15 + k * 0.08, 0.5 + k * 0.08, u)) * shrink;
        m4.compose(v, qI, sv.set(r, r, r));
        trails.setMatrixAt(k * TRAIL + j, m4);
      }
    });
    trails.instanceMatrix.needsUpdate = true;

    const az = spline(u, [[0, 0.8], [2, 0.15], [4, -0.45]]);
    const el = spline(u, [[0, 0.3], [2, 0.14], [4, 0.24]]);
    const R = spline(u, [[0, 12.2], [2, 10.6], [3.5, 9.8], [4, 7.4]]);
    camera.position.set(Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, Math.cos(az) * Math.cos(el) * R);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    dust.update(t, camera, ctx.H);
  }

  // spec callouts pinned to the surface (hidden when they turn away)
  const pin = new THREE.Vector3(), toCam = new THREE.Vector3(), dir = new THREE.Vector3();
  const surface = (x, y, z) => {
    shapeJS(dir.set(x, y, z).normalize(), pin);
    pin.multiplyScalar(BLOB * 1.04).applyEuler(blobMesh.rotation);
    toCam.copy(camera.position).sub(pin).normalize();
    return { p: pin.clone(), facing: dir.copy(pin).normalize().dot(toCam) };
  };

  return {
    id: '04', name: 'SHADERS', t0: T0, t1: T1, scene, camera, update,
    post: t => ({ bloom: 0.38, bloomRadius: 0.4, bloomThreshold: 1.4, vignette: 0.4, exposure: 1.0 + 0.5 * E.inQuad(inv(15.7, 16, t)) }),
    drawHUD(hud, t, { c }) {
      const spec = [
        [12.4, 13.7, [0.65, 0.5, 0.6], 90, -90, 'RUÍDO SIMPLEX 3D', 'NORMAIS RECONSTRUÍDAS NA GPU'],
        [12.6, 13.85, [-0.75, -0.35, 0.55], -90, 90, 'IRIDESCÊNCIA · FILME FINO', 'ESPESSURA 250–700 NM'],
        [14.1, 15.35, [0.7, 0.7, 0.7], 100, -80, `SUPERELIPSOIDE · N = ${CUBE_N}`, 'TORÇÃO NO VERTEX SHADER'],
        [14.3, 15.45, [-0.7, -0.7, 0.7], -100, 80, `${VERTS.toLocaleString('pt-BR')} VÉRTICES`, `${TRIS.toLocaleString('pt-BR')} TRIÂNGULOS`],
      ];
      for (const [t0, t1, d, dx, dy, label, sub] of spec) {
        const s = surface(...d);
        if (s.facing < 0.1) continue;
        hud.callout(t, t0, t1, s.p, camera, dx, dy, label, c, sub);
      }
    },
  };
}
