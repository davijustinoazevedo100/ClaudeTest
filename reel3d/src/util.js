// Math, easing, deterministic randomness and timeline helpers.
// Everything in the reel is a pure function of time, so nothing here may
// depend on wall-clock time or Math.random.

export const TAU = Math.PI * 2;
export const BPM = 120;
export const BEAT = 60 / BPM;

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const inv = (a, b, x) => clamp((x - a) / (b - a));
export const smooth = t => t * t * (3 - 2 * t);
export const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
export const fract = x => x - Math.floor(x);
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export const E = {
  lin: t => t,
  inQuad: t => t * t,
  outQuad: t => 1 - (1 - t) * (1 - t),
  inOutQuad: t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  inCubic: t => t * t * t,
  outCubic: t => 1 - (1 - t) ** 3,
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  inQuart: t => t ** 4,
  outQuart: t => 1 - (1 - t) ** 4,
  inOutQuart: t => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2),
  inQuint: t => t ** 5,
  outQuint: t => 1 - (1 - t) ** 5,
  inOutQuint: t => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
  inExpo: t => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  outExpo: t => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  inOutExpo: t => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2),
  inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  outSine: t => Math.sin((t * Math.PI) / 2),
  outBack: (t, s = 1.70158) => (t <= 0 ? 0 : 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2),
  inBack: (t, s = 1.70158) => (s + 1) * t ** 3 - s * t * t,
  inOutBack: (t, s = 1.70158 * 1.525) =>
    t < 0.5 ? ((2 * t) ** 2 * ((s + 1) * 2 * t - s)) / 2 : ((2 * t - 2) ** 2 * ((s + 1) * (t * 2 - 2) + s) + 2) / 2,
  outElastic: t => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * TAU) / 3) + 1),
  // a damped spring that settles at 1 (overshoots like a real one)
  spring: (t, k = 6, w = 11) => (t <= 0 ? 0 : 1 - Math.exp(-k * t) * Math.cos(w * t)),
};

// Eased progress of x through [a, b].
export const ease = (fn, a, b, x) => fn(inv(a, b, x));

// A decaying impulse that starts at t0: 0 before, 1 at t0, then exp decay.
export const pulse = (t, t0, decay = 8) => (t < t0 ? 0 : Math.exp(-(t - t0) * decay));

// Damped oscillation that starts at t0 (for squash, wobble, settle).
export const wobble = (t, t0, amp = 1, decay = 8, freq = 18) =>
  t < t0 ? 0 : amp * Math.exp(-(t - t0) * decay) * Math.cos((t - t0) * freq);

// ---------------------------------------------------------------- randomness
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stateless hash in [0, 1).
export const hash = (i, s = 0) => fract(Math.sin(i * 127.1 + s * 311.7 + 0.123) * 43758.5453);

// 1D value noise in [-1, 1].
export function noise1(x, s = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return (hash(i, s) * (1 - u) + hash(i + 1, s) * u) * 2 - 1;
}

// 2D value noise in [-1, 1].
export function noise2(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(a * 157 + b * 113, s);
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  return (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * 2 - 1;
}

// Smooth camera shake from a list of impacts [{t, amp, decay}].
export function shake(t, hits, freq = 22) {
  let x = 0, y = 0, r = 0;
  for (const h of hits) {
    if (t < h.t) continue;
    const k = h.amp * Math.exp(-(t - h.t) * (h.decay ?? 7));
    if (k < 1e-4) continue;
    x += k * noise1((t - h.t) * freq, 1.3);
    y += k * noise1((t - h.t) * freq, 7.7);
    r += k * noise1((t - h.t) * freq * 0.7, 3.1);
  }
  return { x, y, r };
}

// Halton low-discrepancy sequence, used for sub-pixel jitter.
export function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}

// Decode/scramble effect for mono HUD text.
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/<>';
export function scramble(str, t, t0, per = 0.022, settle = 0.16) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ts = t0 + i * per * 0.5, tr = t0 + i * per + settle;
    if (t < ts) out += ' ';
    else if (t >= tr || str[i] === ' ') out += str[i];
    else out += GLYPHS[Math.floor(hash(i * 13 + 1, Math.floor(t * 40)) * GLYPHS.length)];
  }
  return out;
}

// ---------------------------------------------------------------- palette
// Same brand palette as the 2D reel, so the two read as one system.
export const HEX = {
  ink: 0x0b0b0f,
  paper: 0xf2ede4,
  orange: 0xff5b1f,
  blue: 0x2b2bff,
  lime: 0xc8ff2e,
};
export const CSS = {
  ink: '#0B0B0F',
  paper: '#F2EDE4',
  orange: '#FF5B1F',
  blue: '#2B2BFF',
  lime: '#C8FF2E',
};

// Smooth path through [time, value] keys: cubic Hermite with Catmull-Rom
// tangents inside and zero velocity at both ends. Used for camera moves.
export function spline(u, keys) {
  const n = keys.length;
  if (u <= keys[0][0]) return keys[0][1];
  if (u >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (u > keys[i + 1][0]) i++;
  const tangent = j => (j === 0 || j === n - 1 ? 0 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0]));
  const [t0, p0] = keys[i], [t1, p1] = keys[i + 1];
  const h = t1 - t0, s = (u - t0) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * h * tangent(i) + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * h * tangent(i + 1);
}

// A smooth bump: 0 outside [a, b], 1 in the middle.
export const bump = (x, a, b) => (x <= a || x >= b ? 0 : Math.sin(Math.PI * (x - a) / (b - a)) ** 2);

// Point i of n on a unit disk (golden-angle spiral). Moving a light through
// these across the sub-frames of one frame averages into a soft shadow.
export function diskSample(i, n) {
  if (n <= 1) return [0, 0];
  const r = Math.sqrt((i + 0.5) / n), a = i * 2.39996323;
  return [r * Math.cos(a), r * Math.sin(a)];
}
