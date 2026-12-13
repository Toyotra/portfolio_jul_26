// LDR-01 geometry + feasibility checks, shared by the offline motion planner (plan-robot.mjs).
// Units: 1 unit = 1.5 mm (same as src/scene.js). Keep these numbers in sync with scene.js.
import * as THREE from 'three';
export { THREE };
export const D2R = Math.PI / 180;
export const H = 400;           // half cube edge
export const SO = 22;           // cube-end joint stand-off along each axis from the corner
export let RJ = 2300;           // rail joints at (±RJ, h, ±RJ)
export let LINK = 4477;         // link length, joint centre to joint centre
// corner/tower index → (x, z) sign; link for tower i at level sy grabs corner TOP[i] / BOT[i].
export const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
export let TOP = [0, 2, 1, 3], BOT = [1, 3, 2, 0];
export const LINKS = [];
export function setDesign(d) {
  ({ RJ = RJ, LINK = LINK, TOP = TOP, BOT = BOT } = d);
  LINKS.length = 0;
  CORNERS.forEach(([sx, sz], i) => {
    for (const sy of [1, -1]) {
      const [cx, cz] = CORNERS[(sy > 0 ? TOP : BOT)[i]];
      LINKS.push({ sx, sy, sz, c: [cx, sy, cz], local: new THREE.Vector3(cx * (H + SO), sy * (H + SO), cz * (H + SO)) });
    }
  });
}
setDesign({});
// camera: fixed. Looks at the origin from azimuth/elevation; distance depends on the viewport.
export const CAM_AZ = 14, CAM_EL = 8, CAM_DISTS = [2400, 3500];
export const camAt = (d) => new THREE.Vector3(Math.sin(CAM_AZ * D2R) * Math.cos(CAM_EL * D2R) * d, Math.sin(CAM_EL * D2R) * d, Math.cos(CAM_AZ * D2R) * Math.cos(CAM_EL * D2R) * d);

function segDist(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
  let s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}
function minEig6(A) {
  A = A.map((r) => r.slice());
  for (let sw = 0; sw < 40; sw++) {
    let off = 0;
    for (let p = 0; p < 6; p++) for (let q = p + 1; q < 6; q++) {
      off += Math.abs(A[p][q]);
      if (Math.abs(A[p][q]) < 1e-14) continue;
      const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), c = Math.cos(th), s = Math.sin(th);
      for (let k = 0; k < 6; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < 6; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
    }
    if (off < 1e-10) break;
  }
  return Math.min(...A.map((r, i) => r[i]));
}
// Everything about one pose: carriage heights, conditioning (min singular value of the
// 8×6 Jacobian, rotation columns scaled by 1/H), link–cube and link–link clearances,
// cube-end joint angle, and whether any link blocks the face that's being read.
export function evalPose(pos, q, faceN = null, opts = {}) {
  const qi = q.clone().invert();
  const o = { reach: 1e9, hTop: -1e9, hBot: 1e9, gap: 1e9, sv: 0, clear: 1e9, ll: 1e9, jang: 0, occl: 0, h: [] };
  const seg = [], rows = [], perRail = {};
  for (const l of LINKS) {
    const Rb = l.local.clone().applyQuaternion(q), B = Rb.clone().add(pos);
    const dx = l.sx * RJ - B.x, dz = l.sz * RJ - B.z, v2 = LINK * LINK - dx * dx - dz * dz;
    o.reach = Math.min(o.reach, v2 > 0 ? Math.sqrt(v2) : -1);
    const h = B.y + l.sy * Math.sqrt(Math.max(0, v2));
    o.h.push(h);
    if (l.sy > 0) o.hTop = Math.max(o.hTop, h); else o.hBot = Math.min(o.hBot, h);
    (perRail[l.sx + ',' + l.sz] ??= []).push(h);
    const J = new THREE.Vector3(l.sx * RJ, h, l.sz * RJ), u = B.clone().sub(J).normalize(), x = Rb.clone().cross(u);
    rows.push([u.x, u.y, u.z, x.x / H, x.y / H, x.z / H]);
    seg.push([J, B]);
    const diag = new THREE.Vector3(...l.c).normalize().applyQuaternion(q);
    o.jang = Math.max(o.jang, Math.acos(Math.max(-1, Math.min(1, -diag.dot(u)))) / D2R);
    const len = J.distanceTo(B);
    for (let i = 0; i <= 48; i++) {
      const P = J.clone().lerp(B, (i / 48) * (1 - 45 / len)).sub(pos).applyQuaternion(qi);
      o.clear = Math.min(o.clear, Math.max(Math.abs(P.x), Math.abs(P.y), Math.abs(P.z)) - H);
    }
  }
  for (const v of Object.values(perRail)) o.gap = Math.min(o.gap, Math.abs(v[0] - v[1]));
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) o.ll = Math.min(o.ll, segDist(seg[i][0], seg[i][1], seg[j][0], seg[j][1]));
  const N = Array.from({ length: 6 }, (_, a) => Array.from({ length: 6 }, (_, b) => rows.reduce((s, r) => s + r[a] * r[b], 0)));
  o.sv = Math.sqrt(Math.max(0, minEig6(N)));
  if (faceN && (opts.always || feasible(o))) {
    // does any link pass between the camera and the face being read?
    const n = new THREE.Vector3(...faceN).applyQuaternion(q), C = pos.clone().addScaledVector(n, H);
    const ax = [0, 1, 2].filter((k) => Math.abs(faceN[k]) < 0.5);
    for (const d of CAM_DISTS) {
      const cam = camAt(d);
      for (const [J, B] of seg) for (let i = 0; i <= 60; i++) {
        const P = J.clone().lerp(B, i / 60), dir = P.clone().sub(cam), den = dir.dot(n);
        if (den >= -1e-9) continue;
        const t = C.clone().sub(cam).dot(n) / den;
        if (t <= 1 + 1e-6) continue;                     // P is not in front of the face plane
        const hit = cam.clone().addScaledVector(dir, t).sub(pos).applyQuaternion(qi);
        if (ax.every((k) => Math.abs(hit.getComponent(k)) < H * 1.02)) { o.occl++; break; }
      }
    }
  }
  return o;
}
// hard limits with margins (what the planner is allowed to use)
export const LIMITS = { reach: 550, clear: 18, ll: 32, jang: 140, gap: 500, sv: 0.3 }; // ll/clear: link rods are r=10
export const feasible = (o) => o.reach >= LIMITS.reach && o.clear >= LIMITS.clear && o.ll >= LIMITS.ll && o.jang <= LIMITS.jang && o.gap >= LIMITS.gap && o.sv >= LIMITS.sv;
