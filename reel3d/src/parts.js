// Building blocks shared between scenes: the spark, floating dust, backdrops.
import * as THREE from 'three';
import { TAU, HEX, mulberry32 } from './util.js';

// ---------------------------------------------------------------- spark
// Capsule running from y = 0 to y = L, with a morph target that collapses it
// to a sphere at its base. Influence 1 - e grows it to e × L (e > 1 overshoots).
function rayGeometry(L, r) {
  const g = new THREE.CapsuleGeometry(r, L - 2 * r, 10, 28, 1);
  g.translate(0, L / 2, 0);
  const pos = g.attributes.position;
  const collapsed = new Float32Array(pos.array.length);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    collapsed[i * 3] = pos.getX(i);
    collapsed[i * 3 + 1] = y > L / 2 ? y - (L - 2 * r) : y;
    collapsed[i * 3 + 2] = pos.getZ(i);
  }
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(collapsed, 3)];
  return g;
}

export function sparkMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: HEX.orange, roughness: 0.26, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12,
    emissive: HEX.orange, emissiveIntensity: 0.08,
  });
}

// Twelve rays, long and short in turn, around a glowing core.
export function makeSpark({ rays = 12, r0 = 0.36, long = 1.35, short = 0.92, radius = 0.13, material = sparkMaterial(), core = 0.2, coreGlow = 7 } = {}) {
  const group = new THREE.Group();
  const geos = [rayGeometry(long, radius), rayGeometry(short, radius * 0.82)];
  const items = [];
  for (let k = 0; k < rays; k++) {
    const isLong = k % 2 === 0;
    const holder = new THREE.Group();
    const theta = Math.PI / 2 - k * TAU / rays;      // clockwise from 12 o'clock
    holder.rotation.z = theta - Math.PI / 2;
    const mesh = new THREE.Mesh(geos[isLong ? 0 : 1], material);
    mesh.position.y = r0;
    holder.add(mesh);
    group.add(holder);
    items.push({ holder, mesh, theta, isLong, k });
  }
  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(core, 48, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.paper).multiplyScalar(coreGlow) }),
  );
  group.add(coreMesh);
  return {
    group, items, core: coreMesh, r0, long, short,
    // e: 0 = hidden, 1 = full length
    setRay(k, e) {
      const it = items[k];
      it.mesh.visible = e > 0.001;
      it.mesh.morphTargetInfluences[0] = 1 - Math.max(e, 0);
      it.mesh.scale.setScalar(Math.min(1, e * 5));
    },
  };
}

// ---------------------------------------------------------------- dust
// Soft additive motes drifting through a box: depth cues for any dark scene.
export function makeDust({ count = 1600, box = [30, 18, 30], center = [0, 0, 0], color = HEX.paper, size = 0.05, gain = 0.7, seed = 7, speed = 0.12 } = {}) {
  const rand = mulberry32(seed);
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < 3; a++) pos[i * 3 + a] = center[a] + (rand() - 0.5) * box[a];
    for (let a = 0; a < 4; a++) rnd[i * 4 + a] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uColor: { value: new THREE.Color(color).multiplyScalar(gain) },
      uSize: { value: size }, uScale: { value: 1000 }, uSpeed: { value: speed },
      uMinY: { value: center[1] - box[1] / 2 }, uBoxY: { value: box[1] }, uFade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uSize, uScale, uSpeed, uMinY, uBoxY;
      attribute vec4 aRnd;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * uSpeed * (0.4 + aRnd.x) - uMinY, uBoxY) + uMinY;
        p.x += sin(uTime * 0.4 + aRnd.y * 6.2831) * 0.25;
        p.z += cos(uTime * 0.3 + aRnd.z * 6.2831) * 0.25;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * (0.35 + aRnd.z) * uScale / -mv.z, 1.0, 64.0);
        vA = (0.55 + 0.45 * sin(uTime * (0.8 + aRnd.w * 2.0) + aRnd.x * 40.0)) * smoothstep(0.2, 1.5, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uFade;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * a * a * vA * uFade, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    update(t, camera, H = 1080) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uScale.value = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    },
  };
}

// ---------------------------------------------------------------- backdrop
// A huge inverted sphere with a soft radial gradient (darker at the rim).
export function makeBackdrop({ inner = 0x15151d, outer = 0x060608, radius = 120, center = [0, 0, -1] } = {}) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      inner: { value: new THREE.Color(inner) }, outer: { value: new THREE.Color(outer) },
      dir: { value: new THREE.Vector3(...center).normalize() }, spread: { value: 0.55 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 inner, outer, dir; uniform float spread; varying vec3 vD;
      void main(){ float k = smoothstep(-0.2, 1.0, dot(normalize(vD), dir)); gl_FragColor = vec4(mix(outer, inner, pow(k, 1.0 / spread)), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  mesh.renderOrder = -10;
  return mesh;
}
