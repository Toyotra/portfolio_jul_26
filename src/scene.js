// The world: JM-01 PERIHELION, a starfighter cruising through deep space.
//
//  - Six display screens are built into the airframe: a raised display spine
//    behind the canopy, flush in both wing skins, the outer wall of the right
//    intake trunk, a belly fairing, and a block between the tail fins. Each one
//    is real HTML (see renderFaces), so it stays crisp, scrollable and clickable.
//  - "View the jet" takes the camera outside for a slow walk-around (external()).
//  - Picking a section powers the current screen down, flies the camera around
//    the jet to the next screen, and powers that one up as the camera arrives.
//  - The camera rides in the jet's own frame, so the screen you're reading
//    stays steady while the jet flies a slow coordinated turn (banked into it)
//    and the stars stream past.
//
// Two layers, back to front: WebGL (space, the jet, bloom) → CSS3D (the screens).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const D2R = Math.PI / 180;
const S = 800;                              // screen edge, world units
const FOV = 38;
const WY = -40, WT = 110;                   // wing: underside height + thickness
const C0 = new THREE.Vector3(0, 300, 0);    // middle of the jet; camera flights arc around it

const v3 = (a) => new THREE.Vector3(...a);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const glowColor = (hex, k) => new THREE.Color(hex).multiplyScalar(k); // > 1 → blooms

// where each screen sits on the jet (jet-local: nose → −Z, up → +Y, right → +X)
//   c: centre (on the surface) · n: which way it faces · u: the screen's "up" · W × H: size
//   lab: where its label sits ('below' or 'left'). The housings themselves are built in buildJet().
const SCREENS = {
  home:    { c: [0, 762, -2332],  n: [0, 0.6, -0.8], u: [0, 0.8, 0.6],     W: 1000, H: 720 },
  work:    { c: [-3900, 73, 3100], n: [0, 1, 0],      u: [0, 0, -1],       W: 1500, H: 1000 },
  builds:  { c: [3900, 73, 3100],  n: [0, 1, 0],      u: [0, 0, -1],       W: 1500, H: 1000 },
  honors:  { c: [1533, -370, -1700], n: [1, 0, 0],    u: [0, 1, 0],        W: 1500, H: 560, lab: 'left' },
  stack:   { c: [0, -643, 1250],  n: [0, -1, 0],     u: [0, 0, -1],       W: 1500, H: 1000 },
  contact: { c: [0, 860, 6493],   n: [0, 0.2, 0.98], u: [0, 0.98, -0.2],  W: 1000, H: 900 },
};
// external views of the whole jet (direction from its middle; dist ×)
const EXT = [
  { name: 'front quarter', dir: [0.55, 0.32, -0.78] },   // the default
  { name: 'starboard side', dir: [1, 0.12, -0.04] },
  { name: 'rear quarter', dir: [-0.5, 0.36, 0.8] },
  { name: 'port side', dir: [-1, 0.12, 0.04] },
  { name: 'top down', dir: [0.001, 1, 0.02], up: [-1, 0, 0], k: 1.3 },
  { name: 'underside', dir: [0.001, -1, 0.06], up: [-1, 0, 0], k: 1.3 },
];

/* ===================================================================== textures */
function canvasTex(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.redraw = () => { draw(c.getContext('2d'), w, h); t.needsUpdate = true; };
  return t;
}

// hull plating: recursive panel layout with seams, rivets and access hatches (tiles)
function panelTexture() {
  return canvasTex(1024, 1024, (g, N) => {
    g.fillStyle = '#d6dbe3'; g.fillRect(0, 0, N, N);
    const split = (x, y, w, h, d) => {
      if (d > 4 || (w < 150 && h < 150) || (d > 1 && Math.random() < 0.2)) {
        const k = 205 + Math.random() * 45;
        g.fillStyle = `rgb(${k},${k + 3},${k + 8})`; g.fillRect(x + 1, y + 1, w - 2, h - 2);
        g.strokeStyle = 'rgba(25,30,42,.8)'; g.lineWidth = 2.2; g.strokeRect(x + 0.5, y + 0.5, w, h);
        if (Math.random() < 0.55) {
          g.fillStyle = 'rgba(25,30,42,.45)';
          for (let i = 9; i < w - 5; i += 15) { g.fillRect(x + i, y + 5, 2.5, 2.5); g.fillRect(x + i, y + h - 7, 2.5, 2.5); }
        }
        if (w > 120 && h > 90 && Math.random() < 0.14) {
          const hw = w * 0.5, hh = h * 0.4, hx = x + (w - hw) / 2, hy = y + (h - hh) / 2;
          g.strokeStyle = 'rgba(25,30,42,.6)'; g.lineWidth = 1.5;
          g.beginPath(); g.roundRect(hx, hy, hw, hh, 6); g.stroke();
          g.fillStyle = 'rgba(25,30,42,.5)'; g.font = '600 9px monospace'; g.fillText('ACCESS ' + ((Math.random() * 90 + 10) | 0), hx + 6, hy + 14);
        }
        return;
      }
      const s = 0.3 + Math.random() * 0.4;
      if (w > h) { split(x, y, w * s, h, d + 1); split(x + w * s, y, w * (1 - s), h, d + 1); }
      else { split(x, y, w, h * s, d + 1); split(x, y + h * s, w, h * (1 - s), d + 1); }
    };
    split(0, 0, N, N, 0);
  }, { repeat: true });
}

// the galactic band, as a latitude (rad) for a longitude fraction u — shared by the clouds and the stars
const bandLat = (u) => -(Math.sin(u * Math.PI * 2) * 0.16 + Math.sin(u * Math.PI * 6 + 1) * 0.04) * Math.PI;
// deep-space backdrop: soft nebula clouds along the band (equirect; the stars are points, see createScene)
function nebulaTexture() {
  return canvasTex(2048, 1024, (g, W, H) => {
    g.fillStyle = '#03040b'; g.fillRect(0, 0, W, H);
    const band = (x) => H * (0.5 - bandLat(x / W) / Math.PI);
    const blob = (x, y, r, col, a) => {
      for (const ox of [-W, 0, W]) {
        const gr = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
        gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x + ox - r, y - r, r * 2, r * 2);
      }
    };
    const cols = ['120,50,230', '255,70,170', '40,170,255', '255,140,70', '70,230,220'];
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * W, y = band(x) + (Math.random() - 0.5) * H * 0.32 * Math.random() * 2;
      blob(x, y, 40 + Math.random() * 220, cols[(Math.random() * cols.length) | 0], 0.035 + Math.random() * 0.06);
    }
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 90; i++) { const x = Math.random() * W; blob(x, band(x) + (Math.random() - 0.5) * 60, 30 + Math.random() * 90, '0,0,0', 0.35); }
  });
}

// text drawn on a canvas; redrawn once the web fonts have arrived
function textTexture(w, h, draw) {
  const t = canvasTex(w, h, (g) => { g.clearRect(0, 0, w, h); draw(g, w, h); });
  Promise.all([document.fonts?.load('900 100px Archivo'), document.fonts?.load('700 60px "JetBrains Mono"')]).then(() => t.redraw(), () => {});
  return t;
}

