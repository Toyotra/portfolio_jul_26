// Sparks, rubble, flashes and wingtip trails. Everything is a fixed pool that gets reused, so a long
// session never allocates more, and nothing is drawn when nothing is happening.
import * as THREE from 'three';

const SPARKS = 420, CHUNKS = 90, TRAIL = 36;

export function createEffects() {
  const group = new THREE.Group(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), c = new THREE.Color();
  const rnd = () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();

  const geo = new THREE.BufferGeometry(), pos = new Float32Array(SPARKS * 3), col = new Float32Array(SPARKS * 3), size = new Float32Array(SPARKS);
  for (const [n, a, k] of [['position', pos, 3], ['color', col, 3], ['size', size, 1]]) geo.setAttribute(n, new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage));
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec3 color; attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = min(size * 1500. / max(-mv.z, 1.), 90.); }',
    fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * pow(max(0., 1. - d), 2.), 1.); }',
  }));
  points.frustumCulled = false;
  const sparks = Array.from({ length: SPARKS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), s: 0, d: 1 }));
  const chunkMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8a8398, roughness: 0.95 }), CHUNKS);
  chunkMesh.frustumCulled = false;
  const chunks = Array.from({ length: CHUNKS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), axis: rnd(), rate: 0, s: 0 }));
  group.add(points, chunkMesh);
  let si = 0, ci = 0, busy = true;

  function spark(p, dir, speed, color, s, life) { const k = sparks[si = (si + 1) % SPARKS]; k.p.copy(p); k.v.copy(dir).multiplyScalar(speed); k.c.set(color); k.s = s; k.life = k.d = life; }

  // two fading ribbons of light off the wingtips
  const trails = [-1, 1].map((side) => {
    const g = new THREE.BufferGeometry(), a = new Float32Array(TRAIL * 3), b = new Float32Array(TRAIL * 3);
    g.setAttribute('position', new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(b, 3).setUsage(THREE.DynamicDrawUsage));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    line.frustumCulled = false; group.add(line);
    return { side, line, a, b, pts: Array.from({ length: TRAIL }, () => new THREE.Vector3()), fresh: true };
  });

  return {
    group,
    hit(p, color, few) { for (let i = 0; i < (few ? 5 : 12); i++) spark(p, rnd(), 9000 + Math.random() * 16000, i % 3 ? color : 0xffffff, 500 + Math.random() * 500, 0.25 + Math.random() * 0.3); },
    explode(p, radius, color, few) {
      for (let i = 0; i < (few ? 26 : 70); i++) spark(p, rnd(), radius * (0.8 + Math.random() * 3.4), i % 4 ? color : 0xfff2dd, radius * (0.07 + Math.random() * 0.12), 0.5 + Math.random() * 0.9);
      for (let i = 0; i < 4; i++) spark(p, rnd(), radius * 0.2, i % 2 ? 0xffffff : color, radius * (1.2 + i * 0.5), 0.22 + i * 0.07); // the flash
      for (let i = 0; i < (few ? 8 : 18); i++) { const k = chunks[ci = (ci + 1) % CHUNKS], d = rnd(); k.p.copy(p).addScaledVector(d, radius * 0.5); k.v.copy(d).multiplyScalar(radius * (0.5 + Math.random() * 1.5)); k.s = radius * (0.08 + Math.random() * 0.2); k.rate = 1 + Math.random() * 5; k.life = 1.6 + Math.random() * 1.4; }
    },
    resetTrails() { for (const t of trails) t.fresh = true; },
    update(ship, jetQ, dt, t, vis, eye) {
      let live = 0;
      sparks.forEach((k, i) => {
        if (k.life > 0) { live++; k.life -= dt; k.p.addScaledVector(k.v, dt); k.v.multiplyScalar(Math.exp(-dt * 1.6)); }
        const f = Math.max(0, k.life / k.d) * vis;
        v.copy(k.p).sub(ship.pos).toArray(pos, i * 3); c.copy(k.c).multiplyScalar(f * 1.6).toArray(col, i * 3); size[i] = f > 0 ? k.s * (0.4 + 0.6 * f) : 0;
      });
      let rubble = 0;
      chunks.forEach((k, i) => {
        if (k.life > 0) { rubble++; k.life -= dt; k.p.addScaledVector(k.v, dt); }
        // pieces heading for the camera shrink away before they can fill the view
        const s = k.life > 0 ? k.s * Math.min(1, k.life / 0.6) * vis * THREE.MathUtils.smoothstep(v.copy(k.p).sub(ship.pos).distanceTo(eye), 22000, 48000) : 0;
        chunkMesh.setMatrixAt(i, m4.compose(v.copy(k.p).sub(ship.pos), q.setFromAxisAngle(k.axis, t * k.rate), sc.setScalar(s)));
      });
      if (live || rubble || busy) { for (const n of ['position', 'color', 'size']) geo.attributes[n].needsUpdate = true; chunkMesh.instanceMatrix.needsUpdate = true; }
      busy = live + rubble > 0; points.visible = live > 0; chunkMesh.visible = rubble > 0;

      const bright = Math.min(1, Math.max(0, (ship.speed - 25000) / 60000)) * (ship.boosting ? 1.3 : 0.5) * vis;
      for (const tr of trails) {
        tr.line.visible = bright > 0.02;
        v.set(tr.side * 8900, 15, 6300).applyQuaternion(jetQ).add(ship.pos);
        if (tr.fresh) { tr.pts.forEach((p) => p.copy(v)); tr.fresh = false; }
        tr.pts.pop(); tr.pts.unshift(v.clone());
        tr.pts.forEach((p, i) => { const f = bright * (1 - i / TRAIL) ** 2; v.copy(p).sub(ship.pos).toArray(tr.a, i * 3); tr.b.set([f * 0.45, f * 1.1, f * 1.3], i * 3); });
        tr.line.geometry.attributes.position.needsUpdate = tr.line.geometry.attributes.color.needsUpdate = true;
      }
    },
  };
}
