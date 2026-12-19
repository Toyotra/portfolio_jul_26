// Rocks. Ordinary ones are a few shapes drawn many times over (instanced) in a block of space that wraps
// around the ship, so there's always a field to fly through. The ones holding an entry are their own
// meshes, with light leaking out of cracks. All positions are world units; draw() places them relative to the ship.
import * as THREE from 'three';

const BOX = 900000, HALF = BOX / 2, SHAPES = 4;
const { smoothstep, clamp } = THREE.MathUtils;
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function rockGeometry(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, r = rng(seed), v = new THREE.Vector3();
  const lumps = Array.from({ length: 9 }, () => ({ d: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), a: (r() - 0.42) * 0.42, w: 2 + r() * 5 }));
  const squash = new THREE.Vector3(0.85 + r() * 0.3, 0.75 + r() * 0.3, 0.85 + r() * 0.35);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let h = 1;
    for (const l of lumps) h += l.a * Math.exp(-(1 - v.dot(l.d)) * l.w);
    h += 0.035 * Math.sin(v.x * 11 + seed) * Math.sin(v.y * 13) * Math.sin(v.z * 12 + seed);
    v.multiplyScalar(h).multiply(squash); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); // unshared corners, so this gives clean facets
  return g;
}
function rockTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), r = rng(77);
  g.fillStyle = '#b9b4b8'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const k = 120 + r() * 120; g.fillStyle = `rgba(${k},${k - 6},${k + 4},.35)`; g.fillRect(r() * 256, r() * 256, 1 + r() * 5, 1 + r() * 4); }
  for (let i = 0; i < 26; i++) {
    const x = r() * 256, y = r() * 256, s = 4 + r() * 15;
    g.fillStyle = 'rgba(40,36,52,.42)'; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,250,245,.4)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x + 1, y + 1, s, 0.2, 2.4); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// the jet's comic rim, for rocks
const rimMaterial = (color, px) => new THREE.ShaderMaterial({
  side: THREE.BackSide, uniforms: { c: { value: new THREE.Color(color) } },
  vertexShader: `void main(){ vec4 p = vec4(position, 1.);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; vec3 o = (instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
    #else
      vec3 o = vec3(0.);
    #endif
    vec4 mv = modelViewMatrix * p, mo = modelViewMatrix * vec4(o, 1.);
    mv.xyz += normalize(mv.xyz - mo.xyz) * min(-mv.z * ${px}, 900.); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c, 1.); }',
});
function crackedMaterial(map, color) {
  const u = { glow: { value: new THREE.Color(color) }, heat: { value: 0 }, time: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({ map, color: 0x6f6a80, roughness: 0.95, metalness: 0.05 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRock;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRock; uniform vec3 glow; uniform float heat, time;
      float rh(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float rn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float n = rn(vRock * 2.6 + 20.) * .7 + rn(vRock * 6. + 40.) * .3, e = abs(n - .5), w = .018 + heat * .05;
        float line = smoothstep(w, w * .25, e) + smoothstep(w * 4., 0., e) * .22;
        totalEmissiveRadiance += glow * line * (1.1 + .35 * sin(time * 2.2 + vRock.y * 3.) + heat * .9); }`);
  };
  m.userData.u = u;
  return m;
}