/* ===================================================================== geometry */
// a skin through closed cross-sections (each counter-clockwise seen from +Z), UVs in world units
function loft(secs, { cap0 = true, cap1 = true, uvk = 1 / 2000 } = {}) {
  const n = secs[0].pts.length, R = n + 1, pos = [], uv = [], idx = [];
  for (const s of secs) {
    let acc = 0;
    for (let j = 0; j <= n; j++) {
      const p = s.pts[j % n];
      if (j) { const q = s.pts[j - 1]; acc += Math.hypot(p[0] - q[0], p[1] - q[1]); }
      pos.push(p[0], p[1], s.z); uv.push(acc * uvk, s.z * uvk);
    }
  }
  for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (i, front) => {
    const s = secs[i], base = pos.length / 3;
    const cx = s.pts.reduce((m, p) => m + p[0], 0) / n, cy = s.pts.reduce((m, p) => m + p[1], 0) / n;
    pos.push(cx, cy, s.z); uv.push(0, 0);
    for (let j = 0; j < n; j++) { const a = i * R + j, b = a + 1; front ? idx.push(base, b, a) : idx.push(base, a, b); }
  };
  if (cap0) cap(0, true);
  if (cap1) cap(secs.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const scaleUV = (g, k) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * k, a.getY(i) * k); return g; };
// mirror across x = 0, keeping triangles facing outward
function mirrorX(src) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.scale(-1, 1, 1);
  for (const key of Object.keys(g.attributes)) {
    const a = g.attributes[key], s = a.itemSize;
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < s; k++) {
      const t = a.array[(i + 1) * s + k]; a.array[(i + 1) * s + k] = a.array[(i + 2) * s + k]; a.array[(i + 2) * s + k] = t;
    }
  }
  return g;
}
// a box stretched from a to b
function beamGeo(a, b, w, h = w) {
  const d = b.clone().sub(a), g = new THREE.BoxGeometry(w, d.length(), h);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
}

// hull cross-sections: z, half-width at the chine, height above it, depth below it
const HULL = [
  [-8000, 20, 15, 15], [-7400, 180, 120, 110], [-6500, 420, 260, 230], [-5500, 650, 420, 330],
  [-4500, 820, 520, 400], [-3500, 1000, 560, 450], [-2500, 1200, 560, 480], [-1000, 1350, 540, 500],
  [1000, 1400, 500, 480], [3000, 1350, 450, 450], [5000, 1250, 400, 420], [6500, 1150, 360, 400], [7000, 1100, 340, 380],
];
function hullAt(z) {
  let i = 0;
  while (i < HULL.length - 2 && HULL[i + 1][0] < z) i++;
  const A = HULL[i], B = HULL[i + 1], k = clamp((z - A[0]) / (B[0] - A[0]), 0, 1);
  return { w: lerp(A[1], B[1], k), t: lerp(A[2], B[2], k), b: lerp(A[3], B[3], k) };
}
// faceted, stealthy section: chine edges left/right, flat-topped spine, keel below
const hullRing = (w, t, b) => [[w, 0], [w * 0.72, t * 0.55], [w * 0.38, t * 0.95], [0, t], [-w * 0.38, t * 0.95], [-w * 0.72, t * 0.55], [-w, 0], [-w * 0.7, -b * 0.6], [-w * 0.3, -b], [w * 0.3, -b], [w * 0.7, -b * 0.6]];

