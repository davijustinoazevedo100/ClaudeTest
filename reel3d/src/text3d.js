// Extruded 3D type: one mesh per letter, laid out with the font's own kerning
// (three.js only knows advance widths, so the converter baked the pairs in).
import * as THREE from 'three';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export async function loadFont(url) {
  const json = await (await fetch(url)).json();
  const font = new Font(json);
  font.kerning = json.kerning || {};
  font.res = json.resolution;
  font.capHeight = json.capHeight / json.resolution;   // in em
  return font;
}

const cache = new Map();

// Geometry for one glyph, re-centred so its pivot sits on the baseline at the
// glyph's horizontal centre and in the middle of its depth.
export function glyphGeometry(font, ch, o) {
  const key = [ch, o.size, o.depth, o.bevel, o.curveSegments].join('|');
  if (cache.has(key)) return cache.get(key);
  let geo = new TextGeometry(ch, {
    font,
    size: o.size,
    depth: o.depth,
    curveSegments: o.curveSegments ?? 10,
    bevelEnabled: o.bevel > 0,
    bevelThickness: o.bevel,
    bevelSize: o.bevel * 0.8,
    bevelSegments: o.bevelSegments ?? 4,
  });
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const cx = (bb.min.x + bb.max.x) / 2;
  geo.translate(-cx, 0, -(bb.min.z + bb.max.z) / 2);
  // smooth the curved sides but keep the crisp edge between face and side
  const groups = geo.groups.map(g => ({ ...g }));
  geo = toCreasedNormals(geo, o.crease ?? 1.0);
  geo.clearGroups();
  for (const g of groups) geo.addGroup(g.start, g.count, g.materialIndex);
  // Caps must stay perfectly flat: smoothing them with the bevel tilts the
  // normals along their long triangles and makes the faces look inflated.
  const nrm = geo.attributes.normal, pos = geo.attributes.position;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const g of groups.filter(g => g.materialIndex === 0)) {
    for (let v = g.start; v < g.start + g.count; v += 3) {
      a.fromBufferAttribute(pos, v); b.fromBufferAttribute(pos, v + 1); c.fromBufferAttribute(pos, v + 2);
      const z = Math.sign(c.sub(b).cross(a.sub(b)).z) || 1;
      for (let k = 0; k < 3; k++) nrm.setXYZ(v + k, 0, 0, z);
    }
  }
  geo.computeBoundingBox();
  const res = { geo, cx, width: bb.max.x - bb.min.x };
  cache.set(key, res);
  return res;
}

// Lay out a string. Returns per-letter { ch, geo, x } with x the letter's
// centre, plus the visual width. The word is centred on x = 0.
export function layoutWord(font, str, o) {
  const scale = o.size / font.res;
  const tracking = (o.tracking ?? 0) * o.size;
  const letters = [];
  let pen = 0, left = Infinity, right = -Infinity;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const glyph = font.data.glyphs[ch];
    if (!glyph) continue;
    if (i > 0) pen += (font.kerning[str[i - 1] + ch] || 0) * scale + tracking;
    if (ch !== ' ') {
      const g = glyphGeometry(font, ch, o);
      const x = pen + g.cx;
      letters.push({ ch, geo: g.geo, x, width: g.width, index: letters.length });
      left = Math.min(left, x - g.width / 2);
      right = Math.max(right, x + g.width / 2);
    }
    pen += glyph.ha * scale;
  }
  const mid = (left + right) / 2;
  for (const l of letters) l.x -= mid;
  return { letters, width: right - left, capHeight: font.capHeight * o.size };
}

// Build a word as a group of letter rigs:
//   rig (position, squash about the baseline)
//     spin (rotation about the letter's optical centre)
//       mesh
export function buildWord(font, str, o, materials) {
  const lay = layoutWord(font, str, o);
  const group = new THREE.Group();
  const rigs = lay.letters.map(l => {
    const rig = new THREE.Group();
    const spin = new THREE.Group();
    const mesh = new THREE.Mesh(l.geo, materials);
    const hc = lay.capHeight / 2;
    spin.position.y = hc;
    mesh.position.y = -hc;
    mesh.castShadow = !!o.castShadow;
    mesh.receiveShadow = !!o.receiveShadow;
    spin.add(mesh);
    rig.add(spin);
    rig.position.x = l.x;
    group.add(rig);
    return { rig, spin, mesh, x: l.x, ch: l.ch, width: l.width };
  });
  return { group, rigs, width: lay.width, capHeight: lay.capHeight };
}