export function createAsteroids(registry, { count, color }) {
  const group = new THREE.Group(), map = rockTexture(), r = rng(4242);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const spinner = () => ({ axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), rate: (r() - 0.5) * 0.5, ph: r() * 6 });

  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.96, metalness: 0.04 }), rim = rimMaterial(0x3d2f86, '.0026');
  const per = Math.ceil(count / SHAPES), shapes = Array.from({ length: SHAPES }, (_, i) => {
    const g = rockGeometry(i * 91 + 7, 4), body = new THREE.InstancedMesh(g, mat, per), shell = new THREE.InstancedMesh(g, rim, per);
    shell.instanceMatrix = body.instanceMatrix; // same rocks, one set of numbers
    body.frustumCulled = shell.frustumCulled = false; group.add(body, shell);
    return body;
  });
  const tint = new THREE.Color(), rocks = [];
  for (let i = 0; i < per * SHAPES; i++) {
    const big = r() < 0.12, radius = big ? 11000 + r() * 9000 : 2600 + r() ** 2 * 7000;
    const rock = { base: new THREE.Vector3(r() * BOX, (r() - 0.5) * 300000, r() * BOX), pos: new THREE.Vector3(), radius, hp: big ? 3 : 2, max: big ? 3 : 2, alive: true, size: 0, hit: 0, ...spinner(), mesh: shapes[i % SHAPES], slot: Math.floor(i / SHAPES) };
    tint.setHSL(0.68 + r() * 0.16, 0.1 + r() * 0.14, 0.42 + r() * 0.22); rock.mesh.setColorAt(rock.slot, tint);
    rocks.push(rock);
  }

  const specials = registry.entries.map((entry, i) => {
    const mtl = crackedMaterial(map, color[entry.kind]), g = rockGeometry(i * 53 + 300, 8);
    const mesh = new THREE.Mesh(g, mtl); mesh.add(new THREE.Mesh(g, rimMaterial(color[entry.kind], '.0034')));
    group.add(mesh);
    return { entry, pos: new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z), radius: entry.radius, hp: 4, max: 4, alive: entry.status === 'hidden', size: 1, hit: 0, ...spinner(), mesh, mtl };
  });

  const wrap = (v) => v - BOX * Math.floor((v + HALF) / BOX);
  return {
    group, rocks, specials,
    restore() { for (const s of specials) { s.alive = s.entry.status === 'hidden'; s.hp = s.max; } },
    update(ship, dt, t, vis) {
      for (const k of rocks) {
        const dx = wrap(k.base.x - ship.pos.x), dz = wrap(k.base.z - ship.pos.z), far = Math.hypot(dx, dz);
        if (far > HALF * 0.98) { k.alive = true; k.hp = k.max; } // comes back once it's out of sight
        k.pos.set(ship.pos.x + dx, k.base.y + 300000 * Math.round((ship.pos.y - k.base.y) / 300000), ship.pos.z + dz);
        k.size = smoothstep(-far, -HALF * 0.98, -HALF * 0.72);
        for (const s of specials) if (s.pos.distanceToSquared(k.pos) < (s.radius + k.radius + 14000) ** 2) k.size = 0; // keep the special ones clear
        k.hit *= Math.exp(-dt * 8);
        if (!k.alive || k.size * vis < 0.01) { k.mesh.setMatrixAt(k.slot, zero); continue; }
        q.setFromAxisAngle(k.axis, k.ph + t * k.rate); p.copy(k.pos).sub(ship.pos);
        k.mesh.setMatrixAt(k.slot, m4.compose(p, q, sc.setScalar(k.radius * k.size * vis * (1 - k.hit * 0.08))));
      }
      for (const b of shapes) b.instanceMatrix.needsUpdate = true;
      for (const s of specials) {
        s.hit *= Math.exp(-dt * 6);
        s.mesh.visible = s.alive && vis > 0.01;
        if (!s.mesh.visible) continue;
        s.mesh.position.copy(s.pos).sub(ship.pos); s.mesh.scale.setScalar(s.radius * vis * (1 - s.hit * 0.06));
        s.mesh.quaternion.setFromAxisAngle(s.axis, s.ph + t * s.rate * 0.6);
        const u = s.mtl.userData.u; u.time.value = t; u.heat.value = clamp(1 - s.hp / s.max, 0, 1) * 0.8 + s.hit;
      }
    },
    // everything that can be hit or bumped into right now
    *solid() { for (const s of specials) if (s.alive) yield s; for (const k of rocks) if (k.alive && k.size > 0.35) yield k; },
  };
}
