// Lasers: aiming (with some help), bolts, and what they hit. Each bolt checks the whole stretch it covered
// this frame, not just where it ended up, so fast bolts can't skip through a rock.
import * as THREE from 'three';
import { HORIZON } from './chase.js';

const BOLTS = 36, SPEED = 850000, LIFE = 0.36, EVERY = 0.15, ASSIST = 0.03; // ASSIST: radians of forgiveness round the crosshair
const GUNS = [new THREE.Vector3(-1600, 15, -2950), new THREE.Vector3(1600, 15, -2950)];

export function createCombat(camera, { onHit, onBreak, onShot }) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(150, 150, 7200), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5ef0ff).multiplyScalar(2.6) }), BOLTS);
  mesh.frustumCulled = false;
  const bolts = Array.from({ length: BOLTS }, () => ({ life: 0, p: new THREE.Vector3(), d: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion() }));
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), aim = new THREE.Vector3(), rel = new THREE.Vector3(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), nose = new THREE.Vector3(0, 0, -1), none = new THREE.Matrix4().makeScale(0, 0, 0);
  let next = 0, wait = 0, gun = 0;
  const c = {
    mesh, target: null,
    clear() { for (const b of bolts) b.life = 0; wait = 0; },
    update(dt, ship, jetQ, rocks, input) {
      // where the crosshair points: the nearest rock under or right beside it, or else far away in that direction
      if (input.touch.auto) ndc.set(0, HORIZON); else ndc.set((input.px / innerWidth) * 2 - 1, 1 - (input.py / innerHeight) * 2);
      ray.setFromCamera(ndc, camera);
      const o = ray.ray.origin, d = ray.ray.direction, slack = input.touch.auto ? 0.16 : ASSIST;
      c.target = null; let best = 330000;
      const list = [...rocks.solid()];
      for (const k of list) {
        rel.copy(k.pos).sub(ship.pos).sub(o);
        const dist = rel.length(), off = rel.angleTo(d) - Math.asin(Math.min(1, k.radius / dist));
        if (off < slack && dist < best && rel.dot(d) > 0 && v.copy(k.pos).sub(ship.pos).dot(ship.fwd) > 0) { best = dist; c.target = k; }
      }
      if (c.target) aim.copy(c.target.pos).sub(ship.pos); else aim.copy(o).addScaledVector(d, 260000);

      wait -= dt;
      if (input.fire && wait <= 0) {
        wait = EVERY; gun ^= 1;
        const b = bolts[next = (next + 1) % BOLTS];
        v.copy(GUNS[gun]).applyQuaternion(jetQ);
        b.d.copy(aim).sub(v).normalize(); b.p.copy(v).add(ship.pos); b.v.copy(b.d).multiplyScalar(SPEED).add(ship.vel); b.q.setFromUnitVectors(nose, b.d); b.life = LIFE;
        onShot();
      }
      bolts.forEach((b, i) => {
        if (b.life <= 0) { mesh.setMatrixAt(i, none); return; }
        b.life -= dt;
        const len = b.v.length() * dt, dir = v.copy(b.v).normalize();
        let hit = null, near = len + 4000;
        for (const k of list) {
          if (!k.alive) continue;
          rel.copy(k.pos).sub(b.p);
          const along = rel.dot(dir), miss2 = rel.lengthSq() - along * along, r = k.radius * 1.04;
          if (miss2 > r * r) continue;
          const at = along - Math.sqrt(r * r - miss2);
          if (at > -2 * r && along > 0 && at < near) { near = Math.max(0, at); hit = k; }
        }
        if (hit) {
          b.life = 0; b.p.addScaledVector(dir, near); mesh.setMatrixAt(i, none);
          hit.hp -= 1; hit.hit = 1;
          if (hit.hp <= 0) { hit.alive = false; onBreak(hit); } else onHit(hit, b.p);
          return;
        }
        b.p.addScaledVector(dir, len);
        mesh.setMatrixAt(i, m4.compose(rel.copy(b.p).sub(ship.pos), b.q, one));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
  return c;
}

// the ship against the rocks: no damage, it just gets shouldered aside
export function bump(ship, rocks) {
  const d = new THREE.Vector3(); let hardest = 0;
  for (const k of rocks.solid()) {
    d.copy(ship.pos).sub(k.pos);
    const gap = d.length() - k.radius - 6500;
    if (gap >= 0) continue;
    d.normalize(); ship.pos.addScaledVector(d, -gap);
    const into = -ship.vel.dot(d);
    if (into > 0) { ship.vel.addScaledVector(d, into * 1.5); ship.speed *= 0.35; hardest = Math.max(hardest, into); }
  }
  return hardest;
}
