// 07 OLÁ — end card. On the impact the spark's rays fly in and lock into
// place while the letters of CLAUDE stand up one after another. A band of
// light sweeps across the faces (added in the material's fragment shader),
// the lockup hovers over a glossy floor (a mirrored copy under a fading
// overlay) and the sign-off types itself in below. Fades to black.
import * as THREE from 'three';
import { E, inv, spline, pulse, scramble, TAU, HEX, CSS } from '../util.js';
import { buildWord } from '../text3d.js';
import { makeSpark, makeDust, makeBackdrop } from '../parts.js';
import { F, rgba } from '../hud.js';

export const T0 = 24, T1 = 30;
const FLOOR = -0.34, SPARK = 0.37, GAP = 0.42;
const TAGLINE = 'Vamos dar movimento às suas ideias.';
const FOOTER = 'REEL 3D · 2026 · CADA FRAME RENDERIZADO A PARTIR DE CÓDIGO · THREE.JS · WEBGL 2';

export function create(ctx) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HEX.ink);
  scene.environment = ctx.env.dark;
  scene.environmentIntensity = 1.0;
  const camera = new THREE.PerspectiveCamera(30, ctx.W / ctx.H, 0.1, 300);
  const BD = { inner: 0x1d1611, outer: 0x060607, center: [0, 0.15, -1] };
  scene.add(makeBackdrop(BD));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a1d14, 0.5));
  const key = new THREE.DirectionalLight(0xfff1e4, 2.5);
  key.position.set(-5, 8, 10);
  scene.add(key);

  // the light sweep lives in the face material
  const uSweep = { value: -20 };
  const face = new THREE.MeshPhysicalMaterial({ color: HEX.paper, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.1 });
  face.onBeforeCompile = sh => {
    sh.uniforms.uSweep = uSweep;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;\nuniform float uSweep;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float sw = vWorldP.x + 0.45 * vWorldP.y - uSweep;
        totalEmissiveRadiance += vec3(1.0, 0.93, 0.85) * (0.6 * exp(-sw * sw / 0.05) + 0.2 * exp(-sw * sw / 0.6));`);
  };
  const side = new THREE.MeshPhysicalMaterial({ color: HEX.orange, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.2 });

  // two identical lockups: the real one and its reflection under the floor
  const lockups = [1, -1].map(mirror => {
    const root = new THREE.Group();
    const word = buildWord(ctx.fonts.black, 'CLAUDE', { size: 1.25, depth: 0.42, bevel: 0.035, curveSegments: 12 }, [face, side]);
    const spark = makeSpark({ coreGlow: 5 });
    spark.group.scale.setScalar(SPARK);
    const sparkR = (spark.r0 + spark.long + 0.13) * SPARK;
    const total = 2 * sparkR + GAP + word.width;
    spark.group.position.set(-total / 2 + sparkR, word.capHeight / 2, 0);
    word.group.position.x = -total / 2 + 2 * sparkR + GAP + word.width / 2;
    root.add(spark.group, word.group);
    if (mirror < 0) {
      root.scale.y = -1;
      root.position.y = 2 * FLOOR;
    }
    scene.add(root);
    return { root, word, spark, total, sparkR };
  });
  const { word: W0, total: TOTAL } = lockups[0];

  // glossy floor: ink overlay that lets the reflection through near the lockup
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        inner: { value: new THREE.Color(BD.inner) }, outer: { value: new THREE.Color(BD.outer) },
        dir: { value: new THREE.Vector3(...BD.center).normalize() },
      },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform vec3 inner, outer, dir; varying vec3 vW;
        void main(){
          // the floor takes the backdrop's colour along the same view ray, so
          // the horizon vanishes; it only dims the reflection, more and more
          // the further that is from the lockup's base
          vec3 v = normalize(vW - cameraPosition);
          float k = smoothstep(-0.2, 1.0, dot(v, dir));
          vec3 col = mix(outer, inner, pow(k, 1.0 / 0.55));
          gl_FragColor = vec4(col, mix(0.58, 1.0, smoothstep(-0.3, 2.2, vW.z)));
        }`,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR;
  floor.renderOrder = 2;
  scene.add(floor);

  const dust = makeDust({ count: 900, box: [26, 12, 20], center: [0, 3, -2], seed: 41, gain: 0.25 });
  scene.add(dust.points);

  const look = new THREE.Vector3();
  const N = W0.rigs.length;

  function update(t) {
    const u = t - T0;
    for (const L of lockups) {
      const { spark, word } = L;
      // core pops on the impact, rays fly in clockwise and lock
      spark.core.scale.setScalar(Math.max(1e-3, E.outBack(inv(0.0, 0.3, u), 2.4) * (1 + 0.12 * pulse(u, 2, 4) + 0.12 * pulse(u, 4, 4))));
      spark.items.forEach((it, k) => {
        const p = inv(0.04 + k * 0.035, 0.6 + k * 0.035, u);
        const e = E.outExpo(p);
        spark.setRay(k, Math.min(1, p * 3));
        it.mesh.position.y = spark.r0 + (1 - e) * 7;
        it.holder.rotation.z = it.theta - Math.PI / 2 + (1 - e) * 0.9;
      });
      spark.group.rotation.z = -0.6 * (1 - E.outExpo(inv(0, 1.1, u))) - u * 0.1;
      // letters stand up from flat, one after another
      word.rigs.forEach((R, i) => {
        const p = inv(0.35 + i * 0.06, 0.95 + i * 0.06, u);
        R.rig.visible = p > 0;
        R.rig.rotation.x = -Math.PI / 2 * (1 - E.outBack(p, 1.7));
        R.rig.scale.setScalar(Math.max(1e-3, E.outQuart(Math.min(1, p * 2.5))));
        R.rig.position.y = 0.04 * Math.sin(u * 1.6 + i * 0.7) * inv(1.2, 2.2, u);
      });
    }
    uSweep.value = -7 + 16 * E.inOutCubic(inv(1.2, 2.2, u));

    const az = spline(u, [[0, 0.24], [1.3, 0.06], [6, -0.07]]);
    const el = spline(u, [[0, 0.2], [1.3, 0.13], [6, 0.11]]);
    const R = spline(u, [[0, 19.5], [1.3, 15.2], [6, 13.7]]);
    camera.position.set(Math.sin(az) * Math.cos(el) * R, 0.45 + Math.sin(el) * R, Math.cos(az) * Math.cos(el) * R);
    camera.up.set(0, 1, 0);
    camera.lookAt(look.set(0, -0.2, 0));
    camera.updateProjectionMatrix();
    dust.update(t, camera, ctx.H);
  }

  // screen x of the lockup edges, for lines that match its width
  const pL = new THREE.Vector3(), pR = new THREE.Vector3();
  const toScreen = v => ({ x: (v.x * 0.5 + 0.5) * ctx.W, y: (-v.y * 0.5 + 0.5) * ctx.H });

  return {
    id: '07', name: 'OLÁ', t0: T0, t1: T1, scene, camera, update,
    instruments: () => false,
    shakeGain: 0.6,
    post: t => ({ bloom: 0.5, bloomRadius: 0.5, bloomThreshold: 1.1, vignette: 0.45, fade: E.inQuad(inv(29.3, 29.95, t)) }),
    drawHUD(hud, t, { c, accent }) {
      const g = hud.g, u = t - T0, W = ctx.W, H = ctx.H;
      g.save();
      g.textBaseline = 'middle';
      const a = toScreen(pL.set(-TOTAL / 2, 0, 0).project(camera));
      const b = toScreen(pR.set(TOTAL / 2, 0, 0).project(camera));
      const cx = (a.x + b.x) / 2, half = (b.x - a.x) / 2;

      // MOTION DESIGN 3D, with rules that grow out to the lockup's width
      const y1 = H * 0.64;
      const k1 = E.outExpo(inv(1.0, 1.7, u));
      if (k1 > 0) {
        hud.font(`500 19px ${F.mono}`, 9);
        g.fillStyle = rgba(c, 0.92);
        const label = scramble('MOTION DESIGN 3D', t, T0 + 1.0, 0.03, 0.14);
        const tw = g.measureText('MOTION DESIGN 3D').width;
        hud.text(label, cx + 4.5, y1, 'center');
        g.fillStyle = rgba(accent);
        const inner = tw / 2 + 26, len = Math.max(0, half - inner) * k1;
        g.fillRect(cx - inner - len, y1 - 1, len, 2);
        g.fillRect(cx + inner, y1 - 1, len, 2);
      }

      // the tagline rises in word by word
      hud.font(`italic 400 64px ${F.serif}`, 0);
      const words = TAGLINE.split(' ');
      const sp = g.measureText(' ').width;
      const widths = words.map(w => g.measureText(w).width);
      let x = cx - (widths.reduce((s, w) => s + w, 0) + sp * (words.length - 1)) / 2;
      const y2 = H * 0.728;
      words.forEach((w, i) => {
        const p = E.outCubic(inv(1.55 + i * 0.075, 2.05 + i * 0.075, u));
        if (p > 0) {
          g.globalAlpha = p;
          g.fillStyle = CSS.orange;
          hud.text(w, x, y2 + 18 * (1 - p), 'left');
        }
        x += widths[i] + sp;
      });
      g.globalAlpha = 1;

      // footer
      const k3 = inv(2.3, 2.6, u);
      if (k3 > 0) {
        hud.font(`400 12px ${F.mono}`, 2.4);
        g.fillStyle = rgba(c, 0.5 * k3);
        hud.text(scramble(FOOTER, t, T0 + 2.3, 0.008, 0.12), W / 2, H - 150, 'center');
      }
      g.restore();
    },
  };
}
