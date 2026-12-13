// Offline motion planner for LDR-01. Writes src/data/robot-paths.json.
//   node tools/plan-robot.mjs
// 1. rest pose per face: the face points at the camera (+z), any roll (the face's HTML is
//    mounted to match, so it still reads upright), small offset; best-conditioned pose
//    where no link crosses in front of the face.
// 2. probabilistic roadmap over feasible poses (orientation × position), edges where the
//    straight move is feasible all the way.
// 3. shortest path for every pair of faces, then shortcut + smoothed + re-verified.
import fs from 'fs';
import { THREE, D2R, H, evalPose, feasible, LIMITS } from './robot-kin.mjs';

let seed = 20261210;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const Z = new THREE.Vector3(0, 0, 1);
const FACES = { home: [0, 0, 1], work: [1, 0, 0], builds: [0, 0, -1], honors: [-1, 0, 0], stack: [0, 1, 0], contact: [0, -1, 0] };
const ids = Object.keys(FACES);
const pose = (q, p) => ({ q: q.clone(), p: p.clone() });
const dist = (a, b) => a.q.angleTo(b.q) * 520 + a.p.distanceTo(b.p);
const ok = (P) => feasible(evalPose(P.p, P.q));
const lerpPose = (a, b, t) => pose(a.q.clone().slerp(b.q, t), a.p.clone().lerp(b.p, t));
function segOK(a, b, stepDeg = 2.5, stepLen = 25) {
  const n = Math.max(1, Math.ceil(Math.max(a.q.angleTo(b.q) / (stepDeg * D2R), a.p.distanceTo(b.p) / stepLen)));
  for (let i = 1; i < n; i++) if (!ok(lerpPose(a, b, i / n))) return false;
  return true;
}

/* 1. rest poses */
const rest = {};
for (const id of ids) {
  const n = new THREE.Vector3(...FACES[id]);
  const base = n.z < -0.99 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI) : new THREE.Quaternion().setFromUnitVectors(n, Z);
  let best = null;
  const tryIt = (th, t) => {
    const q = new THREE.Quaternion().setFromAxisAngle(Z, th * D2R).multiply(base);
    const o = evalPose(t, q, FACES[id]);
    if (!feasible(o) || o.occl) return;
    const score = o.sv - t.length() * 0.0008;
    if (!best || score > best.score) best = { score, th, t: t.clone(), q, o };
  };
  for (let th = 0; th < 360; th += 7.5) for (let x = -150; x <= 150; x += 75) for (let y = -150; y <= 150; y += 75) for (let z = -150; z <= 150; z += 150) tryIt(th, new THREE.Vector3(x, y, z));
  const c = best;
  for (let th = c.th - 6; th <= c.th + 6; th += 1.5) for (let x = -40; x <= 40; x += 20) for (let y = -40; y <= 40; y += 20) tryIt(th, c.t.clone().add(new THREE.Vector3(x, y, 0)));
  rest[id] = pose(best.q, best.t);
  console.log(`rest ${id.padEnd(8)} roll ${best.th.toFixed(1).padStart(6)}°  offset ${best.t.toArray().map((v) => v.toFixed(0)).join(',').padEnd(14)} sv ${best.o.sv.toFixed(2)}  clear ${best.o.clear.toFixed(0)}  links ${best.o.ll.toFixed(0)}  joint ${best.o.jang.toFixed(0)}°`);
}

/* 2. roadmap */
const nodes = ids.map((id) => rest[id]);
const randQ = () => { const u1 = rnd(), u2 = rnd() * 2 * Math.PI, u3 = rnd() * 2 * Math.PI; const a = Math.sqrt(1 - u1), b = Math.sqrt(u1); return new THREE.Quaternion(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)); };
let tries = 0;
while (nodes.length < 900 && tries < 400000) {
  tries++;
  let P;
  if (rnd() < 0.35) { // near a rest pose
    const r = rest[ids[(rnd() * 6) | 0]], ax = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    P = pose(new THREE.Quaternion().setFromAxisAngle(ax, (rnd() * 70) * D2R).multiply(r.q), r.p.clone().add(new THREE.Vector3((rnd() - 0.5) * 300, (rnd() - 0.5) * 300, (rnd() - 0.5) * 300)));
  } else P = pose(randQ(), new THREE.Vector3((rnd() - 0.5) * 500, (rnd() - 0.5) * 500, (rnd() - 0.5) * 500));
  if (ok(P)) nodes.push(P);
}
console.log(`roadmap: ${nodes.length} feasible nodes from ${tries} samples (${((nodes.length / tries) * 100).toFixed(1)}% of pose space is usable)`);
const K = 16, adj = nodes.map(() => []);
nodes.forEach((a, i) => {
  const near = nodes.map((b, j) => [dist(a, b), j]).filter(([, j]) => j !== i).sort((x, y) => x[0] - y[0]).slice(0, K);
  for (const [d, j] of near) if (!adj[i].some((e) => e[0] === j) && segOK(a, nodes[j])) { adj[i].push([j, d]); adj[j].push([i, d]); }
});
console.log('edges:', adj.reduce((s, e) => s + e.length, 0) / 2);

