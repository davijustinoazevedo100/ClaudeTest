// Frame pipeline:
//   N sub-frame renders (time-offset inside a 180° shutter, sub-pixel jittered)
//   → averaged in a half-float buffer: motion blur and anti-aliasing in one go
//   → bloom on the HDR average
//   → grade: exposure, tone map, saturation, contrast, vignette, chromatic
//     aberration, then the HUD, the flash, the fade and grain + dither.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const ACCUM = /* glsl */ `
  uniform sampler2D tex;
  uniform float weight;
  varying vec2 vUv;
  void main() { gl_FragColor = vec4(texture2D(tex, vUv).rgb * weight, 1.0); }
`;

const FINAL = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tHud;
  uniform vec2 res;
  uniform float exposure, saturation, contrast, vignette, ca, grain, time, fade, flash, hudAlpha;
  uniform vec3 flashColor, tint;
  varying vec2 vUv;

  // Khronos PBR Neutral: leaves brand colours alone, rolls off highlights.
  vec3 neutral(vec3 c) {
    const float start = 0.8 - 0.04;
    const float desat = 0.15;
    float x = min(c.r, min(c.g, c.b));
    float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
    c -= off;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < start) return c;
    const float d = 1.0 - start;
    float np = 1.0 - d * d / (peak + d - start);
    c *= np / peak;
    float g = 1.0 - 1.0 / (desat * (peak - np) + 1.0);
    return mix(c, vec3(np), g);
  }
  vec3 srgb(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 d = vUv - 0.5;
    // lens-style chromatic aberration: grows towards the edges
    vec2 off = d * dot(d, d) * 4.0 * ca / res;
    vec3 col = vec3(
      texture2D(tScene, vUv - off).r,
      texture2D(tScene, vUv).g,
      texture2D(tScene, vUv + off).b
    );
    col *= exposure * tint;
    col = neutral(col);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3(l), col, saturation), 0.0);
    col = srgb(col);
    col = clamp((col - 0.5) * contrast + 0.5, 0.0, 1.0);
    float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.75)));
    col *= mix(1.0 - vignette, 1.0, v);

    vec4 hud = texture2D(tHud, vUv);
    col = mix(col, hud.rgb, hud.a * hudAlpha);
    col = mix(col, flashColor, flash);
    col *= 1.0 - fade;

    // film grain (luma weighted, animated) + triangular dither against banding
    float n = hash(gl_FragCoord.xy + fract(time * 7.13) * 917.0) + hash(gl_FragCoord.yx * 1.31 + fract(time * 3.7) * 311.0) - 1.0;
    col += n * (grain * (0.35 + 0.65 * (1.0 - abs(l - 0.45) * 1.6)) + 1.0 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const POST_DEFAULTS = {
  exposure: 1,
  saturation: 1,
  contrast: 1,
  vignette: 0.3,
  ca: 1.2,          // pixels of red/blue split at the corners
  grain: 0.035,
  bloom: 0.6,
  bloomRadius: 0.55,
  bloomThreshold: 0.9,
  flash: 0,
  flashColor: [1, 1, 1],
  fade: 0,
  tint: [1, 1, 1],
  hudAlpha: 1,
};

export class Pipeline {
  constructor(renderer, W, H) {
    this.renderer = renderer;
    this.W = W;
    this.H = H;
    this.sample = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    this.accum = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.6, 0.55, 0.9);
    this.accMat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null }, weight: { value: 1 } },
      vertexShader: VERT, fragmentShader: ACCUM,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
    });
    this.finalMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.accum.texture }, tHud: { value: null }, res: { value: new THREE.Vector2(W, H) },
        exposure: { value: 1 }, saturation: { value: 1 }, contrast: { value: 1 }, vignette: { value: 0.3 },
        ca: { value: 1 }, grain: { value: 0.03 }, time: { value: 0 }, fade: { value: 0 }, flash: { value: 0 },
        flashColor: { value: new THREE.Color() }, tint: { value: new THREE.Color(1, 1, 1) }, hudAlpha: { value: 1 },
      },
      vertexShader: VERT, fragmentShader: FINAL, depthTest: false, depthWrite: false,
    });
    this.accQuad = new FullScreenQuad(this.accMat);
    this.finalQuad = new FullScreenQuad(this.finalMat);
  }

  begin() {
    const r = this.renderer;
    r.setRenderTarget(this.accum);
    r.setClearColor(0x000000, 1);
    r.clear(true, false, false);
  }

  add(scene, camera, weight) {
    const r = this.renderer;
    r.setRenderTarget(this.sample);
    r.render(scene, camera);
    this.accMat.uniforms.tex.value = this.sample.texture;
    this.accMat.uniforms.weight.value = weight;
    r.setRenderTarget(this.accum);
    r.autoClear = false;            // add on top of what is already there
    this.accQuad.render(r);
    r.autoClear = true;
  }

  finish(p, hudTexture, time) {
    const r = this.renderer;
    if (p.bloom > 0) {
      this.bloom.strength = p.bloom;
      this.bloom.radius = p.bloomRadius;
      this.bloom.threshold = p.bloomThreshold;
      this.bloom.render(r, null, this.accum, 0, false);
    }
    const u = this.finalMat.uniforms;
    for (const k of ['exposure', 'saturation', 'contrast', 'vignette', 'ca', 'grain', 'fade', 'flash', 'hudAlpha']) u[k].value = p[k];
    u.flashColor.value.setRGB(...p.flashColor);   // display-space RGB, mixed after the grade
    u.tint.value.setRGB(...p.tint);
    u.tHud.value = hudTexture;
    u.time.value = time;
    r.setRenderTarget(null);
    this.finalQuad.render(r);
  }
}
