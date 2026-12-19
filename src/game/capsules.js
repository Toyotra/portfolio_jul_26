// What's inside a special asteroid: a small hologram that stays at that spot for good.
import * as THREE from 'three';

export const REACH = 78000; // how close counts as "next to it"

export function createCapsules(registry, color) {
  const group = new THREE.Group(), core = new THREE.OctahedronGeometry(1500, 0), cage = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(3300, 0)), ringG = new THREE.TorusGeometry(4300, 60, 6, 48);
  const list = registry.entries.map((entry) => {
    const c = new THREE.Color(color[entry.kind]), g = new THREE.Group();
    const glow = (k, o) => new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(k), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    const a = new THREE.Mesh(core, glow(1.5, 0.95)), b = new THREE.LineSegments(cage, new THREE.LineBasicMaterial({ color: c.clone().multiplyScalar(1.3), transparent: true, opacity: 0.85 })), r1 = new THREE.Mesh(ringG, glow(1.2, 0.8)), r2 = new THREE.Mesh(ringG, glow(0.8, 0.5));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(240, 240, 60000, 8, 1, true), glow(0.5, 0.22)); // easy to spot from far off
    g.add(a, b, r1, r2, beam); group.add(g);
    return { entry, g, a, b, r1, r2, pos: new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z), grow: entry.status === 'hidden' ? 0 : 1 };
  });
  return {
    group, list,
    update(ship, dt, t, vis) {
      for (const k of list) {
        const on = k.entry.status !== 'hidden';
        k.grow = on ? Math.min(1, k.grow + dt / 0.9) : 0;
        k.g.visible = on && vis > 0.01;
        if (!k.g.visible) continue;
        const e = 1 - (1 - k.grow) ** 3, seen = k.entry.status === 'discovered';
        k.g.position.copy(k.pos).sub(ship.pos); k.g.position.y += Math.sin(t * 1.1 + k.pos.x) * 500;
        k.g.scale.setScalar(Math.max(0.001, e * vis));
        k.a.rotation.y = t * 1.4; k.b.rotation.set(t * 0.3, -t * 0.5, 0); k.r1.rotation.set(t * 0.8, 0.3, 0); k.r2.rotation.set(0.6, t * 0.7, 0);
        k.a.material.opacity = (seen ? 0.45 : 0.95) * (0.85 + 0.15 * Math.sin(t * 4));
      }
    },
    nearest(ship) {
      let best = null, d = REACH;
      for (const k of list) { if (k.entry.status === 'hidden' || k.grow < 0.5) continue; const x = k.pos.distanceTo(ship.pos); if (x < d) { d = x; best = k; } }
      return best;
    },
  };
}
