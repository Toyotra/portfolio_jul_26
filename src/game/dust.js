// Dust you really fly past. Every speck has a fixed place in space, in a box that repeats around the ship,
// so turning swings the view across it and stopping leaves it hanging still. Each speck is drawn as a short
// line along the ship's actual path, the way something whipping past smears. All of it is worked out on the GPU.
import * as THREE from 'three';

const BOX = 170000;

export function createDust(count) {
  const pos = new Float32Array(count * 6), col = new Float32Array(count * 6), end = new Float32Array(count * 2);
  const tints = [[0.75, 0.9, 1.2], [0.75, 0.9, 1.2], [0.45, 1.05, 1.2], [1.2, 0.6, 0.95], [1.2, 0.85, 0.5]];
  for (let i = 0; i < count; i++) {
    const p = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX], b = 0.35 + Math.random() * 0.75, c = tints[(Math.random() * tints.length) | 0].map((v) => v * b);
    pos.set([...p, ...p], i * 6); col.set([...c, ...c], i * 6); end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const u = { ship: { value: new THREE.Vector3() }, smear: { value: new THREE.Vector3() }, vis: { value: 0 } };
  const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 color; attribute float end; uniform vec3 ship, smear; uniform float vis; varying vec3 vC;
      void main(){
        vec3 p = mod(position - ship + ${BOX / 2}., ${BOX}.) - ${BOX / 2}.;       // its place relative to the ship
        float edge = 1. - smoothstep(${(BOX * 0.36).toFixed(1)}, ${(BOX * 0.49).toFixed(1)}, max(abs(p.x), max(abs(p.y), abs(p.z)))); // fades in and out, never pops
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        float near = smoothstep(2500., 9000., -mv.z);
        vC = color * edge * near * vis * (1. - end * .85);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + smear * end, 1.);
      }`,
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
  }));
  lines.frustumCulled = false;
  const wrap = (v) => v - BOX * Math.floor(v / BOX), least = new THREE.Vector3();
  return {
    lines,
    update(ship, vis) {
      u.ship.value.set(wrap(ship.pos.x), wrap(ship.pos.y), wrap(ship.pos.z)); // wrapped here, where numbers are precise
      u.smear.value.copy(ship.vel).multiplyScalar(0.022);
      if (u.smear.value.length() < 160) u.smear.value.copy(least.copy(ship.fwd).multiplyScalar(160)); // at rest: a speck
      u.vis.value = vis;
    },
  };
}