/* 3. paths */
function dijkstra(s, t) {
  const D = new Float64Array(nodes.length).fill(Infinity), prev = new Int32Array(nodes.length).fill(-1), done = new Uint8Array(nodes.length);
  D[s] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && D[i] < best) { best = D[i]; u = i; }
    if (u < 0 || u === t) break;
    done[u] = 1;
    for (const [v, w] of adj[u]) if (D[u] + w < D[v]) { D[v] = D[u] + w; prev[v] = u; }
  }
  if (!isFinite(D[t])) return null;
  const p = []; for (let u = t; u >= 0; u = prev[u]) p.unshift(nodes[u]); return p;
}
function shortcut(p) {
  const out = [p[0]]; let i = 0;
  while (i < p.length - 1) { let j = p.length - 1; while (j > i + 1 && !segOK(p[i], p[j])) j--; out.push(p[j]); i = j; }
  return out;
}
function densify(p, stepDeg = 4, stepLen = 30) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const n = Math.max(1, Math.ceil(Math.max(p[i - 1].q.angleTo(p[i].q) / (stepDeg * D2R), p[i - 1].p.distanceTo(p[i].p) / stepLen)));
    for (let k = 1; k <= n; k++) out.push(lerpPose(p[i - 1], p[i], k / n));
  }
  return out;
}
function smooth(p, iters = 60) { // pull each interior waypoint toward its neighbours' midpoint, if that stays feasible
  for (let it = 0; it < iters; it++) for (let i = 1; i < p.length - 1; i++) {
    const m = lerpPose(p[i - 1], p[i + 1], 0.5), c = lerpPose(p[i], m, 0.5);
    if (ok(c) && segOK(p[i - 1], c, 1.5, 15) && segOK(c, p[i + 1], 1.5, 15)) p[i] = c;
  }
  return p;
}
const paths = {}; let worst = { sv: 1e9, clear: 1e9, ll: 1e9, reach: 1e9, gap: 1e9, jang: 0, hTop: -1e9, hBot: 1e9 };
for (const a of ids) for (const b of ids) {
  if (a === b || paths[`${a}>${b}`]) continue;
  const raw = dijkstra(ids.indexOf(a), ids.indexOf(b));
  if (!raw) { console.log('NO PATH', a, b); process.exitCode = 1; continue; }
  const p = smooth(densify(shortcut(raw)));
  // verify the final path finely
  let len = 0;
  for (let i = 1; i < p.length; i++) {
    len += dist(p[i - 1], p[i]);
    const n = Math.max(1, Math.ceil(Math.max(p[i - 1].q.angleTo(p[i].q) / (0.75 * D2R), p[i - 1].p.distanceTo(p[i].p) / 8)));
    for (let k = 0; k <= n; k++) {
      const o = evalPose(lerpPose(p[i - 1], p[i], k / n).p, lerpPose(p[i - 1], p[i], k / n).q);
      if (!feasible(o)) { console.log('VERIFY FAIL', a, b, i, k, o); process.exitCode = 1; }
      for (const key of ['sv', 'clear', 'll', 'reach', 'gap', 'hBot']) worst[key] = Math.min(worst[key], o[key]);
      for (const key of ['jang', 'hTop']) worst[key] = Math.max(worst[key], o[key]);
    }
  }
  const enc = p.map((P) => [...P.q.toArray(), ...P.p.toArray()].map((v) => +v.toFixed(5)));
  paths[`${a}>${b}`] = enc;
  paths[`${b}>${a}`] = enc.slice().reverse();
  console.log(`${(a + '>' + b).padEnd(16)} ${String(raw.length).padStart(2)} roadmap nodes → ${String(p.length).padStart(3)} waypoints, ${(p[0].q.angleTo(p[p.length - 1].q) / D2R).toFixed(0).padStart(3)}° net turn, path ${len.toFixed(0)}`);
}
console.log('worst along every path:', Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(k === 'sv' ? 3 : 0)])), 'limits', LIMITS);
const restOut = Object.fromEntries(ids.map((id) => [id, [...rest[id].q.toArray(), ...rest[id].p.toArray()].map((v) => +v.toFixed(6))]));
fs.writeFileSync(new URL('../src/data/robot-paths.json', import.meta.url), JSON.stringify({ generatedBy: 'tools/plan-robot.mjs', rails: { min: Math.floor(worst.hBot), max: Math.ceil(worst.hTop) }, rest: restOut, paths }));
console.log('wrote src/data/robot-paths.json');