/* ===================================================================== the jet */
function buildJet() {
  const jet = new THREE.Group();
  const panel = panelTexture();
  const M = {
    hull: new THREE.MeshStandardMaterial({ color: 0x5e6676, map: panel, metalness: 0.72, roughness: 0.4 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c2029, map: panel, metalness: 0.65, roughness: 0.48 }),
    nozzle: new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide }),
    accent: new THREE.MeshStandardMaterial({ color: 0xff6a2b, metalness: 0.3, roughness: 0.45 }),
    white: new THREE.MeshStandardMaterial({ color: 0xdfe4ec, metalness: 0.25, roughness: 0.45 }),
    voidm: new THREE.MeshBasicMaterial({ color: 0x020307, side: THREE.DoubleSide }),
    cyan: new THREE.MeshBasicMaterial({ color: glowColor(0x5ef0ff, 2.4) }),
    ember: new THREE.MeshBasicMaterial({ color: glowColor(0xff7a2a, 2.6) }),
  };
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x1b1408, metalness: 0.85, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04,
    iridescence: 1, iridescenceIOR: 1.7, envMapIntensity: 2.4,
  });
  const buckets = {}, FLAT = new Set(['hull', 'dark', 'nozzle', 'accent']);
  const put = (key, g, mirror = false) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    // faceted look: bake one normal per triangle (shader-side flatShading can go NaN on edge-on faces, and bloom spreads it)
    if (!g.attributes.normal || FLAT.has(key)) g.computeVertexNormals();
    (buckets[key] ||= []).push(g);
    if (mirror) buckets[key].push(mirrorX(g));
  };
  const both = (key, g) => put(key, g, true);

  /* ---- fuselage */
  put('hull', loft(HULL.map(([z, w, t, b]) => ({ z, pts: hullRing(w, t, b) })), { cap1: false }));
  // orange bands around the hull
  for (const z of [-2950, 4300]) {
    const { w, t, b } = hullAt(z), k = 1.012;
    put('accent', loft([{ z, pts: hullRing(w * k, t * k, b * k) }, { z: z + 90, pts: hullRing(w * k, t * k, b * k) }], { cap0: false, cap1: false }));
  }
  // dorsal spine fairing between the two display housings, with a running light along its ridge
  {
    const secs = [];
    for (let z = 1200; z <= 4600; z += 400) {
      const t = hullAt(z).t * 0.97;
      secs.push({ z, pts: [[120, t], [0, t + 150], [-120, t]] });
    }
    put('hull', loft(secs));
    for (let i = 0; i < secs.length - 2; i++) {
      const a = new THREE.Vector3(0, secs[i].pts[1][1] + 6, secs[i].z), b = new THREE.Vector3(0, secs[i + 1].pts[1][1] + 6, secs[i + 1].z);
      put('cyan', beamGeo(a, b, 14));
    }
  }
  // tail end plate
  put('dark', scaleUV(new THREE.ShapeGeometry(new THREE.Shape(hullRing(1100, 340, 380).map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 0, 7000), 1 / 2000));
  // cyan running lights along both chines, nose to wing root
  for (let z = -6400; z < -2400; z += 400) {
    const a = new THREE.Vector3(-(hullAt(z).w + 8), 0, z), b = new THREE.Vector3(-(hullAt(z + 400).w + 8), 0, z + 400);
    both('cyan', beamGeo(a, b, 16));
  }

  /* ---- canopy */
  const CAN = [[-6000, 60, 30], [-5600, 330, 200], [-5000, 480, 360], [-4300, 540, 420], [-3600, 500, 380], [-3100, 380, 240], [-2800, 150, 60]];
  const canPt = (z, cw, ch, a) => { const { t } = hullAt(z); return [Math.cos(a) * cw, t * 0.55 + Math.sin(a) * (ch + t * 0.45)]; };
  jet.add(new THREE.Mesh(loft(CAN.map(([z, cw, ch]) => ({ z, pts: Array.from({ length: 15 }, (_, i) => canPt(z, cw, ch, (i / 14) * Math.PI)) }))), glass));
  {
    const at = (z) => { let i = 0; while (CAN[i + 1][0] < z) i++; const A = CAN[i], B = CAN[i + 1], k = (z - A[0]) / (B[0] - A[0]); return [lerp(A[1], B[1], k), lerp(A[2], B[2], k)]; };
    for (const z of [-4950, -3950]) {
      const [cw, ch] = at(z);
      const pts = Array.from({ length: 17 }, (_, i) => { const p = canPt(z, cw * 1.015, ch * 1.015, 0.06 * Math.PI + (i / 16) * 0.88 * Math.PI); return new THREE.Vector3(p[0], p[1], z); });
      put('dark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 22, 6));
    }
    const ridge = [];
    for (let z = -5700; z <= -2900; z += 200) { const [cw, ch] = at(z); const p = canPt(z, cw, ch * 1.01, Math.PI / 2); ridge.push(new THREE.Vector3(0, p[1] + 4, z)); }
    put('dark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridge), 40, 16, 5));
  }

  /* ---- intakes (left, mirrored): deep trunks; the right one's flat outer wall carries a screen */
  {
    const sec = (z, cx, cy, hw, hh) => ({ z, pts: [[cx + hw, cy - hh], [cx + hw, cy + hh], [cx - hw, cy + hh], [cx - hw, cy - hh]] });
    both('hull', loft([sec(-2700, -1250, -370, 280, 340), sec(-500, -1250, -370, 280, 340), sec(1000, -1100, -330, 250, 260), sec(2500, -950, -250, 200, 200)], { cap0: false }));
    both('voidm', new THREE.PlaneGeometry(540, 660).rotateY(Math.PI).translate(-1250, -370, -2560));
    const lip = [[-1530, -710], [-1530, -30], [-970, -30], [-970, -710]].map(([x, y]) => new THREE.Vector3(x, y, -2705));
    for (let i = 0; i < 4; i++) both('accent', beamGeo(lip[i], lip[(i + 1) % 4], 34));
    // splitter vanes inside the mouth
    for (const y of [-540, -370, -200]) both('dark', new THREE.BoxGeometry(540, 14, 160).translate(-1250, y, -2620));
  }

  /* ---- display housings, part of the airframe */
  // a profile in (z, y) pushed out sideways, `width` wide, centred on x = 0
  const sideways = (pts, width) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: width, bevelEnabled: false });
    return scaleUV(g, 1 / 2000).rotateY(-Math.PI / 2).translate(width / 2, 0, 0);
  };
  {
    // dorsal display spine behind the canopy: its forward face, tilted up at the camera, is the home screen
    put('hull', sideways([[-2600, 400], [-2060, 1120], [200, 1120], [1400, 400]], 1200));
    for (const sx of [-1, 1]) put('cyan', beamGeo(new THREE.Vector3(sx * 600, 1124, -2060), new THREE.Vector3(sx * 600, 1124, 200), 16));
    put('accent', new THREE.BoxGeometry(1212, 12, 140).translate(0, 1122, -1700));
    for (let i = 0; i < 5; i++) {
      put('dark', new THREE.BoxGeometry(700, 20, 90).translate(0, 1128, -1200 + i * 220));
      put('ember', new THREE.BoxGeometry(640, 6, 24).translate(0, 1140, -1200 + i * 220));
    }
    put('dark', new THREE.BoxGeometry(22, 300, 220).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, 0, 0, 0.6)).translate(0, 1270, 0));
    // belly fairing: a shallow flat-bottomed keel; the toolchain screen sits flush in its floor
    const bp = (z, hw, yb) => ({ z, pts: [[hw, yb], [hw * 0.75, -150], [-hw * 0.75, -150], [-hw, yb]] });
    put('hull', loft([bp(-1500, 200, -430), bp(-800, 860, -640), bp(3300, 860, -640), bp(4100, 300, -470)]));
    // tail block between the fins: its rear face is the contact screen
    put('hull', sideways([[4300, 330], [6600, 330], [6384, 1388], [5400, 1388]], 1160));
    for (const sx of [-1, 1]) put('cyan', beamGeo(new THREE.Vector3(sx * 580, 1392, 5400), new THREE.Vector3(sx * 580, 1392, 6384), 16));
    put('accent', new THREE.BoxGeometry(1172, 12, 120).translate(0, 1390, 5700));
  }

  /* ---- wings (left, mirrored) */
  const wingPts = [[-1100, -2600], [-3000, 800], [-6800, 3900], [-6800, 4900], [-1100, 5900]];
  const wingTE = (x) => 4900 + ((x + 6800) / 5700) * 1000;
  {
    const wg = new THREE.ExtrudeGeometry(new THREE.Shape(wingPts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: WT - 50, bevelEnabled: true, bevelThickness: 25, bevelSize: 25, bevelSegments: 1 });
    scaleUV(wg, 1 / 2000).rotateX(Math.PI / 2).translate(0, WY + WT - 25, 0);
    both('hull', wg);
    const ym = WY + WT / 2;
    // orange leading edge
    const le = [[-1350, -2153], [-3000, 800], [-6800, 3900]].map(([x, z]) => new THREE.Vector3(x, ym, z));
    for (let i = 0; i < 2; i++) both('accent', beamGeo(le[i], le[i + 1], WT + 16, 70));
    // control surfaces along the trailing edge
    const slab = (x0, x1, depth) => {
      const a = new THREE.Vector3(x0, ym, wingTE(x0) - depth / 2), b = new THREE.Vector3(x1, ym, wingTE(x1) - depth / 2);
      both('dark', beamGeo(a, b, WT + 8, depth));
    };
    slab(-1500, -3800, 430); slab(-4000, -6500, 430);
    // light strip ahead of the flaps
    both('cyan', beamGeo(new THREE.Vector3(-1600, WY + WT + 6, wingTE(-1600) - 480), new THREE.Vector3(-6500, WY + WT + 6, wingTE(-6500) - 480), 12, 26));
    // wingtip pods
    both('dark', new THREE.CylinderGeometry(110, 110, 2300, 16).rotateX(Math.PI / 2).translate(-6850, ym, 4450));
    both('hull', new THREE.ConeGeometry(110, 600, 16).rotateX(-Math.PI / 2).translate(-6850, ym, 3000));
    both('cyan', new THREE.CylinderGeometry(116, 116, 40, 16).rotateX(Math.PI / 2).translate(-6850, ym, 3500));
    both('dark', new THREE.BoxGeometry(16, 360, 420).translate(-6850, ym + 200, 5300));
    // canards
    const cg = new THREE.ExtrudeGeometry(new THREE.Shape([[-650, -5700], [-2000, -4650], [-2000, -4400], [-650, -4100]].map(([x, z]) => new THREE.Vector2(x, z))), { depth: 30, bevelEnabled: true, bevelThickness: 15, bevelSize: 15, bevelSegments: 1 });
    scaleUV(cg, 1 / 2000).rotateX(Math.PI / 2).translate(0, 100, 0);
    both('hull', cg);
    both('accent', beamGeo(new THREE.Vector3(-2000, 85, -4650), new THREE.Vector3(-2000, 85, -4400), 70, 40));
    // missiles on pylons
    const missile = (x, z, len) => {
      const r = 75, y = WY - 260, body = len * 0.78;
      both('white', new THREE.CylinderGeometry(r, r, body, 20).rotateX(Math.PI / 2).translate(x, y, z));
      both('white', new THREE.ConeGeometry(r, len * 0.16, 20).rotateX(-Math.PI / 2).translate(x, y, z - body / 2 - len * 0.08));
      both('accent', new THREE.CylinderGeometry(r + 3, r + 3, 60, 20).rotateX(Math.PI / 2).translate(x, y, z - body / 2 + 160));
      both('dark', new THREE.CylinderGeometry(r * 0.8, r * 0.6, 90, 16).rotateX(Math.PI / 2).translate(x, y, z + body / 2 + 45));
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        for (const [zz, len2, h] of [[z + body / 2 - 120, 240, 150], [z - body * 0.1, 380, 60]]) {
          both('dark', new THREE.BoxGeometry(8, h, len2).translate(0, r + h / 2, 0).rotateZ(a).translate(x, y, zz));
        }
      }
      both('dark', new THREE.BoxGeometry(60, 190, len * 0.45).translate(x, WY - 90, z));
    };
    missile(-2700, 2600, 2000);
    missile(-4700, 3800, 1800);
  }

  /* ---- twin canted tail fins */
  const finM = (sx) => new THREE.Matrix4().compose(new THREE.Vector3(sx * 760, 260, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -sx * 22 * D2R), new THREE.Vector3(1, 1, 1));
  {
    const fg = new THREE.ExtrudeGeometry(new THREE.Shape([[3300, 0], [5700, 2500], [6500, 2500], [7000, 0]].map(([z, y]) => new THREE.Vector2(z, y))), { depth: 50, bevelEnabled: true, bevelThickness: 20, bevelSize: 20, bevelSegments: 1 });
    scaleUV(fg, 1 / 2000).rotateY(-Math.PI / 2).translate(25, 0, 0);
    for (const sx of [-1, 1]) {
      const m = finM(sx);
      put('hull', fg.clone().applyMatrix4(m));
      put('dark', beamGeo(new THREE.Vector3(0, 150, 6880), new THREE.Vector3(0, 2380, 6450), 70, 380).applyMatrix4(m));
      put('cyan', beamGeo(new THREE.Vector3(0, 2530, 5720), new THREE.Vector3(0, 2530, 6480), 20, 16).applyMatrix4(m));
      put('accent', beamGeo(new THREE.Vector3(0, 2300, 5520), new THREE.Vector3(0, 2300, 6560), 66, 70).applyMatrix4(m));
    }
  }

  /* ---- engines */
  const engines = [];
  {
    const nozzle = new THREE.LatheGeometry([[470, 0], [490, 120], [470, 420], [430, 760], [400, 830], [372, 800], [380, 300]].map(([r, h]) => new THREE.Vector2(r, h)), 16);
    nozzle.rotateX(Math.PI / 2);
    const turbine = canvasTex(256, 256, (g) => {
      const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#9fe9ff'); gr.addColorStop(0.8, '#2a5bff'); gr.addColorStop(1, '#0a0f30');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(5,10,30,.65)'; g.lineWidth = 5;
      for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * 30, 128 + Math.sin(a) * 30); g.quadraticCurveTo(128 + Math.cos(a + 0.3) * 80, 128 + Math.sin(a + 0.3) * 80, 128 + Math.cos(a + 0.5) * 128, 128 + Math.sin(a + 0.5) * 128); g.stroke(); }
      g.fillStyle = '#0a0f30'; g.beginPath(); g.arc(128, 128, 26, 0, Math.PI * 2); g.fill();
    });
    const fade = canvasTex(4, 256, (g) => { const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#000'); gr.addColorStop(0.55, '#555'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); }, { srgb: false });
    const puff = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    const plumeMat = (col, k, op) => new THREE.MeshBasicMaterial({ color: glowColor(col, k), alphaMap: fade, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      const x = sx * 620, y = -80;
      put('hull', new THREE.CylinderGeometry(470, 470, 3000, 12).rotateX(Math.PI / 2).translate(x, y, 5500));
      put('hull', new THREE.CylinderGeometry(470, 60, 1200, 12).rotateX(-Math.PI / 2).translate(x, y, 3400));
      put('nozzle', nozzle.clone().translate(x, y, 6950));
      put('voidm', new THREE.CylinderGeometry(372, 372, 460, 16, 1, true).rotateX(Math.PI / 2).translate(x, y, 7520));
      const face = new THREE.Mesh(new THREE.CircleGeometry(372, 32), new THREE.MeshBasicMaterial({ map: turbine, color: glowColor(0xffffff, 1.6) }));
      face.position.set(x, y, 7300); jet.add(face);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(345, 16, 8, 40), new THREE.MeshBasicMaterial({ color: glowColor(0x9fe9ff, 3) }));
      ring.position.set(x, y, 7770); jet.add(ring);
      const plume = new THREE.Group(); plume.position.set(x, y, 7760); jet.add(plume);
      const cones = [[300, 70, 2400, 0x9fe9ff, 1.6, 0.6], [380, 160, 4200, 0x3a7bff, 0.8, 0.35], [460, 280, 6400, 0x8a3bff, 0.45, 0.25]].map(([r0, r1, len, col, k, op]) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 28, 1, true).translate(0, len / 2, 0).rotateX(Math.PI / 2), plumeMat(col, k, op));
        m.userData.op = op; plume.add(m); return m;
      });
      const diamonds = [500, 1150, 1800, 2400].map((z, i) => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: glowColor(0xbff4ff, 0.9 - i * 0.18), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        s.position.z = z; s.scale.setScalar(420 - i * 70); plume.add(s); return s;
      });
      const light = new THREE.PointLight(0x5aa8ff, 2.5, 9000, 0); light.position.set(x, y, 8300); jet.add(light);
      engines.push({ plume, cones, diamonds, light, ph: sx * 1.7 });
    }
  }

  /* ---- greebles */
  // heat vents on the spine, glowing orange underneath
  for (let i = 0; i < 6; i++) {
    const z = 2500 + i * 320, t = hullAt(z).t;
    both('dark', new THREE.BoxGeometry(240, 34, 130).translate(-380, t * 0.95 + 8, z));
    both('ember', new THREE.BoxGeometry(210, 8, 34).translate(-380, t * 0.95 + 28, z));
  }
  // blade antennas
  put('dark', new THREE.BoxGeometry(22, 280, 200).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, 0, 0, 0.5)).translate(0, hullAt(4000).t + 260, 4000));
  put('dark', new THREE.BoxGeometry(22, 240, 160).translate(0, -hullAt(-1800).b - 110, -1800));
  // sensor turret under the nose
  {
    const { b } = hullAt(-5600);
    put('dark', new THREE.SphereGeometry(170, 18, 12).translate(0, -b - 70, -5600));
    put('cyan', new THREE.CylinderGeometry(70, 70, 30, 18).rotateX(Math.PI / 2).translate(0, -b - 70, -5768));
  }
  // pitot boom
  put('dark', new THREE.CylinderGeometry(10, 16, 1000, 8).rotateX(Math.PI / 2).translate(0, 0, -8480));
  put('cyan', new THREE.SphereGeometry(16, 8, 6).translate(0, 0, -8985));
  // RCS thruster blocks at the nose and tail
  for (const z of [-6800, 6400]) {
    const { w } = hullAt(z);
    both('dark', new THREE.BoxGeometry(70, 90, 140).translate(-(w + 10), 40, z));
    both('voidm', new THREE.BoxGeometry(6, 36, 36).translate(-(w + 48), 50, z - 30));
    both('voidm', new THREE.BoxGeometry(6, 36, 36).translate(-(w + 48), 50, z + 30));
  }
  // gun port on the right
  {
    const { w, t } = hullAt(-4200);
    put('dark', new THREE.BoxGeometry(60, 70, 600).translate(w * 0.62, t * 0.6, -4200));
    put('voidm', new THREE.BoxGeometry(70, 40, 40).translate(w * 0.62, t * 0.6, -4505));
  }

  // merge everything per material
  const meshes = {};
  for (const [k, list] of Object.entries(buckets)) { meshes[k] = new THREE.Mesh(mergeGeometries(list), M[k]); jet.add(meshes[k]); }

  /* ---- decals */
  {
    const decal = (tex, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, metalness: 0.3, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    const finTex = textTexture(1024, 384, (g) => {
      g.fillStyle = '#ff6a2b';
      for (let i = 0; i < 3; i++) { g.beginPath(); const x = 40 + i * 70; g.moveTo(x, 70); g.lineTo(x + 50, 70); g.lineTo(x + 110, 190); g.lineTo(x + 50, 310); g.lineTo(x, 310); g.lineTo(x + 60, 190); g.fill(); }
      g.fillStyle = '#eef2f7'; g.font = '900 170px Archivo, sans-serif'; g.fillText('JM-01', 300, 250);
      g.font = '600 34px monospace'; g.fillStyle = '#ff6a2b'; g.fillText('PERIHELION · DEEP RANGE INTERCEPTOR', 304, 320);
    });
    for (const sx of [-1, 1]) {
      const d = decal(finTex, 1500, 560);
      d.position.set(sx * 50, 1150, 5650); d.rotation.y = sx * Math.PI / 2;
      d.applyMatrix4(finM(sx)); jet.add(d);
    }
    // name along the upper flanks
    const nameTex = textTexture(2048, 256, (g) => {
      g.fillStyle = '#eef2f7'; g.font = '900 150px Archivo, sans-serif'; g.fillText('PERIHELION', 20, 175);
      g.fillStyle = '#ff6a2b'; g.fillRect(1030, 70, 980, 22); g.fillRect(1030, 120, 700, 10);
      g.font = '600 44px monospace'; g.fillText('JM-01 / 7th ORBITAL WING', 1030, 200);
    });
    for (const sx of [-1, 1]) {
      const { w, t } = hullAt(0);
      const p1 = new THREE.Vector3(sx * w * 0.72, t * 0.55, 0), p2 = new THREE.Vector3(sx * w * 0.38, t * 0.95, 0);
      const U = p2.clone().sub(p1).normalize(), N = new THREE.Vector3(sx * U.y, -sx * U.x, 0).normalize();
      const R = new THREE.Vector3().crossVectors(U, N);
      const d = decal(nameTex, 2600, 325);
      d.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, U, N));
      d.position.copy(p1.add(p2).multiplyScalar(0.5)).addScaledVector(N, 4).setZ(400);
      jet.add(d);
    }
    // wing roundels + no-step markings
    const roundel = textTexture(512, 512, (g) => {
      g.lineWidth = 34; g.strokeStyle = '#ff6a2b'; g.beginPath(); g.arc(256, 256, 200, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 10; g.strokeStyle = '#eef2f7'; g.beginPath(); g.ellipse(256, 256, 230, 80, -0.5, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#eef2f7'; g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 50 : 120; g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r); }
      g.fill();
    });
    const nostep = textTexture(512, 128, (g) => { g.strokeStyle = '#eef2f7'; g.lineWidth = 4; g.strokeRect(6, 6, 500, 116); g.fillStyle = '#eef2f7'; g.font = '800 64px Archivo, sans-serif'; g.textAlign = 'center'; g.fillText('NO STEP', 256, 88); });
    for (const sx of [-1, 1]) {
      const r = decal(roundel, 800, 800); r.rotation.x = -Math.PI / 2; r.position.set(sx * 5600, WY + WT + 3, 3950); jet.add(r);
      const n = decal(nostep, 640, 160); n.rotation.x = -Math.PI / 2; n.position.set(sx * 1900, WY + WT + 3, 3300); jet.add(n);
    }
  }

  /* ---- lights you can see: nav (red port / green starboard), tail strobes */
  const bulb = (hex, k, r) => new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: glowColor(hex, k) }));
  const nav = [bulb(0xff2a2a, 4, 55), bulb(0x2aff7a, 4, 55)];
  nav[0].position.set(-6850, WY + WT / 2, 2690); nav[1].position.set(6850, WY + WT / 2, 2690);
  jet.add(...nav);
  const strobes = [-1, 1].map((sx) => { const s = bulb(0xffffff, 6, 40); s.position.set(0, 2540, 6520).applyMatrix4(finM(sx)); jet.add(s); return s; });

  return { jet, engines, strobes };
}

