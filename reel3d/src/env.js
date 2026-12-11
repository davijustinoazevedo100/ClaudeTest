// Image-based lighting, built procedurally: no HDRI files.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function roomEnv(pmrem) {
  return pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
}

// A dark gradient dome with emissive softboxes. Chrome and clearcoat surfaces
// pick the boxes up as crisp coloured reflections.
export function softboxEnv(pmrem, { top = 0x16161d, bottom = 0x040405, boxes = [] } = {}) {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top, bottom; varying vec3 vP; void main(){ float h = normalize(vP).y * 0.5 + 0.5; gl_FragColor = vec4(mix(bottom, top, smoothstep(0.2, 0.9, h)), 1.0); }',
    }),
  );
  scene.add(dome);
  for (const b of boxes) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(b.w, b.h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).multiplyScalar(b.intensity ?? 4), side: THREE.DoubleSide }),
    );
    m.position.set(...b.pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  }
  const tex = pmrem.fromScene(scene, 0.015).texture;
  scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  return tex;
}
