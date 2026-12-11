// The HUD: drawn on a 2D canvas every frame and composited after the grade,
// so it stays crisp. Same chrome as the 2D reel, plus 3D-only instruments:
// a live camera readout and an orientation gizmo.
import * as THREE from 'three';
import { E, inv, scramble, TAU, BPM, CSS, clamp } from './util.js';

export const F = {
  mono: '"JetBrains Mono", monospace',
  serif: '"Instrument Serif", Georgia, serif',
  sans: '"ReelSans", "Inter", sans-serif',
};

const RGB = {
  paper: [242, 237, 228],
  ink: [11, 11, 15],
  orange: [255, 91, 31],
  blue: [43, 43, 255],
  lime: [200, 255, 46],
};
export const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class HUD {
  constructor(W, H, { fps, dur, scenes }) {
    this.W = W;
    this.H = H;
    this.fps = fps;
    this.dur = dur;
    this.scenes = scenes;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;   // composited in display space
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this._v = new THREE.Vector3();
  }

  font(f, ls = 0) {
    this.g.font = f;
    this.g.letterSpacing = ls + 'px';
  }

  text(str, x, y, align = 'left') {
    const g = this.g;
    g.textAlign = align;
    g.fillText(str, x, y);
    return g.measureText(str).width;
  }

  timecode(t) {
    const f = Math.round(t * this.fps), s = Math.floor(f / this.fps), ff = f % this.fps;
    return `00:00:${String(s).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
  }

  // world → canvas pixels for the active camera
  project(v, camera) {
    const p = this._v.copy(v).project(camera);
    return { x: (p.x * 0.5 + 0.5) * this.W, y: (-p.y * 0.5 + 0.5) * this.H, behind: p.z > 1 };
  }

  draw(t, scene) {
    const { g, W, H } = this;
    g.clearRect(0, 0, W, H);
    const theme = scene.hudTheme ? scene.hudTheme(t) : 'paper';
    const c = RGB[theme];
    const accent = RGB.orange;
    const alpha = scene.hudAlpha ? scene.hudAlpha(t) : 1;
    if (alpha > 0) {
      g.save();
      g.globalAlpha = alpha;
      this.chrome(t, c, accent, scene);
      g.restore();
    }
    if (scene.drawHUD) {
      g.save();
      scene.drawHUD(this, t, { c, accent, RGB });
      g.restore();
    }
    this.texture.needsUpdate = true;
  }

  chrome(t, c, accent, scene) {
    const { g, W, H } = this;
    const m = 56, ap = inv(0.05, 0.5, t);
    g.strokeStyle = g.fillStyle = rgba(c);
    g.textBaseline = 'middle';

    // corner brackets
    const L = 26 * E.outExpo(ap);
    g.lineWidth = 2;
    g.lineCap = 'square';
    g.beginPath();
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
      g.moveTo(x + sx * L, y); g.lineTo(x, y); g.lineTo(x, y + sy * L);
    }
    g.stroke();

    // top left
    this.font(`700 15px ${F.mono}`, 2.4);
    const w1 = this.text(scramble('CLAUDE', t, 0.1, 0.03, 0.12), m + 40, m + 1);
    this.font(`400 15px ${F.mono}`, 2.4);
    const w2 = this.text(scramble(' / MOTION REEL 3D', t, 0.2, 0.015, 0.12), m + 40 + w1, m + 1);
    const tlEnd = m + 40 + w1 + w2;

    // top right: rec + timecode
    const tc = this.timecode(t);
    g.globalAlpha *= inv(0.2, 0.4, t);
    this.font(`400 15px ${F.mono}`, 2.4);
    const tcw = g.measureText('00:00:00:00').width, tcx = W - m - 40 - tcw;
    this.text(tc, tcx, m + 1);
    const rw = g.measureText('REC').width;
    this.text('REC', tcx - 26 - rw, m + 1);
    if (Math.floor(t * 2) % 2 === 0) {
      g.fillStyle = rgba(accent);
      g.beginPath(); g.arc(tcx - 26 - rw - 14, m + 1, 5, 0, TAU); g.fill();
      g.fillStyle = rgba(c);
    }
    g.globalAlpha = 1;

    // timeline with a tick per scene
    const x0 = tlEnd + 34, x1 = tcx - 26 - rw - 40, tlw = (x1 - x0) * E.outExpo(inv(0.15, 0.8, t));
    g.globalAlpha = 0.25; g.fillRect(x0, m, tlw, 2); g.globalAlpha = 1;
    g.fillRect(x0, m, Math.min(tlw, (x1 - x0) * t / this.dur), 2);
    for (const s of this.scenes) {
      const x = x0 + (x1 - x0) * s.t0 / this.dur;
      if (x - x0 <= tlw) g.fillRect(x - 1, m - (t >= s.t0 ? 6 : 4), 2, t >= s.t0 ? 14 : 10);
    }

    // bottom left: scene index, rolling in and out
    g.save();
    g.beginPath(); g.rect(m + 30, H - m - 16, 700, 34); g.clip();
    this.scenes.forEach((s, k) => {
      const next = this.scenes[k + 1];
      const pin = E.outExpo(inv(s.t0, s.t0 + 0.4, t)), pout = next ? E.outExpo(inv(next.t0, next.t0 + 0.4, t)) : 0;
      if (pin <= 0 || pout >= 1) return;
      const y = H - m + 1 + (1 - pin) * 30 - pout * 30;
      this.font(`700 15px ${F.mono}`, 2.4);
      const nw = this.text(s.id + '  ', m + 40, y);
      this.font(`400 15px ${F.mono}`, 2.4);
      this.text('—  ' + s.name, m + 40 + nw, y);
    });
    g.restore();

    // bottom right: metronome
    const bt = Math.floor(t * BPM / 60) % 4, sq = 11, gap = 7;
    let bx = W - m - 40 - (4 * sq + 3 * gap);
    this.font(`400 15px ${F.mono}`, 2.4);
    g.globalAlpha = inv(0.25, 0.45, t);
    this.text('120 BPM  ·  60 FPS', bx - 24, H - m + 1, 'right');
    for (let k = 0; k < 4; k++) {
      g.lineWidth = 1.5;
      if (k === bt) g.fillRect(bx, H - m + 1 - sq / 2, sq, sq);
      else g.strokeRect(bx + 0.75, H - m + 1 - sq / 2 + 0.75, sq - 1.5, sq - 1.5);
      bx += sq + gap;
    }
    g.globalAlpha = 1;

    // 3D instruments: camera readout + orientation gizmo (right edge)
    if (scene.camera && (!scene.instruments || scene.instruments(t))) this.instruments(t, c, scene.camera);
  }

  instruments(t, c, cam) {
    const { g, W, H } = this;
    const a = inv(0.3, 0.6, t);
    if (a <= 0) return;
    g.save();
    g.globalAlpha *= a;
    const m = 56, x = W - m - 40, y = H - m - 46;
    const p = cam.position;
    const f = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2).padStart(5, '0');
    this.font(`400 12px ${F.mono}`, 1.8);
    g.globalAlpha *= 0.75;
    this.text(`CAM  FOV ${cam.fov.toFixed(0)}°   X ${f(p.x)}   Y ${f(p.y)}   Z ${f(p.z)}`, x, y, 'right');
    g.globalAlpha /= 0.75;

    // gizmo: world axes as the camera sees them
    const cx = W - m - 70, cy = H - m - 120, R = 30;
    const q = cam.quaternion.clone().invert();
    const axes = [
      { v: new THREE.Vector3(1, 0, 0), col: RGB.orange, l: 'X' },
      { v: new THREE.Vector3(0, 1, 0), col: RGB.lime, l: 'Y' },
      { v: new THREE.Vector3(0, 0, 1), col: [120, 120, 255], l: 'Z' },
    ].map(o => ({ ...o, s: o.v.applyQuaternion(q) })).sort((a, b) => a.s.z - b.s.z);
    g.lineWidth = 1;
    g.strokeStyle = rgba(c, 0.35);
    g.beginPath(); g.arc(cx, cy, R + 12, 0, TAU); g.stroke();
    for (const o of axes) {
      const ex = cx + o.s.x * R, ey = cy - o.s.y * R;
      g.strokeStyle = g.fillStyle = rgba(o.col, 0.55 + 0.45 * clamp(o.s.z * 0.5 + 0.5));
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
      g.beginPath(); g.arc(ex, ey, 3, 0, TAU); g.fill();
      this.font(`700 11px ${F.mono}`, 0);
      g.textAlign = 'center';
      g.fillText(o.l, cx + o.s.x * (R + 11), cy - o.s.y * (R + 11));
    }
    g.restore();
  }

  // A tracked callout: dot on a 3D anchor, an elbow line, mono label.
  callout(t, t0, t1, anchor, camera, dx, dy, label, c, sub) {
    const a = inv(t0, t0 + 0.1, t) * (1 - inv(t1, t1 + 0.12, t));
    if (a <= 0) return;
    const p = this.project(anchor, camera);
    if (p.behind) return;
    const { g } = this;
    const pl = E.outExpo(inv(t0, t0 + 0.35, t));
    // flip the elbow if the label would leave the safe area
    this.font(`500 14px ${F.mono}`, 1.8);
    const tw = g.measureText(label).width + 70;
    if (p.x + dx + (dx >= 0 ? tw : -tw) > this.W - 110 || p.x + dx + (dx >= 0 ? tw : -tw) < 110) dx = -dx;
    if (p.y + dy < 120 || p.y + dy > this.H - 130) dy = -dy;
    g.save();
    g.globalAlpha *= a;
    g.strokeStyle = g.fillStyle = rgba(c);
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(p.x, p.y, 4.5 * E.outBack(inv(t0, t0 + 0.15, t), 3), 0, TAU); g.fill();
    g.beginPath(); g.arc(p.x, p.y, 10 + 6 * (1 - pl), 0, TAU); g.globalAlpha *= 0.5; g.stroke(); g.globalAlpha /= 0.5;
    const ex = p.x + dx * pl, ey = p.y + dy * pl, hx = ex + Math.sign(dx) * 60 * pl;
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(ex, ey); g.lineTo(hx, ey); g.stroke();
    this.font(`500 14px ${F.mono}`, 1.8);
    g.textBaseline = 'bottom';
    const align = dx < 0 ? 'right' : 'left';
    this.text(scramble(label, t, t0 + 0.1, 0.02, 0.1), hx + Math.sign(dx) * 4, ey - 6, align);
    if (sub) {
      g.textBaseline = 'top';
      g.globalAlpha *= 0.6;
      this.font(`400 12px ${F.mono}`, 1.4);
      this.text(scramble(sub, t, t0 + 0.18, 0.015, 0.1), hx + Math.sign(dx) * 4, ey + 6, align);
    }
    g.restore();
  }
}