/* ===================================================================== scene */
export function createScene({ faces, order, labels = [], reduceMotion, onPick, onArrive }) {
  const root = document.getElementById('world');
  const lowPower = matchMedia('(pointer: coarse)').matches;
  const phone = () => innerWidth < 760;

  const gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  gl.domElement.className = 'gl gl-back';
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.05;
  // Screens are placed by hand instead of with three's CSS3DRenderer: that one nests
  // everything inside one preserve-3d camera <div>, and browsers stop hit-testing
  // inside it when it's edge-on (dead buttons). Here each screen is a flat child of
  // the layer with its full camera × object transform.
  const css = document.createElement('div');
  css.className = 'css3d';
  root.append(gl.domElement, css);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 3e6);

  /* ---- space */
  const sky = nebulaTexture();
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundIntensity = 0.9;
  const pmrem = new THREE.PMREMGenerator(gl);
  scene.environment = pmrem.fromEquirectangular(sky).texture;
  scene.environmentIntensity = 0.9;

  // stars: crisp points, denser along the galactic band
  const starDir = (v) => {
    if (Math.random() < 0.55) {
      const u = Math.random(), lat = bandLat(u) + (Math.random() - 0.5) * (Math.random() * 0.5), phi = (u - 0.5) * Math.PI * 2;
      return v.set(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi));
    }
    return v.randomDirection();
  };
  for (const [n, size] of [[lowPower ? 4000 : 9000, 1.2], [1600, 1.8], [260, 3]]) {
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = starDir(new THREE.Vector3()).multiplyScalar(2e6);
      pos.set([v.x, v.y, v.z], i * 3);
      const b = size > 2 ? 1.2 + Math.random() * 1.8 : 0.35 + Math.random() * 0.75, t = Math.random();
      col.set(t < 0.25 ? [b, b * 0.82, b * 0.65] : t < 0.55 ? [b * 0.75, b * 0.85, b] : [b, b, b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  }

  // a ringed gas giant, far away
  {
    const planet = new THREE.Group();
    planet.position.set(-900000, -380000, -1400000);
    const tex = canvasTex(1024, 512, (g, W, H) => {
      const pal = ['#1c6b7a', '#2fa3a8', '#e6b57a', '#d9824b', '#7a3c6e', '#1f3f6b', '#9fd8d0'];
      for (let y = 0; y < H; y += 2) {
        const k = (Math.sin(y * 0.045) + Math.sin(y * 0.13 + 2) * 0.5 + Math.sin(y * 0.011) * 1.4 + 3) / 6;
        g.fillStyle = pal[Math.floor(k * pal.length) % pal.length]; g.globalAlpha = 0.85; g.fillRect(0, y, W, 2);
      }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(255,230,200,.6)'; g.beginPath(); g.ellipse(640, 300, 70, 26, 0, 0, Math.PI * 2); g.fill();
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(330000, 64, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }));
    ball.rotation.z = 0.35;
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(345000, 64, 32), new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(0x6fe7ff) } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(clamp(1. - abs(dot(vN, vV)), 0., 1.), 3.); gl_FragColor = vec4(c * f * 1.4, f); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    const rg = new THREE.RingGeometry(440000, 760000, 128, 1);
    { const p = rg.attributes.position, uv = rg.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - 440000) / 320000, 0.5); }
    const ringTex = canvasTex(512, 4, (g, W) => { for (let x = 0; x < W; x++) { const a = (0.25 + 0.75 * Math.abs(Math.sin(x * 0.09) * Math.sin(x * 0.023 + 1))) * (x > 300 && x < 330 ? 0.1 : 1); g.fillStyle = `rgba(235,205,170,${a})`; g.fillRect(x, 0, 1, 4); } });
    const rings = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, color: 0xbfae9a }));
    rings.rotation.set(-1.25, 0.25, 0);
    planet.add(ball, atmo, rings);
    scene.add(planet);
  }

  /* ---- light: a warm sun, a cool rim, violet bounce from below, a little ambient */
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.2); sun.position.set(1, 0.7, 0.35); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7fd8ff, 1.4); rim.position.set(-0.8, 0.25, -0.9); scene.add(rim);
  const bounce = new THREE.DirectionalLight(0x9d92ff, 1.1); bounce.position.set(0.3, -1, 0.4); scene.add(bounce); // nebula glow from below
  scene.add(new THREE.HemisphereLight(0x8a7bff, 0x2a2f6a, 0.7));

  /* ---- the jet */
  const { jet, engines, strobes } = buildJet();
  scene.add(jet);

  // speed streaks: dust lit up as it whips past (they live in the jet's frame)
  const STREAKS = lowPower ? 220 : 480;
  const sPos = new Float32Array(STREAKS * 6), sCol = new Float32Array(STREAKS * 6), sZ = new Float32Array(STREAKS), sXY = new Float32Array(STREAKS * 2);
  const respawn = (i, z) => {
    let x, y;
    do { x = (Math.random() - 0.5) * 70000; y = (Math.random() - 0.5) * 40000; } while (Math.abs(x) < 9000 && Math.abs(y) < 5000);
    sXY[i * 2] = x; sXY[i * 2 + 1] = y; sZ[i] = z;
    const b = 0.4 + Math.random() * 0.9;
    sCol.set([b * 0.75, b * 0.9, b * 1.2, 0, 0, 0], i * 6);
  };
  for (let i = 0; i < STREAKS; i++) respawn(i, -90000 + Math.random() * 120000);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  streakGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  streaks.frustumCulled = false;
  jet.add(streaks);

  /* ---- screens: a flush recess (bezel plate, raised lip, glow rim), glass, status LED and a label */
  const SC = order.map((id, i) => {
    const d = SCREENS[id], W = d.W, H = d.H, F = 34;
    const c = v3(d.c), n = v3(d.n).normalize(), u = v3(d.u).normalize();
    const r = new THREE.Vector3().crossVectors(u, n).normalize();
    u.crossVectors(n, r).normalize();
    const mount = new THREE.Group(); mount.position.copy(c);
    mount.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, n));
    jet.add(mount);
    const rimMat = new THREE.MeshBasicMaterial({ color: glowColor(0x5ef0ff, 0.25) });
    const ledMat = new THREE.MeshBasicMaterial({ color: glowColor(0xff3030, 2.5) });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x161a22, metalness: 0.7, roughness: 0.45 });
    const accM = new THREE.MeshStandardMaterial({ color: 0xd9581f, metalness: 0.2, roughness: 0.75 });
    mount.add(new THREE.Mesh(new THREE.BoxGeometry(W + 2 * F, H + 2 * F, 6).translate(0, 0, -1), darkM));
    for (const [x, y, w, h] of [[0, (H + F) / 2, W + 2 * F, F], [0, -(H + F) / 2, W + 2 * F, F], [(W + F) / 2, 0, F, H], [-(W + F) / 2, 0, F, H]]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 14).translate(x, y, 4), darkM));
    for (const [x, y, w, h] of [[0, H / 2 + 3, W + 6, 5], [0, -H / 2 - 3, W + 6, 5], [W / 2 + 3, 0, 5, H], [-W / 2 - 3, 0, 5, H]]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 6).translate(x, y, 8), rimMat));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(44, 44, 18).translate(sx * (W / 2 + F / 2), sy * (H / 2 + F / 2), 6), accM));
    mount.add(new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, 0, 2), new THREE.MeshStandardMaterial({ color: 0x04070d, metalness: 0.9, roughness: 0.12 })));
    const label = textTexture(1024, 128, (g) => {
      g.fillStyle = '#9fe9ff'; g.font = '700 60px "JetBrains Mono", monospace';
      g.fillText(`${String(i + 1).padStart(2, '0')} · ${(labels[i] || id).toUpperCase()}`, 8, 86);
    });
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(400, 50), new THREE.MeshBasicMaterial({ map: label, transparent: true, depthWrite: false, color: glowColor(0xffffff, 0.9) }));
    const led = new THREE.Mesh(new THREE.SphereGeometry(10, 10, 8), ledMat);
    if (d.lab === 'left') { lab.position.set(-W / 2 - F - 40, 40, 2); lab.rotation.z = Math.PI / 2; led.position.set(-W / 2 - F - 40, -230, 4); }
    else { lab.position.set(-W / 2 + 200, -H / 2 - F - 28, 2); led.position.set(W / 2 - 20, -H / 2 - F - 28, 4); }
    mount.add(lab, led);
    const anchor = new THREE.Object3D(); anchor.position.z = 4; mount.add(anchor); // the HTML is pinned here
    const el = faces[id];
    el.style.position = 'absolute'; el.style.left = el.style.top = '0'; el.style.transformOrigin = '0 0';
    el.style.backfaceVisibility = 'hidden'; el.style.visibility = 'hidden';
    css.append(el);
    return { id, c, n, u, r, W, H, anchor, el, rimMat, ledMat, on: false, glow: 0, lastT: '', k: 1, dist: 2000, pxW: 0, pxH: 0, portrait: false };
  });

  /* ---- post: bloom makes the engines, lights and edges glow */
  // the renderer's own antialias doesn't apply once a composer draws into its own buffers,
  // so give those buffers 4x MSAA (phones too: it's cheap on their tiled GPUs)
  const composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  // one NaN/Inf pixel (a degenerate normal on some GPU) would be smeared over the whole frame by the bloom blur: scrub them first
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        bool bad = any(isnan(c)) || any(isinf(c)) || c.r != c.r || c.g != c.g || c.b != c.b;
        gl_FragColor = bad ? vec4(0., 0., 0., 1.) : min(c, vec4(64.)); }`,
  }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---- camera: lives in the jet's frame */
  let cur = -1, leanTo = -1, leanAmt = 0, ext = false, extIdx = 0, extHold = null;
  const cam = { pos: new THREE.Vector3(5200, 2600, -30000), look: new THREE.Vector3(0, 0, 0), up: new THREE.Vector3(0, 1, 0) };
  let flight = null;
  // resting in front of a screen (phones turn wide screens to portrait, so the camera rolls with them)
  const rest = (i) => { const s = SC[i]; return { pos: s.c.clone().addScaledVector(s.n, s.dist), look: s.c.clone(), up: s.portrait ? s.r.clone().negate() : s.u.clone() }; };
  function extPose(i) {
    const v = EXT[i], d = v3(v.dir).normalize();
    const dist = 19000 * (v.k || 1) * Math.max(1, 1.55 / camera.aspect), up = v3(v.up || [0, 1, 0]);
    // aim a little below the jet so it rides in the upper part of the frame, clear of the title card
    return { pos: C0.clone().addScaledVector(d, dist), look: C0.clone().addScaledVector(up, -dist * 0.1), up };
  }
  // turn the camera's `up` toward `to` by fraction f as a ROLL about the viewing direction `fwd`.
  // (blending the two vectors in a straight line breaks when they point opposite ways: it passes
  // through zero, and the camera could lock upside down. A roll angle always finishes the turn.)
  const ra_ = new THREE.Vector3(), rb_ = new THREE.Vector3(), rc_ = new THREE.Vector3();
  function roll(up, to, fwd, f) {
    ra_.copy(up).projectOnPlane(fwd); rb_.copy(to).projectOnPlane(fwd);
    if (ra_.lengthSq() < 1e-8 || rb_.lengthSq() < 1e-8) return up.lerp(to, f).normalize(); // looking straight along up: rare
    ra_.normalize(); rb_.normalize();
    const ang = Math.atan2(rc_.crossVectors(ra_, rb_).dot(fwd), ra_.dot(rb_)); // signed, -π..π (exactly π still turns)
    return up.copy(ra_).applyAxisAngle(fwd, ang * f);
  }

  // swing around the jet instead of through it: interpolate direction + radius about C0, bulging outward mid-flight
  function path(a, b, e, bump) {
    const ra = a.pos.clone().sub(C0), rb = b.pos.clone().sub(C0);
    const q = new THREE.Quaternion().setFromUnitVectors(ra.clone().normalize(), rb.clone().normalize());
    const dir = ra.clone().normalize().applyQuaternion(new THREE.Quaternion().slerp(q, e));
    const lift = Math.sin(Math.PI * e);
    const pos = C0.clone().addScaledVector(dir, lerp(ra.length(), rb.length(), e) + bump * lift);
    const look = a.look.clone().lerp(b.look, e).lerp(C0, 0.45 * lift);
    const up = roll(a.up.clone(), b.up, look.clone().sub(pos).normalize(), e);
    return { pos, look, up };
  }

  function powerOn(i) {
    const s = SC[i];
    if (s.on) return;
    s.on = true;
    clearTimeout(s.offT);
    s.el.style.visibility = 'visible';
    s.el.classList.remove('pwr-off'); void s.el.offsetWidth; s.el.classList.add('pwr-on');
    onArrive?.(i);
  }
  function powerOff(i) {
    const s = SC[i];
    if (!s.on) return;
    s.on = false;
    s.el.classList.remove('pwr-on'); void s.el.offsetWidth; s.el.classList.add('pwr-off');
    clearTimeout(s.offT);
    s.offT = setTimeout(() => { if (!s.on) s.el.style.visibility = 'hidden'; }, reduceMotion ? 0 : 340);
  }

  // fly to screen `to`, or (to = -1) out to the held external view
  function fly(to, { instant = false, intro = false } = {}) {
    const dest = to >= 0 ? rest(to) : extHold;
    if (instant) {
      cam.pos.copy(dest.pos); cam.look.copy(dest.look); cam.up.copy(dest.up);
      flight = null; if (to >= 0) powerOn(to); return;
    }
    const from = { pos: cam.pos.clone(), look: cam.look.clone(), up: cam.up.clone() };
    const ang = from.pos.clone().sub(C0).angleTo(dest.pos.clone().sub(C0));
    // reduced motion (often switched on by Android battery saver) still flies, a bit quicker. Same path:
    // the outward bump is what keeps the camera clear of the hull, so it stays.
    const quick = reduceMotion ? 0.75 : 1;
    flight = { from, to, t: 0, dur: quick * (intro ? 3.6 : 1.5 + (ang / Math.PI) * 1.5), bump: 2500 + (intro ? 0 : (ang / Math.PI) * 7000) };
  }
  function go(i, { instant = false } = {}) {
    if (i === cur && !ext) return;
    const intro = cur < 0;
    if (!intro && !ext) powerOff(cur);
    ext = false;
    cur = i; leanTo = -1; leanAmt = 0;
    SC.forEach((s, j) => { s.el.classList.toggle('live', j === i); s.el.inert = j !== i; });
    fly(i, { instant, intro });
  }
  function lean(i, amt) { leanTo = i; leanAmt = amt; }
  // step outside: the live screen shuts down and the camera backs off for a walk-around
  function external(on, { intro = false } = {}) {
    if (on === ext || cur < 0) return;
    ext = on;
    if (on) { powerOff(cur); SC.forEach((s) => (s.el.inert = true)); extHold = extPose(extIdx); fly(-1, { intro }); }
    else { SC.forEach((s, j) => (s.el.inert = j !== cur)); fly(cur); }
  }
  function extView(d) {
    if (!ext) return;
    extIdx = (extIdx + d + EXT.length) % EXT.length;
    extHold = extPose(extIdx); fly(-1);
  }

  /* ---- drag to orbit (around the screen, or the whole jet when outside); let go far enough round a screen and it picks another */
  const drag = { az: 0, el: 0 };
  const view = { pos: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3() };
  let pd = null, mx = 0, my = 0, smx = 0, smy = 0;
  css.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (!ext && (reduceMotion || e.pointerType === 'touch'))) return; // touch swipes on screens are handled in main.js
    if (e.target.closest('.face') && !e.target.closest('.fh')) return;      // faces scroll/select; their header is a grab handle
    pd = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !reduceMotion) { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }
    if (!pd || e.pointerId !== pd.id) return;
    const dx = e.clientX - pd.x, dy = e.clientY - pd.y;
    if (!pd.on && Math.hypot(dx, dy) < 6) return;
    if (!pd.on) { pd.on = true; document.documentElement.classList.add('grabbing'); getSelection()?.removeAllRanges(); }
    drag.az = -dx * 0.25; drag.el = clamp(dy * 0.2, -70, 70);
  }, { passive: true });
  addEventListener('pointerup', () => {
    if (!pd) return;
    const was = pd.on; pd = null;
    if (!was) return;
    document.documentElement.classList.remove('grabbing');
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 0);
    if (ext) { // outside: stay where it was let go
      extHold = { pos: view.pos.clone(), look: view.look.clone(), up: view.up.clone() };
      cam.pos.copy(view.pos); drag.az = drag.el = 0; return;
    }
    const far = Math.abs(drag.az) > 40 || Math.abs(drag.el) > 30;
    if (far) {
      const dir = view.pos.clone().sub(C0).normalize();
      let best = cur, bd = -2;
      SC.forEach((_, i) => { const d = rest(i).pos.sub(C0).normalize().dot(dir); if (d > bd) { bd = d; best = i; } });
      cam.pos.copy(view.pos); // carry on from where it was let go
      drag.az = drag.el = 0;
      if (best !== cur) onPick?.(best);
    } else drag.az = drag.el = 0;
  });

  function resize() {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(devicePixelRatio || 1, lowPower ? 1.5 : 2);
    gl.setPixelRatio(pr); gl.setSize(w, h);
    composer.setPixelRatio(pr); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    // each screen is laid out at its own px size and read from where it lands ~1:1, filling the free space
    // (phones turn wide screens portrait, rotating the content on the glass)
    const side = Math.min(240, w * 0.17);
    const avail = phone() ? [w - 16, h - 130] : [w - 2 * side, h - 210];
    const focal = (h / 2) / Math.tan((FOV / 2) * D2R);
    for (const s of SC) {
      s.portrait = phone() && s.W > s.H * 1.05;
      const PW = s.portrait ? s.H : s.W, PH = s.portrait ? s.W : s.H;
      s.k = Math.min(avail[0] / PW, avail[1] / PH, 0.975);
      s.pxW = Math.round(PW * s.k); s.pxH = Math.round(PH * s.k);
      s.anchor.rotation.z = s.portrait ? Math.PI / 2 : 0;
      s.anchor.scale.setScalar(1 / s.k);
      s.el.style.width = s.pxW + 'px'; s.el.style.height = s.pxH + 'px';
      s.el.style.setProperty('--face', Math.round(800 * s.k) + 'px');
      s.dist = focal / s.k;
      s.lastT = '';
    }
    if (ext && extHold && !flight) extHold = extPose(extIdx);
  }

  /* ---- HTML screens: same maths as three's CSS3DRenderer, one flat element each */
  const e3 = (v) => (Math.abs(v) < 1e-10 ? 0 : v);
  function renderFaces() {
    const w = innerWidth, h = innerHeight;
    const fov = camera.projectionMatrix.elements[5] * (h / 2);
    const c = camera.matrixWorldInverse.elements;
    const camCSS = `translate(${w / 2}px,${h / 2}px) perspective(${fov}px) translateZ(${fov}px) matrix3d(${[
      c[0], -c[1], c[2], c[3], c[4], -c[5], c[6], c[7], c[8], -c[9], c[10], c[11], c[12], -c[13], c[14], c[15]].map(e3).join(',')})`;
    for (const s of SC) {
      if (s.el.style.visibility === 'hidden') continue;
      const m = s.anchor.matrixWorld.elements;
      const obj = `matrix3d(${[m[0], m[1], m[2], m[3], -m[4], -m[5], -m[6], -m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]].map(e3).join(',')})`;
      const t = `${camCSS} ${obj} translate(${-s.pxW / 2}px,${-s.pxH / 2}px)`;
      if (s.lastT !== t) { s.el.style.transform = t; s.lastT = t; }
    }
  }

  /* ---- camera shake: what a chase camera flying next to a jet feels.
     Only the camera's aim is nudged, never its position, so a shake can't push it into the hull.
     Smooth noise, not per-frame randomness (that reads as a glitch, not as air):
       turbulence  slow sway, 0.3–1 Hz
       buffet      fine airframe rumble, 11–17 Hz
       gusts       a bump every few seconds: hits fast, settles over ~1 s */
  const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  const noise = (t, seed) => { // smooth value noise in -1..1
    const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
    return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
  };
  const sway = (t, seed) => noise(t, seed) * 0.7 + noise(t * 2.3, seed + 9) * 0.3; // two octaves
  const gust = { next: 3, at: -10, power: 0 };
  let shakeAmt = 0;
  function shake(t, dt) {
    // how much: full outside, a little more while swooping, gentle at a screen (text must stay readable)
    const want = flight ? 1.25 : ext ? 1 : 0.32;
    shakeAmt += (want - shakeAmt) * (1 - Math.exp(-dt * 2.5));
    const soft = reduceMotion ? 0.45 : 1; // reduced motion: calmer, never off
    if (t > gust.next) { gust.at = t; gust.power = 0.5 + Math.random() * 0.9; gust.next = t + 3 + Math.random() * 5; }
    const g = t - gust.at, env = g < 0 ? 0 : g < 0.12 ? g / 0.12 : Math.exp(-(g - 0.12) * 2.6);
    const gAmt = env * gust.power;
    const atScreen = !flight && !ext;
    const rumble = reduceMotion || atScreen ? 0 : 0.045 * (1 + gAmt); // degrees
    const a = shakeAmt * soft;
    return {
      yaw:   a * (0.30 * sway(t * 0.55, 1) + 0.55 * gAmt * noise(t * 3.1, 4)) + rumble * noise(t * 13, 7),
      pitch: a * (0.26 * sway(t * 0.7, 2) + 0.65 * gAmt * noise(t * 3.7, 5)) + rumble * noise(t * 17, 8),
      roll:  a * (0.40 * sway(t * 0.42, 3) + 0.45 * gAmt * noise(t * 2.6, 6)) + rumble * 0.6 * noise(t * 11, 9),
    };
  }

  /* ---- frame */
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tq = new THREE.Quaternion();
  let heading = 0, last = performance.now();
  const SPEED = 95000; // world units per second, past the jet

  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000 || 1 / 60);
    last = now;
    const t = now / 1000;

    // the jet: a slow coordinated left turn, banked into it, with a little life in it
    if (!reduceMotion) heading += 0.32 * D2R * dt;
    const bank = reduceMotion ? 6 * D2R : (6 + Math.sin(t * 0.23) * 1.6) * D2R;
    const pitch = reduceMotion ? 0 : Math.sin(t * 0.17) * 0.9 * D2R;
    jet.rotation.set(pitch, heading, bank, 'YXZ');
    jet.position.y = reduceMotion ? 0 : Math.sin(t * 0.5) * 30;
    jet.updateMatrixWorld(true);

    // camera target: a flight in progress, or resting at a screen (leaning toward the next while you pull)
    let target = cam;
    if (flight) {
      flight.t += dt / flight.dur;
      target = path(flight.from, flight.to >= 0 ? rest(flight.to) : extHold, ease(Math.min(1, flight.t)), flight.bump);
      if (flight.to >= 0 && flight.t >= 0.86) powerOn(flight.to);
      if (flight.t >= 1) flight = null;
    } else if (ext) {
      // a slow walk-around while nobody is dragging
      if (!pd?.on && !reduceMotion) {
        tq.setFromAxisAngle(tmp.set(0, 1, 0), 3 * D2R * dt);
        extHold.pos.sub(C0).applyQuaternion(tq).add(C0); extHold.look.sub(C0).applyQuaternion(tq).add(C0); extHold.up.applyQuaternion(tq);
      }
      target = extHold;
    } else if (cur >= 0) {
      target = rest(cur);
      if (leanTo >= 0 && leanTo !== cur && leanAmt > 0) target = path(target, rest(leanTo), leanAmt * 0.1, 2500);
    }
    const k = flight ? 1 - Math.exp(-dt * 14) : 1 - Math.exp(-dt * 7);
    cam.pos.lerp(target.pos, k); cam.look.lerp(target.look, k);
    roll(cam.up, target.up, tmp.copy(cam.look).sub(cam.pos).normalize(), k);

    // what you actually see: plus drag-orbit, mouse parallax and a slow drift
    const f = 1 - Math.exp(-dt * 4); smx += (mx - smx) * f; smy += (my - smy) * f;
    const calm = reduceMotion ? 0 : phone() ? 0.3 : 1;
    view.look.copy(cam.look); view.up.copy(cam.up);
    view.pos.copy(cam.pos).sub(cam.look);
    const right = tmp.crossVectors(view.up, view.pos).normalize();
    view.pos.applyQuaternion(tq.setFromAxisAngle(view.up, (drag.az + (smx * 5 + Math.sin(t * 0.15) * 1.6) * calm) * D2R));
    view.pos.applyQuaternion(tq.setFromAxisAngle(right, (-drag.el + (smy * 3.5 + Math.sin(t * 0.21) * 0.9) * calm) * D2R));
    view.pos.add(view.look);

    camera.position.copy(view.pos).applyMatrix4(jet.matrixWorld);
    camera.up.copy(view.up).transformDirection(jet.matrixWorld);
    camera.lookAt(tmp2.copy(view.look).applyMatrix4(jet.matrixWorld));
    const sh = shake(t, dt); // aim only: the camera stays where it is
    camera.rotateY(sh.yaw * D2R); camera.rotateX(sh.pitch * D2R); camera.rotateZ(sh.roll * D2R);
    camera.updateMatrixWorld();

    // streaks
    const sp = reduceMotion ? SPEED * 0.5 : SPEED; // reduced motion: calmer, but still visibly under way
    for (let i = 0; i < STREAKS; i++) {
      sZ[i] += sp * dt;
      if (sZ[i] > 30000) respawn(i, -90000 + Math.random() * 10000);
      const x = sXY[i * 2], y = sXY[i * 2 + 1], z = sZ[i], len = 1200 + sp * 0.035;
      sPos.set([x, y, z, x, y, z - len], i * 6);
    }
    streakGeo.attributes.position.needsUpdate = true;
    streakGeo.attributes.color.needsUpdate = true;

    // engines breathe and flicker
    for (const e of engines) {
      const fl = reduceMotion ? 1 : 0.94 + Math.sin(t * 31 + e.ph) * 0.03 + Math.random() * 0.06;
      e.plume.scale.set(1, 1, fl);
      for (const c of e.cones) c.material.opacity = c.userData.op * (reduceMotion ? 1 : 0.9 + Math.random() * 0.1);
      e.diamonds.forEach((d, i) => { d.material.opacity = 0.6 + 0.4 * Math.sin(t * 9 + i + e.ph); });
      e.light.intensity = 2.5 * fl;
    }
    // tail strobes: a double flash every 1.4 s
    const ph = (t % 1.4) / 1.4, flash = ph < 0.04 || (ph > 0.1 && ph < 0.14);
    for (const s of strobes) s.visible = flash;
    // screen rims + status LEDs light up when a screen is on
    for (const s of SC) {
      s.glow += ((s.on ? 1 : 0) - s.glow) * (1 - Math.exp(-dt * 5));
      s.rimMat.color.setHex(0x5ef0ff).multiplyScalar(0.2 + s.glow * 0.9);
      if (s.on) s.ledMat.color.setHex(0x5effa8).multiplyScalar(1.6);
      else s.ledMat.color.setHex(0xff3030).multiplyScalar(1.1 + Math.sin(t * 3) * 0.6);
    }

    composer.render(dt);
    renderFaces();
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
  return { go, lean, resize, external, extView, get extName() { return EXT[extIdx].name; }, get outside() { return ext; }, get current() { return cur; } };
}
