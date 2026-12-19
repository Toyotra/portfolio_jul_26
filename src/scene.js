// The world: JM-01 PERIHELION, a starfighter cruising through deep space.
//
//  - Six display screens sit flush in the airframe's skin: two along the spine
//    (behind the canopy and between the tail fins), one on top of each wing,
//    one under the right wing and one in the belly. Each one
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
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const D2R = Math.PI / 180;
const S = 800;                              // screen edge, world units
const FOV = 38;
const WY = -40, WT = 110;                   // wing: underside height + thickness
const C0 = new THREE.Vector3(0, 300, 0);    // middle of the jet; camera flights arc around it

const v3 = (a) => new THREE.Vector3(...a);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
// each screen's accent on the hull: [main, second]. Keep in step with the themes in style.css
const THEME = {
  home: [0x5ef0ff, 0xff8a3d], work: [0xff9a3d, 0x5ef0ff], builds: [0xff6ebe, 0xffe14d],
  honors: [0xffd640, 0xff7ac2], stack: [0xaaff5a, 0x5ef0ff], contact: [0xbea0ff, 0xff8f70],
};
const glowColor = (hex, k) => new THREE.Color(hex).multiplyScalar(k); // > 1 → blooms

// where each screen sits on the jet (jet-local: nose → −Z, up → +Y, right → +X)
//   c: centre (on the surface) · n: which way it faces · u: the screen's "up" · W × H: size
//   lab: where its label sits ('below' (default) or 'left'). The body is dead flat under each one (see MID_BODY).
const SCREENS = {
  home:    { c: [0, 483, -900],   n: [0, 1, 0],      u: [0, 0, -1],       W: 1000, H: 720 },
  work:    { c: [-3900, 73, 3100], n: [0, 1, 0],      u: [0, 0, -1],       W: 1500, H: 1000 },
  builds:  { c: [3900, 73, 3100],  n: [0, 1, 0],      u: [0, 0, -1],       W: 1500, H: 1000 },
  honors:  { c: [3850, -43, 3000], n: [0, -1, 0],    u: [0, 0, -1],       W: 1500, H: 560 },
  stack:   { c: [0, -603, 1250],  n: [0, -1, 0],     u: [0, 0, -1],       W: 1500, H: 1000 },
  contact: { c: [0, 483, 3900],   n: [0, 1, 0],      u: [0, 0, -1],       W: 1000, H: 900 },
};
// external views of the whole jet (direction from its middle; dist ×)
const EXT = [
  { name: 'front quarter', dir: [0.74, 0.31, -0.62] },   // the default
  { name: 'starboard side', dir: [1, 0.12, -0.04] },
  { name: 'rear quarter', dir: [-0.5, 0.36, 0.8] },
  { name: 'port side', dir: [-1, 0.12, 0.04] },
  { name: 'top down', dir: [0.02, 1, 0], k: 1.68 },
  { name: 'underside', dir: [-0.02, -1, 0], k: 1.68 },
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
function panelTexture(size) {
  return canvasTex(size, size, (g) => {
    const N = 1024, pick = (a) => a[(Math.random() * a.length) | 0];
    g.setTransform(size / N, 0, 0, size / N, 0, 0); // drawn in 1024 units at any resolution
    g.fillStyle = '#d6dbe3'; g.fillRect(0, 0, N, N);
    const split = (x, y, w, h, d) => {
      if (d > 6 || (w < 105 && h < 105) || (d > 1 && Math.random() < 0.2)) {
        const k = Math.random() < 0.03 ? 196 + Math.random() * 12 : 224 + Math.random() * 20; // the odd replaced, darker panel
        g.fillStyle = `rgb(${k},${k + 3},${k + 8})`; g.fillRect(x + 1, y + 1, w - 2, h - 2);
        g.strokeStyle = 'rgba(25,30,42,.8)'; g.lineWidth = 1.7; g.strokeRect(x + 0.5, y + 0.5, w, h);
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x + 2, y + h - 2); g.lineTo(x + 2, y + 2); g.lineTo(x + w - 2, y + 2); g.stroke(); // lit seam edge
        if (Math.random() < 0.55) {
          g.fillStyle = 'rgba(25,30,42,.45)';
          for (let i = 9; i < w - 5; i += 11) { g.fillRect(x + i, y + 4, 1.8, 1.8); g.fillRect(x + i, y + h - 6, 1.8, 1.8); }
        }
        const kind = Math.random();
        if (w > 60 && h > 40 && kind > 0.985) { // louvred vent (rare: they stand out on the silver)
          g.fillStyle = 'rgba(40,46,62,.5)';
          for (let i = 0; i < 5; i++) g.fillRect(x + w * 0.25, y + h * 0.28 + i * h * 0.1, w * 0.5, h * 0.045);
        } else if (w > 50 && h > 50 && kind > 0.85) { // filler cap
          g.strokeStyle = 'rgba(25,30,42,.65)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x + w / 2, y + h / 2, 13, 0, Math.PI * 2); g.moveTo(x + w / 2 - 7, y + h / 2); g.lineTo(x + w / 2 + 7, y + h / 2); g.stroke();
        } else if (w > 70 && h > 40 && kind > 0.78) { // stencil
          g.fillStyle = 'rgba(200,70,20,.85)'; g.beginPath(); g.moveTo(x + 10, y + 22); g.lineTo(x + 16, y + 11); g.lineTo(x + 22, y + 22); g.fill();
          g.fillStyle = 'rgba(25,30,42,.6)'; g.font = '700 7px monospace'; g.fillText(pick(['RESCUE', 'GND HERE', 'NO PUSH', 'LOX', 'JACK PT', 'HYD 3000']), x + 26, y + 21);
        }
        if (w > 90 && h > 70 && kind < 0.2) {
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
    // grime streaked back along the airflow
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * N, y = Math.random() * N, l = 50 + Math.random() * 160, gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, 'rgba(30,32,45,.28)'); gr.addColorStop(1, 'rgba(30,32,45,0)');
      g.fillStyle = gr; g.fillRect(x, y, 2 + Math.random() * 6, l);
    }
  }, { repeat: true });
}

// the galactic band, as a latitude (rad) for a longitude fraction u — shared by the clouds and the stars
const bandLat = (u) => -(Math.sin(u * Math.PI * 2) * 0.16 + Math.sin(u * Math.PI * 6 + 1) * 0.04) * Math.PI;
// deep-space backdrop: nebula clouds along the band (equirect; the stars are points, see createScene).
// Drawn once on the GPU into a half-float target: layering faint canvas gradients left a woven
// pattern in the sky, because 8 bits can't hold them.
function nebulaTexture(gl, W) {
  const rt = new THREE.WebGLRenderTarget(W, W / 2, { type: THREE.HalfFloatType, depthBuffer: false });
  rt.texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; varying vec2 vUv;
      float h(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * n(p); p = p.yzx * 2.03 + 7.1; a *= .5; } return s; }
      void main(){
        const float PI = 3.14159265;
        float lon = (vUv.x - .5) * 2. * PI, lat = (vUv.y - .5) * PI;
        vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)) + 20.;
        float band = -(sin(vUv.x * PI * 2.) * .16 + sin(vUv.x * PI * 6. + 1.) * .04) * PI; // = bandLat
        vec3 w = vec3(fbm(d * 2.2), fbm(d * 2.2 + 9.), fbm(d * 2.2 + 17.)) - .5;
        float cloud = smoothstep(.36, .78, fbm(d * 2.6 + w * 2.4));
        float fine = fbm(d * 7. + w * 4.);
        float near = exp(-pow((lat - band) / .5, 2.));
        float hue = fbm(d * 1.7 + 40. + w);
        vec3 c = mix(vec3(.02, .30, .62), vec3(.30, .06, .72), smoothstep(.34, .46, hue));
        c = mix(c, vec3(.85, .07, .42), smoothstep(.46, .56, hue));
        c = mix(c, vec3(1., .32, .06), smoothstep(.57, .68, hue));
        vec3 col = vec3(.004, .005, .018) + c * cloud * (.34 + .66 * near) * (.35 + fine) * .62;
        col += vec3(.9, .55, .75) * pow(cloud * near * fine, 3.) * 1.2;          // hot cores
        col *= 1. - .8 * near * smoothstep(.52, .68, fbm(d * 4. + 70. + w * 3.)); // dust lanes
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const quad = new FullScreenQuad(mat);
  gl.setRenderTarget(rt); quad.render(gl); gl.setRenderTarget(null);
  quad.dispose(); mat.dispose();
  return rt.texture;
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
      const z = p[2] ?? s.z; // a point can have its own z (raked lips)
      pos.push(p[0], p[1], z); uv.push(acc * uvk, z * uvk);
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

// The body: rounded sections, splined along z. Each one is a flat belly, a belly corner (an rx × ry
// ellipse), a straight side up to ys, then one big rounded shoulder over to the flat strip of the spine:
//   [z, half-width, ys: shoulder start, yt: top, tw: half-width of the flat top, yb: belly, rx, ry]
const FORE_BODY = [
  [-10600, 8, -60, -54, 0, -66, 8, 6], [-10420, 72, -60, -6, 6, -118, 72, 56], [-10000, 165, -60, 55, 15, -180, 165, 116],
  [-9400, 265, -58, 115, 25, -235, 260, 170], [-8500, 390, -52, 190, 45, -300, 380, 240], [-7400, 525, -45, 270, 75, -360, 500, 300],
  [-6200, 655, -35, 340, 120, -410, 610, 360], [-5000, 780, -25, 400, 210, -445, 690, 400], [-4000, 860, -10, 445, 330, -465, 720, 420],
  [-3300, 900, 0, 470, 430, -480, 720, 440], [-2400, 930, 0, 470, 470, -478, 720, 440], [-1500, 930, 0, 420, 430, -440, 720, 420],
];
// starts as the intake lips around the forebody. Flat where the screens are: the top at 480, the belly at -600
const MID_BODY = [
  [-3350, 1200, 5, 440, 430, -465, 420, 420], [-2600, 1230, 10, 475, 555, -515, 440, 480], [-1500, 1230, 10, 480, 575, -565, 440, 535],
  [500, 1230, 10, 480, 575, -600, 440, 570], [2000, 1230, 10, 480, 575, -600, 440, 570], [3000, 1210, 5, 480, 575, -580, 460, 550],
  [4500, 1170, 0, 480, 575, -530, 540, 500], [5600, 1120, -5, 450, 400, -490, 570, 460], [6600, 1060, -20, 400, 230, -450, 580, 410],
  [7100, 1000, -30, 350, 150, -420, 560, 370],
];
// value at z on a monotone cubic through the rows: smooth, and it can't bulge past them
function rowAt(P, z) {
  let i = 0;
  while (i < P.length - 2 && P[i + 1][0] < z) i++;
  const h = P[i + 1][0] - P[i][0], u = clamp((z - P[i][0]) / h, 0, 1), u2 = u * u, u3 = u2 * u;
  const slope = (k, c) => (P[k + 1][c] - P[k][c]) / (P[k + 1][0] - P[k][0]);
  const tan = (k, c) => {
    if (k === 0) return slope(0, c);
    if (k === P.length - 1) return slope(k - 1, c);
    const a = slope(k - 1, c), b = slope(k, c);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  return P[i].map((v, c) => (c === 0 ? z : (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * tan(i, c) + (3 * u2 - 2 * u3) * P[i + 1][c] + (u3 - u2) * h * tan(i + 1, c)));
}
const bodyAt = (z) => { const [, w, ys, yt, tw, yb, rx, ry] = rowAt(z < -3350 ? FORE_BODY : MID_BODY, z); return { w, ys, yt, tw, yb, rx, ry }; };
// the section as points, counter-clockwise seen from +Z; `grow` pushes it outward a touch
function bodyRing([, w, ys, yt, tw, yb, rx, ry], grow = 0) {
  const half = [], B = 8, T = 14;
  for (let i = 0; i <= B; i++) { const a = (i / B - 1) * Math.PI / 2; half.push([w - rx + Math.cos(a) * (rx + grow), yb + ry + Math.sin(a) * (ry + grow)]); }
  for (let i = 0; i <= T; i++) { const a = (i / T) * Math.PI / 2; half.push([tw + Math.cos(a) * (w - tw + grow), ys + Math.sin(a) * (yt - ys + grow)]); }
  return [...half, ...half.map(([x, y]) => [-x, y]).reverse()];
}
// part of a body skin: ring points i0…i1 (wrapping round), so one body can wear two paints without overlapping
function skin(secs, i0, i1) {
  const pos = [], uv = [], idx = [], R = i1 - i0 + 1, n = secs[0].pts.length;
  for (const q of secs) for (let i = i0, acc = 0; i <= i1; i++) {
    const p = q.pts[i % n], o = q.pts[(i + n - 1) % n], z = p[2] ?? q.z;
    if (i > i0) acc += Math.hypot(p[0] - o[0], p[1] - o[1]);
    pos.push(p[0], p[1], z); uv.push(acc / 2000, z / 2000);
  }
  for (let k = 0; k < secs.length - 1; k++) for (let i = 0; i < R - 1; i++) { const a = k * R + i, c = a + R; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const zs = (a, b, step) => Array.from({ length: Math.ceil((b - a) / step) + 1 }, (_, i) => Math.min(b, a + i * step));

/* ===================================================================== the jet */
// comic outline: the airframe drawn again slightly inflated, back faces only, so just its edge shows.
// Two shells: an ink line around every part, and a wider shaded rim pushed to the back of the
// depth range, so it only shows against the sky (black ink alone would vanish there).
// The shells need one shared normal per corner; with the faceted ones they'd split open at the edges.
function shellGeometry(list) {
  const geos = list.map((src) => {
    const g = new THREE.BufferGeometry(), P = src.attributes.position, N = new Float32Array(P.count * 3), sum = new Map(), keys = [];
    g.setAttribute('position', P.clone());
    const v = [0, 1, 2].map(() => new THREE.Vector3()), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let i = 0; i < P.count; i += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(P, i + k));
      fn.crossVectors(e1.subVectors(v[1], v[0]), e2.subVectors(v[2], v[0]));
      const flat = fn.lengthSq() < 1e-6; // degenerate sliver: no direction to add
      fn.normalize();
      for (let k = 0; k < 3; k++) {
        const key = `${Math.round(v[k].x * 10)},${Math.round(v[k].y * 10)},${Math.round(v[k].z * 10)}`;
        keys.push(key);
        if (!sum.has(key)) sum.set(key, new THREE.Vector3());
        // weighted by the corner's angle, so how a face was cut into triangles doesn't matter
        if (!flat) sum.get(key).addScaledVector(fn, e1.subVectors(v[(k + 1) % 3], v[k]).angleTo(e2.subVectors(v[(k + 2) % 3], v[k])));
      }
    }
    for (const n of sum.values()) n.normalize();
    keys.forEach((key, i) => sum.get(key).toArray(N, i * 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    return g;
  });
  return mergeGeometries(geos);
}
function outline(list) {
  const geo = shellGeometry(list), pxSize = { value: 0.002 }; // world units per screen px, per unit of distance (set in resize)
  const shell = (px, cap, sky, frag) => new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { pxSize },
    // a steady width on screen, capped in world units so a far-off jet isn't all outline
    vertexShader: `uniform float pxSize; varying vec3 vN;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.);
        vN = normalize(mat3(modelMatrix) * normal + vec3(0., 1e-5, 0.));
        mv.xyz += normalMatrix * normal * min(${px} * pxSize * max(-mv.z, 0.), ${cap});
        gl_Position = projectionMatrix * mv;
        ${sky ? 'gl_Position.z = .99995 * gl_Position.w; /* behind the jet, in front of the planet and stars */' : ''} }`,
    fragmentShader: `varying vec3 vN; void main(){ ${frag} }`,
  }));
  return {
    pxSize,
    meshes: [
      shell('2.6', '60.', false, 'gl_FragColor = vec4(.003, .003, .012, 1.);'),
      shell('5.4', '125.', true, `float l = dot(normalize(vN), normalize(vec3(.5, .8, .2)));
        vec3 c = mix(vec3(.16, .07, .62), vec3(.12, .42, .85), smoothstep(-.35, -.25, l)); // stepped, like cel shading
        gl_FragColor = vec4(mix(c, vec3(.5, .88, .92), smoothstep(.3, .4, l)), 1.);`),
    ],
  };
}

function buildJet() {
  const jet = new THREE.Group();
  const panel = panelTexture(matchMedia('(pointer: coarse)').matches ? 1024 : 2048);
  const M = {
    hull: new THREE.MeshStandardMaterial({ color: 0xc6ccd6, map: panel, metalness: 0.24, roughness: 0.64 }),
    belly: new THREE.MeshStandardMaterial({ color: 0x343b4e, map: panel, metalness: 0.5, roughness: 0.5 }), // charcoal underside
    dark: new THREE.MeshStandardMaterial({ color: 0x4b5468, map: panel, metalness: 0.6, roughness: 0.48 }),
    nozzle: new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide }),
    accent: new THREE.MeshStandardMaterial({ color: 0xff5a1f, metalness: 0.15, roughness: 0.4 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2b3350, metalness: 0.6, roughness: 0.48 }), // parts too fine for the comic outline, which would swallow them
    white: new THREE.MeshStandardMaterial({ color: 0xdfe4ec, metalness: 0.25, roughness: 0.45 }),
    voidm: new THREE.MeshBasicMaterial({ color: 0x020307, side: THREE.DoubleSide }),
    cyan: new THREE.MeshBasicMaterial({ color: glowColor(0x5ef0ff, 2.4) }),
    ember: new THREE.MeshBasicMaterial({ color: glowColor(0xff7a2a, 2.6) }),
  };
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xb8701c, metalness: 0.95, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04,
    iridescence: 1, iridescenceIOR: 1.7, envMapIntensity: 2.4,
  });
  const buckets = {}, FLAT = new Set(['hull', 'dark', 'nozzle', 'accent', 'trim']);
  const put = (key, g, mirror = false) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    // faceted look: bake one normal per triangle (shader-side flatShading can go NaN on edge-on faces, and bloom spreads it)
    if (!g.attributes.normal || FLAT.has(key)) g.computeVertexNormals(); // (belly skin arrives with smooth normals)
    if (key === 'hull') g = toCreasedNormals(g, 38 * D2R); // skin: smooth curves, crisp edges
    (buckets[key] ||= []).push(g);
    if (mirror) buckets[key].push(mirrorX(g));
  };
  const both = (key, g) => put(key, g, true);

  /* ---- body */
  const section = (P, z, grow) => ({ z, pts: bodyRing(rowAt(P, z), grow) });
  const egg = (x, y, z, a, b, c) => new THREE.SphereGeometry(1, 20, 14).rotateX(Math.PI / 2).scale(a, b, c).translate(x, y, z); // streamlined blister
  // silver over charcoal, plus markings. `marks`: [paint, i0, i1] on the silver half's ring points, mirrored to the other side
  const wear = (secs, marks = []) => {
    put('belly', skin(secs, 37, 58));
    const all = [...marks, ...marks.map(([k, a, b]) => [k, 47 - b, 47 - a])].sort((a, b) => a[1] - b[1]);
    let at = 10;
    for (const [k, a, b] of all) {
      if (a > at) put(at === 23 && a === 24 ? k : 'hull', skin(secs, at, a)); // 23–24 is the centre line: a mark that reaches it carries across
      put(k, skin(secs, a, b)); at = b;
    }
    put('hull', skin(secs, at, 37));
  };
  const fore = (zz) => zz.map((z) => section(FORE_BODY, z));
  wear(fore(zs(-10600, -9200, 100)));
  wear(fore(zs(-9200, -6800, 150)), [['accent', 13, 14], ['belly', 19, 23]]); // orange cheat line; dark anti-glare panel ahead of the canopy
  wear(fore(zs(-6800, -3600, 200)), [['accent', 13, 14]]);
  wear(fore(zs(-3600, -1500, 210)));
  {
    // the intakes are the gap between the forebody and the front edge of the mid body, raked back toward the outside
    const rake = (x) => clamp((Math.abs(x) - 780) / 420, 0, 1) * 420;
    const mid = [-3350, ...zs(-2850, 7100, 250)].map((z, i) => {
      const q = section(MID_BODY, z);
      return i ? q : { z, pts: q.pts.map(([x, y]) => [x, y, z + rake(x)]) };
    });
    wear(mid, [['belly', 15, 17], ['accent', 17, 18], ['belly', 21, 23]]);
    put('dark', loft([section(MID_BODY, 7099), section(MID_BODY, 7100)], { cap0: false }));
    // inside of the ducts, and the dark at the end of them
    put('voidm', loft([{ z: -3350, pts: bodyRing(rowAt(MID_BODY, -3350), -16).map(([x, y]) => [x, y, -3340 + rake(x)]) }, section(MID_BODY, -2500, -30)], { cap0: false }));
    // rounded lips, and the bump that sits in front of each duct on the body side
    const edge = mid[0].pts.filter(([x, y]) => x > 850 && y < 390).map((q) => new THREE.Vector3(...q));
    both('accent', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 48, 16, 8));
    both('hull', egg(860, -50, -3150, 130, 230, 750));
  }
  // chines: a knife edge down each side of the nose, splitting the two paints, with a light line on it
  {
    const out = (z) => 210 * Math.sin(Math.PI * clamp((z + 9300) / 6700, 0, 1)) ** 0.7;
    const at = (z) => { const { w, ys } = bodyAt(Math.min(z, -3351)); return { w, ys, x: w + out(z) }; };
    both('hull', loft(zs(-9250, -2650, 200).map((z) => { const { w, ys, x } = at(z); return { z, pts: [[x, ys], [w - 30, ys + 90], [w - 120, ys], [w - 30, ys - 70]] }; })));
    for (let z = -8700; z < -5700; z += 200) {
      const p = at(z), q = at(z + 200);
      both('cyan', beamGeo(new THREE.Vector3(p.x + 4, p.ys, z), new THREE.Vector3(q.x + 4, q.ys, z + 200), 11));
    }
  }
  // engine humps: two long muscles from the canopy to the nozzles, with glowing gills; the screens on the back sit in the channel between them
  {
    const HUMP = [[-2100, 30, 20, 420], [-1400, 180, 180, 410], [0, 230, 265, 400], [1800, 265, 330, 385], [3500, 290, 375, 360], [5200, 300, 350, 300], [6300, 320, 335, 170], [7000, 400, 400, 20]];
    both('hull', loft(zs(-2100, 7000, 220).map((z) => { const [, a, b, y] = rowAt(HUMP, z); return { z, pts: Array.from({ length: 24 }, (_, i) => { const t = (i / 24) * Math.PI * 2; return [lerp(850, 620, clamp((z - 5200) / 1800, 0, 1)) + Math.cos(t) * a, y + Math.sin(t) * b]; }) }; })));
    for (let i = 0; i < 7; i++) {
      const z = 2750 + i * 150, [, , b, y] = rowAt(HUMP, z);
      for (const sx of [-1, 1]) {
        put('dark', new THREE.BoxGeometry(150, 24, 66).rotateY(sx * 0.35).translate(sx * 850, y + b - 11, z));
        put('ember', new THREE.BoxGeometry(110, 6, 18).rotateY(sx * 0.35).translate(sx * 850, y + b + 1, z));
      }
    }
  }
  // shoulder scoops behind the canopy
  both('hull', egg(-850, 440, -1950, 160, 135, 760));
  both('voidm', egg(-850, 480, -2520, 98, 66, 110));
  both('accent', new THREE.TorusGeometry(1, 0.13, 8, 28).scale(98, 68, 90).translate(-850, 480, -2550));
  // guns in the wing roots: shroud, barrel, muzzle
  both('dark', egg(-1600, 15, -1150, 85, 85, 800));
  both('nozzle', new THREE.CylinderGeometry(30, 34, 1500, 12).rotateX(Math.PI / 2).translate(-1600, 15, -2150));
  for (const z of [-2860, -2780, -2350]) both('dark', new THREE.CylinderGeometry(46, 46, 44, 12).rotateX(Math.PI / 2).translate(-1600, 15, z));
  // fillets where the wing meets the body, above and below
  {
    const up = [], down = [];
    for (const z of zs(-2300, 5000, 250)) {
      const k = Math.sin(Math.PI * clamp((z + 2500) / 7700, 0, 1)) ** 0.8, w = bodyAt(z).w;
      up.push({ z, pts: [[w + 380 * k, 66], [w + 200 * k, 84 + 8 * k], [w + 60 * k, 90 + 45 * k], [w - 100, 90 + 130 * k], [w - 250, 50]] });
      down.push({ z, pts: [[w + 320 * k, -36], [w - 250, -20], [w - 70, -50 - 190 * k], [w + 40 * k, -50 - 80 * k], [w + 170 * k, -46 - 10 * k]] });
    }
    both('hull', loft(up)); both('hull', loft(down));
  }
  // spine: a crested ridge running off the canopy, and another between the two screens, ribbed with glowing vents
  {
    // [z, half-width, height above the back]
    const TURTLE = [[-3150, 210, 120], [-2750, 265, 165], [-2100, 200, 105], [-1330, 24, 4]];
    const RIDGE = [[-480, 16, 4], [250, 190, 130], [1150, 300, 300], [2100, 290, 285], [2900, 160, 130], [3395, 16, 4]];
    const crest = (P, z, g = 0) => {
      const [, a, h] = rowAt(P, z), half = [[a + g, 462], [a * 0.8 + g, 470 + h * 0.4], [a * 0.46 + g, 470 + h * 0.8 + g], [a * 0.13, 470 + h + g]];
      return { z, pts: [...half, ...half.map(([x, y]) => [-x, y]).reverse()] };
    };
    put('hull', loft(zs(-3150, -1330, 130).map((z) => crest(TURTLE, z))));
    put('hull', loft(zs(-480, 3395, 155).map((z) => crest(RIDGE, z))));
    for (let z = 620; z <= 2420; z += 300) {
      put('dark', loft([crest(RIDGE, z, 7), crest(RIDGE, z + 110, 7)]));
      put('ember', loft([crest(RIDGE, z + 42, 10), crest(RIDGE, z + 68, 10)]));
    }
    const top = (P, z) => new THREE.Vector3(0, 470 + rowAt(P, z)[2] + 6, z);
    for (let z = -2350; z < -1500; z += 170) put('cyan', beamGeo(top(TURTLE, z), top(TURTLE, z + 170), 12));
  }

  // keel: a sharp-edged ridge under the belly, in front of the screen and behind it, ending in a spike between the engines
  {
    const keel = (P, step) => loft(zs(P[0][0], P.at(-1)[0], step).map((z) => {
      const [, a, h, y] = rowAt(P, z), half = [[a * 0.12, y - h], [a * 0.5, y - h * 0.55], [a, y + 24]];
      return { z, pts: [...half, ...half.map(([x, v]) => [-x, v]).reverse()] };
    }));
    const yb = (z) => bodyAt(z).yb;
    put('belly', keel([[-5200, 12, 4, yb(-5200)], [-3600, 150, 75, yb(-3600)], [-1800, 230, 130, yb(-1800)], [-500, 170, 85, yb(-500)], [640, 12, 4, yb(640)]], 180));
    put('belly', keel([[1860, 12, 4, yb(1860)], [3200, 220, 120, yb(3200)], [4800, 260, 190, yb(4800)], [6200, 220, 200, -450], [7300, 150, 150, -330], [8300, 70, 60, -190], [9000, 6, 5, -110]], 200));
  }

  /* ---- canopy: a bubble that runs back into the spine */
  const CAN = [[-6900, 14, 8], [-6500, 170, 95], [-5950, 310, 225], [-5300, 400, 315], [-4600, 430, 335], [-3800, 415, 270], [-3100, 350, 150], [-2350, 240, 20]];
  const canPt = (z, cw, ch, a) => { const { ys, yt } = bodyAt(z), base = lerp(ys, yt, 0.45); return [Math.cos(a) * cw, base + Math.sin(a) * (yt + ch - base)]; };
  const canAt = (z) => rowAt(CAN, z).slice(1);
  const canopy = loft(zs(-6900, -2350, 150).map((z) => { const [cw, ch] = canAt(z); return { z, pts: Array.from({ length: 25 }, (_, i) => canPt(z, cw, ch, (i / 24) * Math.PI)) }; }));
  jet.add(new THREE.Mesh(canopy, glass));
  for (const z of [-5350, -3700]) {
    const [cw, ch] = canAt(z);
    const pts = Array.from({ length: 17 }, (_, i) => new THREE.Vector3(...canPt(z, cw + 5, ch + 5, (0.06 + (i / 16) * 0.88) * Math.PI), z));
    put('dark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 18, 6));
  }

  /* ---- wings (left, mirrored) */
  // a long root extension starting by the intake, a swept main panel, and tips raked out to a point
  // (notched halfway out: a dogtooth; the trailing edge is a zigzag, the way stealth aircraft cut theirs)
  const TE = [[-6600, 4750], [-5500, 5480], [-4300, 4800], [-2800, 5720], [-1050, 5050]];
  const wingPts = [[-1150, -2700], [-1480, -1500], [-2100, -100], [-4760, 2151], [-4860, 1990], [-8300, 5250], [-8950, 6350], ...TE];
  const wingLE = (x) => (x > -4860 ? -100 - (x + 2100) * 0.846 : 1990 - (x + 4860) * 0.947);
  const wingTE = (x) => { let i = 0; while (i < TE.length - 2 && TE[i + 1][0] < x) i++; const [a, b] = [TE[i], TE[i + 1]]; return lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0])); };
  {
    const wg = new THREE.ExtrudeGeometry(new THREE.Shape(wingPts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: WT - 50, bevelEnabled: true, bevelThickness: 25, bevelSize: 25, bevelSegments: 1 });
    scaleUV(wg, 1 / 2000).rotateX(Math.PI / 2).translate(0, WY + WT - 25, 0);
    both('belly', wg);
    const ym = WY + WT / 2;
    // orange leading edge, ground to a knife: a wedge whose corners are mitred where the sweep changes
    {
      const L = wingPts.slice(0, 7).map(([x, z]) => new THREE.Vector3(x, ym, z)), up = new THREE.Vector3(0, 1, 0), tri = [];
      const out = L.slice(1).map((p, i) => new THREE.Vector3().crossVectors(up, p.clone().sub(L[i])).normalize().multiplyScalar(-1));
      const ring = L.map((p, i) => {
        const n = (out[i - 1] || out[i]).clone().add(out[i] || out[i - 1]).normalize(), back = p.clone().addScaledVector(n, -40);
        return [back.clone().setY(ym + WT / 2 + 5), p.clone().addScaledVector(n, i === L.length - 1 ? 20 : 170), back.clone().setY(ym - WT / 2 - 5)];
      });
      // keep each triangle facing `dir`, whichever way it was listed
      const face = (p, q, w, dir) => { const n = q.clone().sub(p).cross(w.clone().sub(p)); tri.push(...(n.dot(dir) > 0 ? [p, q, w] : [p, w, q])); };
      const down = up.clone().negate();
      for (let i = 0; i < ring.length - 1; i++) {
        const [t0, f0, b0] = ring[i], [t1, f1, b1] = ring[i + 1];
        face(t0, f0, t1, up); face(f0, f1, t1, up); face(b0, f0, b1, down); face(f0, f1, b1, down);
      }
      face(...ring[0], L[0].clone().sub(L[1])); face(...ring.at(-1), L.at(-1).clone().sub(L.at(-2)));
      both('accent', new THREE.BufferGeometry().setFromPoints(tri));
    }
    // control surfaces along the trailing edge
    const slab = (x0, x1, depth) => {
      const a = new THREE.Vector3(x0, ym, wingTE(x0) - depth / 2), b = new THREE.Vector3(x1, ym, wingTE(x1) - depth / 2);
      both('dark', beamGeo(a, b, WT + 8, depth));
    };
    const FLAPS = [[-6400, -5620], [-5380, -4420], [-4180, -2920], [-2680, -1750]];
    for (const [a, b] of FLAPS) slab(b, a, 360);
    // armour: the wing's own skin is charcoal, with bevelled silver plates standing off it round the screens
    for (const pts of [
      [[-1690, -800], [-2130, 190], [-2960, 890], [-2960, 2250], [-2560, 2650], [-2560, 3950], [-2250, 4500], [-1690, 4300]],
      [[-3090, 1000], [-4620, 2290], [-4620, 2450], [-3700, 2450], [-3560, 2310], [-3090, 2310]],
      [[-2690, 3780], [-4560, 3780], [-4660, 4080], [-4300, 4230], [-2860, 4830], [-2690, 4700]],
      [[-4840, 2330], [-5560, 3010], [-5400, 3180], [-5400, 4400], [-4840, 4160]],
      [[-5680, 3120], [-7950, 5270], [-8330, 5780], [-6650, 4330], [-5540, 4780], [-5540, 3260]],
    ]) {
      const pg = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: 10, bevelEnabled: true, bevelThickness: 11, bevelSize: 16, bevelOffset: -16, bevelSegments: 1 });
      both('hull', scaleUV(pg, 1 / 2000).rotateX(Math.PI / 2).translate(0, WY + WT + 21, 0));
    }
    // light strip ahead of the flaps
    for (const [a, b] of FLAPS) both('cyan', beamGeo(new THREE.Vector3(a, WY + WT + 6, wingTE(a) - 410), new THREE.Vector3(b, WY + WT + 6, wingTE(b) - 410), 12, 24));
    // flap-track fairings under the trailing edge
    for (const x of [-2700, -4200, -5700]) both('hull', new THREE.SphereGeometry(1, 10, 8).scale(62, 78, 620).translate(x, WY - 24, wingTE(x) - 260));
    // vortex generators behind the leading edge, static wicks on the trailing edge
    for (let x = -5000; x >= -6400; x -= 200) both('trim', new THREE.BoxGeometry(8, 56, 130).rotateY(0.3).translate(x, WY + WT + 46, wingLE(x) + 400));
    for (const x of [-4400, -4900, -5400, -5900, -6400]) both('trim', new THREE.CylinderGeometry(3, 7, 300, 6).rotateX(Math.PI / 2).translate(x, ym, wingTE(x) + 140));
    // all-moving tailplanes, on streamlined booms beside the engines
    const tg = new THREE.ExtrudeGeometry(new THREE.Shape([[-950, 5800], [-4550, 8080], [-4980, 8900], [-2750, 7930], [-1230, 8100], [-1150, 7100]].map(([x, z]) => new THREE.Vector2(x, z))), { depth: 36, bevelEnabled: true, bevelThickness: 18, bevelSize: 50, bevelSegments: 2 });
    scaleUV(tg, 1 / 2000).rotateX(Math.PI / 2).translate(0, 0, 0);
    both('hull', tg);
    both('hull', egg(-1060, -20, 6500, 130, 120, 1500));
    // canards: swept to a point
    const cg = new THREE.ExtrudeGeometry(new THREE.Shape([[-600, -5700], [-2800, -3830], [-3050, -3380], [-1750, -4150], [-600, -4250]].map(([x, z]) => new THREE.Vector2(x, z))), { depth: 26, bevelEnabled: true, bevelThickness: 14, bevelSize: 40, bevelSegments: 2 });
    scaleUV(cg, 1 / 2000).rotateX(Math.PI / 2).translate(0, 110, 0);
    both('hull', cg);
    // missiles on pylons
    const missile = (x, z, len) => {
      const r = 75, y = WY - 260, body = len * 0.78;
      both('white', new THREE.CylinderGeometry(r, r, body, 20).rotateX(Math.PI / 2).translate(x, y, z));
      both('white', new THREE.ConeGeometry(r, len * 0.2, 20).rotateX(-Math.PI / 2).translate(x, y, z - body / 2 - len * 0.1));
      both('accent', new THREE.CylinderGeometry(r + 3, r + 3, 60, 20).rotateX(Math.PI / 2).translate(x, y, z - body / 2 + 160));
      both('dark', new THREE.CylinderGeometry(r * 0.8, r * 0.6, 90, 16).rotateX(Math.PI / 2).translate(x, y, z + body / 2 + 45));
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        for (const [zz, len2, h] of [[z + body / 2 - 120, 240, 150], [z - body * 0.1, 380, 60]]) {
          both('dark', new THREE.BoxGeometry(8, h, len2).translate(0, r + h / 2, 0).rotateZ(a).translate(x, y, zz));
        }
      }
      both('dark', egg(x, WY - 90, z, 26, 130, len * 0.36)); // pylon
    };
    missile(-2400, 2300, 2000);
    missile(-5300, 3500, 1800);
  }

  /* ---- twin canted tail fins */
  const finM = (sx) => new THREE.Matrix4().compose(new THREE.Vector3(sx * 880, 170, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -sx * 22 * D2R), new THREE.Vector3(1, 1, 1));
  {
    const fg = new THREE.ExtrudeGeometry(new THREE.Shape([[3950, 0], [6500, 2550], [7750, 3150], [7180, 1200], [7150, 0]].map(([z, y]) => new THREE.Vector2(z, y))), { depth: 40, bevelEnabled: true, bevelThickness: 25, bevelSize: 80, bevelSegments: 1 });
    scaleUV(fg, 1 / 2000).rotateY(-Math.PI / 2).translate(20, 0, 0);
    // charcoal fin tips, and swept ventral fins underneath
    const tipg = new THREE.ExtrudeGeometry(new THREE.Shape([[6210, 2190], [6500, 2550], [7750, 3150], [7470, 2190]].map(([z, y]) => new THREE.Vector2(z, y))), { depth: 52, bevelEnabled: true, bevelThickness: 25, bevelSize: 88, bevelSegments: 1 });
    scaleUV(tipg, 1 / 2000).rotateY(-Math.PI / 2).translate(26, 0, 0);
    const vg = new THREE.ExtrudeGeometry(new THREE.Shape([[4200, 0], [6900, -1080], [7500, -1250], [6550, 0]].map(([z, y]) => new THREE.Vector2(z, y))), { depth: 24, bevelEnabled: true, bevelThickness: 14, bevelSize: 45, bevelSegments: 1 });
    scaleUV(vg, 1 / 2000).rotateY(-Math.PI / 2).translate(12, 0, 0);
    for (const sx of [-1, 1]) {
      const m = finM(sx);
      put('hull', fg.clone().applyMatrix4(m));
      put('dark', tipg.clone().applyMatrix4(m));
      put('belly', vg.clone().rotateZ(sx * 30 * D2R).translate(sx * 880, -330, 0));
      put('hull', egg(0, 190, 5900, 105, 130, 1750).applyMatrix4(m)); // root fairing
      for (const y of [500, 900, 1300]) put('trim', new THREE.CylinderGeometry(3, 7, 260, 6).rotateX(Math.PI / 2).translate(0, y, 7370).applyMatrix4(m));
      put('dark', beamGeo(new THREE.Vector3(0, 330, 7030), new THREE.Vector3(0, 1180, 7030), 74, 340).applyMatrix4(m));
      put('cyan', beamGeo(new THREE.Vector3(0, 2670, 6560), new THREE.Vector3(0, 3215, 7700), 20, 16).applyMatrix4(m));
      put('accent', beamGeo(new THREE.Vector3(0, 2100, 6060), new THREE.Vector3(0, 2100, 7330), 96, 80).applyMatrix4(m));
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
      put('belly', new THREE.CylinderGeometry(470, 470, 3000, 12).rotateX(Math.PI / 2).translate(x, y, 5500));
      put('belly', new THREE.CylinderGeometry(470, 60, 1200, 12).rotateX(-Math.PI / 2).translate(x, y, 3400));
      put('nozzle', nozzle.clone().translate(x, y, 6950));
      // overlapping petals round the nozzle, and clamp bands along the nacelle
      for (let k = 0; k < 18; k++) put('nozzle', new THREE.BoxGeometry(k % 2 ? 150 : 120, 22, 660).rotateX(0.085).translate(0, k % 2 ? 474 : 486, 7370).rotateZ((k / 18) * Math.PI * 2).translate(x, y, 0));
      for (let k = 0; k < 14; k++) put('nozzle', new THREE.ConeGeometry(82, 230, 4).rotateY(Math.PI / 4).scale(1, 1, 0.22).rotateX(Math.PI / 2).translate(0, 418, 7850).rotateZ((k / 14) * Math.PI * 2).translate(x, y, 0)); // sawtooth rim
      for (const z of [5100, 5900, 6700]) put('dark', new THREE.TorusGeometry(470, 13, 6, 24).translate(x, y, z));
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
      const light = new THREE.PointLight(0x5aa8ff, 1.1, 9000, 0); light.position.set(x, y, 8300); jet.add(light);
      engines.push({ plume, cones, diamonds, light, ph: sx * 1.7 });
    }
  }

  // tail sting between the engines
  put('dark', new THREE.ConeGeometry(140, 1200, 12).rotateX(Math.PI / 2).translate(0, 20, 7500));
  put('accent', new THREE.CylinderGeometry(112, 119, 70, 8).rotateX(Math.PI / 2).translate(0, 20, 7165));

  /* ---- greebles */
  // radome: the dark nose cone, with its joint ring
  put('dark', toCreasedNormals(loft(zs(-10600, -9300, 100).map((z) => section(FORE_BODY, z, 4))), 38 * D2R));
  put('accent', loft([section(FORE_BODY, -9295, 5), section(FORE_BODY, -9240, 5)]));
  // air-data probes and an infrared eye by the nose
  {
    const { w, ys } = bodyAt(-8600);
    both('trim', new THREE.CylinderGeometry(4, 9, 260, 8).rotateX(-Math.PI / 2).translate(-(w + 50), ys + 40, -8700));
    both('trim', new THREE.BoxGeometry(80, 12, 50).translate(-(w + 15), ys + 40, -8590));
    const t = bodyAt(-7350).yt;
    put('dark', egg(0, t + 8, -7350, 60, 58, 90));
    put('cyan', new THREE.CylinderGeometry(20, 20, 14, 12).rotateX(Math.PI / 2).translate(0, t + 24, -7436));
  }
  // swept blade antennas
  const blade = (h) => scaleUV(new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [150, h], [230, h], [260, 0]].map(([z, y]) => new THREE.Vector2(z, y))), { depth: 6, bevelEnabled: true, bevelThickness: 5, bevelSize: 8, bevelSegments: 1 }), 1 / 2000).rotateY(-Math.PI / 2).translate(3, 0, 0);
  put('dark', blade(170).translate(0, 640, 2560));
  put('dark', mirrorX(blade(170)).rotateZ(Math.PI).translate(0, bodyAt(-4500).yb + 20, -4500));
  // sensor window faired into the chin
  {
    const { yb } = bodyAt(-6300);
    put('dark', egg(0, yb + 10, -6300, 150, 95, 300));
    put('cyan', egg(0, yb - 25, -6510, 62, 40, 70));
  }
  // pitot boom
  put('dark', new THREE.CylinderGeometry(9, 4, 420, 8).rotateX(Math.PI / 2).translate(0, -60, -10790));

  // merge everything per material
  const meshes = {};
  for (const [k, list] of Object.entries(buckets)) { meshes[k] = new THREE.Mesh(mergeGeometries(list), M[k]); jet.add(meshes[k]); }
  const ink = outline([...['hull', 'belly', 'dark', 'nozzle', 'accent', 'white'].flatMap((k) => buckets[k] || []), canopy.index ? canopy.toNonIndexed() : canopy]);
  jet.add(...ink.meshes);

  /* ---- decals */
  {
    const decal = (tex, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, metalness: 0.3, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    const finTex = textTexture(1024, 384, (g) => {
      g.fillStyle = '#ff6a2b';
      for (let i = 0; i < 3; i++) { g.beginPath(); const x = 40 + i * 70; g.moveTo(x, 70); g.lineTo(x + 50, 70); g.lineTo(x + 110, 190); g.lineTo(x + 50, 310); g.lineTo(x, 310); g.lineTo(x + 60, 190); g.fill(); }
      g.fillStyle = '#1d2333'; g.font = '900 170px Archivo, sans-serif'; g.fillText('JM-01', 300, 250);
      g.font = '600 34px monospace'; g.fillStyle = '#ff6a2b'; g.fillText('PERIHELION · DEEP RANGE INTERCEPTOR', 304, 320);
    });
    for (const sx of [-1, 1]) {
      const d = decal(finTex, 1250, 467);
      d.position.set(sx * 50, 1150, 6210); d.rotation.y = sx * Math.PI / 2;
      d.applyMatrix4(finM(sx)); jet.add(d);
    }
    // name along the sides
    const nameTex = textTexture(2048, 256, (g) => {
      g.fillStyle = '#1d2333'; g.font = '900 150px Archivo, sans-serif'; g.fillText('PERIHELION', 20, 175);
      g.fillStyle = '#ff6a2b'; g.fillRect(1030, 70, 980, 22); g.fillRect(1030, 120, 700, 10);
      g.font = '600 44px monospace'; g.fillText('JM-01 / 7th ORBITAL WING', 1030, 200);
    });
    for (const sx of [-1, 1]) {
      const d = decal(nameTex, 1500, 188), a = -25 * D2R; // on the curve of the intake's side, just under the root extension
      const N = new THREE.Vector3(sx * Math.cos(a), Math.sin(a), 0), U = new THREE.Vector3(-sx * Math.sin(a), Math.cos(a), 0);
      d.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(U, N), U, N));
      const q = bodyAt(-1750);
      d.position.set(sx * (q.w - q.rx + q.rx * Math.cos(a)), q.yb + q.ry + q.ry * Math.sin(a), -1750).addScaledVector(N, 14);
      jet.add(d);
    }
    // wing roundels + no-step markings
    const roundel = textTexture(512, 512, (g) => {
      g.lineWidth = 34; g.strokeStyle = '#ff6a2b'; g.beginPath(); g.arc(256, 256, 200, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 10; g.strokeStyle = '#1d2333'; g.beginPath(); g.ellipse(256, 256, 230, 80, -0.5, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#1d2333'; g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 50 : 120; g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r); }
      g.fill();
    });
    const nostep = textTexture(512, 128, (g) => { g.strokeStyle = '#1d2333'; g.lineWidth = 4; g.strokeRect(6, 6, 500, 116); g.fillStyle = '#1d2333'; g.font = '800 64px Archivo, sans-serif'; g.textAlign = 'center'; g.fillText('NO STEP', 256, 88); });
    for (const sx of [-1, 1]) {
      const r = decal(roundel, 620, 620); r.rotation.x = -Math.PI / 2; r.position.set(sx * 6020, WY + WT + 35, 3980); jet.add(r);
      const n = decal(nostep, 640, 160); n.rotation.x = -Math.PI / 2; n.position.set(sx * 2120, WY + WT + 35, 3300); jet.add(n);
    }
  }

  /* ---- lights you can see: nav (red port / green starboard), tail strobes */
  const bulb = (hex, k, r) => new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: glowColor(hex, k) }));
  const nav = [bulb(0xff2a2a, 4, 55), bulb(0x2aff7a, 4, 55)];
  nav[0].position.set(-8930, WY + WT / 2, 6370); nav[1].position.set(8930, WY + WT / 2, 6370);
  jet.add(...nav);
  const strobes = [-1, 1].map((sx) => { const s = bulb(0xffffff, 6, 40); s.position.set(0, 3240, 7800).applyMatrix4(finM(sx)); jet.add(s); return s; });

  return { jet, engines, strobes, inkPx: ink.pxSize };
}

/* ===================================================================== scene */
export function createScene({ faces, order, labels = [], reduceMotion, onPick, onArrive }) {
  const root = document.getElementById('world');
  let pilot = null, pilotOn = false; // the game (src/game), and whether someone is flying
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
  const sky = nebulaTexture(gl, 2048) /* it's soft cloud; three turns this into a cube map, so doubling it costs 4x the memory traffic */;
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundIntensity = 0.9;
  const pmrem = new THREE.PMREMGenerator(gl);
  scene.environment = pmrem.fromEquirectangular(sky).texture;
  scene.environmentIntensity = 1.15;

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
  const rim = new THREE.DirectionalLight(0x7fd8ff, 1.0); rim.position.set(-0.8, 0.25, -0.9); scene.add(rim);
  const bounce = new THREE.DirectionalLight(0xc4c6f0, 1.2); bounce.position.set(0.3, -1, 0.4); scene.add(bounce); // nebula glow from below
  scene.add(new THREE.HemisphereLight(0xb4b2e8, 0x4a4e74, 0.7));

  /* ---- the jet */
  const { jet, engines, strobes, inkPx } = buildJet();
  scene.add(jet);

  // speed streaks: dust lit up as it whips past (they live in the jet's frame)
  const STREAKS = lowPower ? 220 : 480;
  const DUST = [[0.75, 0.9, 1.2], [0.75, 0.9, 1.2], [0.4, 1.1, 1.25], [1.3, 0.5, 0.95], [1.3, 0.8, 0.4]]; // mostly ice, some colour
  const streakGeo = new THREE.BufferGeometry(), run = { value: 0 }, streakLen = { value: 4500 }, streakVis = { value: 1 };
  {
    // everything is set once; the vertex shader slides them past (run = distance flown), so nothing is re-uploaded per frame
    const pos = new Float32Array(STREAKS * 6), col = new Float32Array(STREAKS * 6), tail = new Float32Array(STREAKS * 2);
    for (let i = 0; i < STREAKS; i++) {
      let x, y;
      do { x = (Math.random() - 0.5) * 70000; y = (Math.random() - 0.5) * 40000; } while (Math.abs(x) < 10500 && Math.abs(y) < 5000);
      const z = Math.random() * 120000, b = 0.4 + Math.random() * 0.9, [cr, cg, cb] = DUST[(Math.random() * DUST.length) | 0];
      pos.set([x, y, z, x, y, z], i * 6); col.set([b * cr, b * cg, b * cb, 0, 0, 0], i * 6); tail[i * 2 + 1] = 1;
    }
    streakGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    streakGeo.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
  }
  const streaks = new THREE.LineSegments(streakGeo, new THREE.ShaderMaterial({
    uniforms: { run, streakLen, streakVis }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: `attribute vec3 color; attribute float tail; uniform float run, streakLen, streakVis; varying vec3 vC;
      void main(){ vC = color * streakVis; vec3 p = position; p.z = mod(p.z + run, 120000.) - 90000. - tail * streakLen; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
  }));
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
    const [acc, acc2] = THEME[id];
    const rimMat = new THREE.MeshBasicMaterial({ color: glowColor(acc, 0.6) });
    const ledMat = new THREE.MeshBasicMaterial({ color: glowColor(0xff3030, 2.5) });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x161a22, metalness: 0.7, roughness: 0.45 });
    const accM = new THREE.MeshStandardMaterial({ color: acc2, metalness: 0.2, roughness: 0.6 });
    // standby card: what the glass shows until the screen powers on
    const hex = '#' + acc.toString(16).padStart(6, '0');
    const standby = textTexture(512, Math.round(512 * H / W), (g, w, h) => {
      g.fillStyle = '#080a18'; g.fillRect(0, 0, w, h);
      g.globalAlpha = 0.2; g.strokeStyle = hex; g.lineWidth = 16;
      for (let x = -h; x < w; x += 46) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
      g.globalAlpha = 0.75; g.fillStyle = hex; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 ${Math.min(w, h) * 0.5}px Archivo, sans-serif`; g.fillText(String(i + 1).padStart(2, '0'), w / 2, h / 2);
      g.globalAlpha = 1;
    });
    mount.add(new THREE.Mesh(new THREE.BoxGeometry(W + 2 * F, H + 2 * F, 6).translate(0, 0, -1), darkM));
    for (const [x, y, w, h] of [[0, (H + F) / 2, W + 2 * F, F], [0, -(H + F) / 2, W + 2 * F, F], [(W + F) / 2, 0, F, H], [-(W + F) / 2, 0, F, H]]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 14).translate(x, y, 4), darkM));
    for (const [x, y, w, h] of [[0, H / 2 + 3, W + 6, 5], [0, -H / 2 - 3, W + 6, 5], [W / 2 + 3, 0, 5, H], [-W / 2 - 3, 0, 5, H]]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 6).translate(x, y, 11), rimMat));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) mount.add(new THREE.Mesh(new THREE.BoxGeometry(44, 44, 18).translate(sx * (W / 2 + F / 2), sy * (H / 2 + F / 2), 6), accM));
    mount.add(new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, 0, 2), new THREE.MeshBasicMaterial({ map: standby })));
    const label = textTexture(1024, 128, (g) => {
      const txt = `${String(i + 1).padStart(2, '0')} · ${(labels[i] || id).toUpperCase()}`;
      g.font = '700 60px "JetBrains Mono", monospace';
      g.fillStyle = '#080a18'; g.fillRect(0, 22, g.measureText(txt).width + 48, 88); // a dark plate, so it reads on the silver skin
      g.fillStyle = hex; g.fillText(txt, 24, 87);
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
    return { id, acc, c, n, u, r, W, H, anchor, el, rimMat, ledMat, on: false, glow: 0, lastT: '', k: 1, dist: 2000, pxW: 0, pxH: 0, portrait: false };
  });

  /* ---- post: bloom makes the engines, lights and edges glow */
  // the renderer's own antialias doesn't apply once a composer draws into its own buffers,
  // so give those buffers 4x MSAA (phones too: it's cheap on their tiled GPUs)
  const composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.95);
  {
    // a glow is blurry anyway: work it out at half size
    const size = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => size(Math.ceil(w / 2), Math.ceil(h / 2));
    // one NaN/Inf pixel (a degenerate normal on some GPU) would be smeared over the whole frame by the blur: scrub them as it reads
    const m = bloom.materialHighPassFilter, read = /vec4 texel = texture2D\( tDiffuse, vUv \);/;
    if (!read.test(m.fragmentShader)) console.warn('bloom shader changed: bad-pixel scrub not applied');
    m.fragmentShader = m.fragmentShader.replace(read, `$&
      if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0., 0., 0., 1.);
      texel = min(texel, vec4(64.));`);
    m.needsUpdate = true;
  }
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---- camera: lives in the jet's frame */
  let cur = -1, leanTo = -1, leanAmt = 0, ext = false, extIdx = 0, extHold = null;
  const cam = { pos: new THREE.Vector3(5200, 2600, -30000), look: new THREE.Vector3(0, 0, 0), up: new THREE.Vector3(0, 1, 0) };
  let flight = null;
  // resting in front of a screen (phones turn wide screens to portrait, so the camera rolls with them)
  const rest = (i) => { const s = SC[i]; return { pos: s.c.clone().addScaledVector(s.n, s.dist), look: s.c.clone(), up: s.portrait ? s.r.clone().negate() : s.u.clone() }; };
  // outside, the camera rides a turntable round the jet's visual middle: a heading and a height, nothing
  // else. Its `up` is worked out from those two, so the jet always stays level however it's dragged.
  const MID = new THREE.Vector3(0, 300, -1000), EL_MAX = 88 * D2R;
  const orb = { az: 0, el: 0, k: 1, vaz: 0, vel: 0 };
  const orbOf = (i) => { const v = EXT[i], d = v3(v.dir).normalize(); return { az: Math.atan2(d.x, d.z), el: clamp(Math.asin(d.y), -EL_MAX, EL_MAX), k: v.k || 1, vaz: 0, vel: 0 }; };
  function orbPose({ az, el, k }) {
    const ce = Math.cos(el), se = Math.sin(el), sa = Math.sin(az), ca = Math.cos(az);
    const d = new THREE.Vector3(ce * sa, se, ce * ca), up = new THREE.Vector3(-se * sa, ce, -se * ca);
    const dist = 21500 * k * Math.max(1, 1.55 / camera.aspect);
    // slide the whole view down a little, so the jet rides in the upper part of the frame, clear of the title card
    const look = MID.clone().addScaledVector(up, -dist * 0.075);
    return { pos: look.clone().addScaledVector(d, dist), look, up };
  }
  const extPose = (i) => orbPose(orbOf(i));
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
    const lift = Math.max(0, Math.sin(Math.PI * e)); // never negative: it's raised to a fractional power below
    // a long swing between the spine and the belly would cut through the nose or the tail: veer round the side
    const turn = THREE.MathUtils.smoothstep(ra.angleTo(rb), 118 * D2R, 130 * D2R), ahead = THREE.MathUtils.smoothstep(Math.abs(dir.z), 0.6, 0.95);
    dir.x += (ra.x + rb.x < -1 ? -1 : 1) * 0.9 * turn * ahead * lift;
    dir.normalize();
    const pos = C0.clone().addScaledVector(dir, lerp(ra.length(), rb.length(), e) + bump * lift ** 0.6); // climbs away early: the nose is long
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
    flight = { from, to, t: 0, dur: quick * (intro ? 3.6 : 1.5 + (ang / Math.PI) * 1.5), bump: 3800 + (intro ? 0 : (ang / Math.PI) * 7000) };
  }
  function go(i, { instant = false } = {}) {
    if (i === cur && !ext) return;
    const intro = cur < 0;
    if (!intro && !ext) powerOff(cur);
    ext = pilotOn = false;
    cur = i; leanTo = -1; leanAmt = 0;
    SC.forEach((s, j) => { s.el.classList.toggle('live', j === i); s.el.inert = j !== i; });
    fly(i, { instant, intro });
  }
  function lean(i, amt) { leanTo = i; leanAmt = amt; }
  // step outside: the live screen shuts down and the camera backs off for a walk-around
  function external(on, { intro = false } = {}) {
    if ((on === ext && !pilotOn) || cur < 0) return;
    const wasOut = ext;
    ext = on; pilotOn = false;
    if (on) { if (!wasOut) powerOff(cur); SC.forEach((s) => (s.el.inert = true)); Object.assign(orb, orbOf(extIdx)); extHold = orbPose(orb); fly(-1, { intro }); }
    else { SC.forEach((s, j) => (s.el.inert = j !== cur)); fly(cur); }
  }
  // into the cockpit: the same step outside, but the camera falls in behind the jet and the pilot has the controls
  function explore() {
    if (pilotOn || !pilot || cur < 0) return;
    if (!ext) powerOff(cur);
    SC.forEach((s) => { s.el.inert = true; });
    ext = pilotOn = true; pd = null; drag.az = drag.el = 0;
    pilot.enter(); extHold = pilot.pose(); fly(-1);
  }
  function extView(d) {
    if (!ext || pilotOn) return;
    extIdx = (extIdx + d + EXT.length) % EXT.length;
    Object.assign(orb, orbOf(extIdx)); extHold = orbPose(orb); fly(-1);
  }

  /* ---- drag to orbit (around the screen, or the whole jet when outside); let go far enough round a screen and it picks another */
  const drag = { az: 0, el: 0 };
  const view = { pos: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3() };
  let pd = null, mx = 0, my = 0, smx = 0, smy = 0;
  css.addEventListener('pointerdown', (e) => {
    if (pilotOn || e.button !== 0 || (!ext && (reduceMotion || e.pointerType === 'touch'))) return; // touch swipes on screens are handled in main.js
    if (e.target.closest('.face') && !e.target.closest('.fh')) return;      // faces scroll/select; their header is a grab handle
    pd = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, lt: e.timeStamp, id: e.pointerId, on: false };
    orb.vaz = orb.vel = 0; // grabbing it stops any glide
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !reduceMotion) { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }
    if (!pd || e.pointerId !== pd.id) return;
    const dx = e.clientX - pd.x, dy = e.clientY - pd.y;
    if (!pd.on && Math.hypot(dx, dy) < 6) return;
    if (!pd.on) { pd.on = true; document.documentElement.classList.add('grabbing'); getSelection()?.removeAllRanges(); }
    if (ext) { // the jet follows the pointer; keep the speed, for a little glide on release
      const mvx = -(e.clientX - pd.lx) * 0.3 * D2R, mvy = (e.clientY - pd.ly) * 0.25 * D2R, ms = Math.max(1, e.timeStamp - pd.lt);
      orb.az += mvx; orb.el = clamp(orb.el + mvy, -EL_MAX, EL_MAX);
      orb.vaz = lerp(orb.vaz, (mvx / ms) * 1000, 0.4); orb.vel = lerp(orb.vel, (mvy / ms) * 1000, 0.4);
      pd.lx = e.clientX; pd.ly = e.clientY; pd.lt = e.timeStamp;
      return;
    }
    drag.az = clamp(-dx * 0.25, -60, 60); drag.el = clamp(dy * 0.2, -45, 45); // not far enough round to dip into the hull
  }, { passive: true });
  addEventListener('pointerup', (e) => {
    if (!pd) return;
    if (e.pointerId !== pd.id) return;
    const was = pd.on, held = e.timeStamp - pd.lt > 80; pd = null;
    if (!was) return;
    document.documentElement.classList.remove('grabbing');
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 0);
    if (ext) { if (held) orb.vaz = orb.vel = 0; return; } // outside: it stays where it was let go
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

  addEventListener('pointercancel', (e) => { if (pd?.id === e.pointerId) { pd = null; drag.az = drag.el = 0; document.documentElement.classList.remove('grabbing'); } });

  // watch the real frame rate: under ~50 fps for a while → draw fewer pixels. Once it's been smooth for a bit,
  // try going back up; if that proves too much, wait longer before the next try.
  const LOWEST = 0.67;
  let quality = 1, slowN = 0, slowT = 0, watchFrom = performance.now() + 4000, raiseAt = 0, raisedAt = -1e9, patience = 4000;
  function watch(now, ms) {
    if (now < watchFrom || ms > 250) { slowN = slowT = 0; return; } // loading, or back from another tab
    slowN++; slowT += ms;
    if (slowN < 50) return;
    const avg = slowT / slowN; slowN = slowT = 0;
    let q = quality;
    if (avg > 20) {
      if (now - raisedAt < 6000) patience = Math.min(patience * 2, 120000);
      raiseAt = now + patience; q = Math.max(LOWEST, quality * 0.82);
    } else if (quality < 1 && now > raiseAt) { q = Math.min(1, quality / 0.82); raisedAt = now; raiseAt = now + patience; }
    if (q !== quality) { quality = q; watchFrom = now + 800; resize(); }
  }
  function resize() {
    const w = innerWidth, h = innerHeight;
    // a pixel budget, so a big window doesn't cost several times what a small one does; `quality` drops if it's still slow
    const pr = Math.min(devicePixelRatio || 1, lowPower ? 1.5 : 2, Math.sqrt(2.3e6 / (w * h))) * quality;
    gl.setPixelRatio(pr); gl.setSize(w, h);
    composer.setPixelRatio(pr); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    inkPx.value = 2 * Math.tan((FOV / 2) * D2R) / h;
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
    if (paused) composer.render(0); // resized behind a popup: the canvas was just wiped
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
    const want = pilotOn ? 0.5 + pilot.shake * 5 : flight ? 2.4 : ext ? 2.1 : phone() ? 0.4 : 0.65; // on a phone the screen fills the width: no room to sway
    shakeAmt += (want - shakeAmt) * (1 - Math.exp(-dt * 2.5));
    const soft = reduceMotion ? 0.45 : 1; // reduced motion: calmer, never off
    if (t > gust.next) { gust.at = t; gust.power = 0.6 + Math.random() * 0.9; gust.next = t + 2 + Math.random() * 3.5; }
    const g = t - gust.at, env = g < 0 ? 0 : g < 0.12 ? g / 0.12 : Math.exp(-(g - 0.12) * 2.6);
    const gAmt = env * gust.power;
    const atScreen = !flight && !ext;
    const rumble = reduceMotion || atScreen ? 0 : 0.1 * (1 + gAmt); // degrees
    const a = shakeAmt * soft;
    return {
      yaw:   a * (0.30 * sway(t * 0.55, 1) + 0.55 * gAmt * noise(t * 3.1, 4)) + rumble * noise(t * 13, 7),
      pitch: a * (0.26 * sway(t * 0.7, 2) + 0.65 * gAmt * noise(t * 3.7, 5)) + rumble * noise(t * 17, 8),
      roll:  a * (0.40 * sway(t * 0.42, 3) + 0.45 * gAmt * noise(t * 2.6, 6)) + rumble * 0.6 * noise(t * 11, 9),
    };
  }

  /* ---- frame */
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tq = new THREE.Quaternion();
  const SPEED = 95000; // world units per second, past the jet
  const att = { yaw: 0, pitch: 0, roll: 6 * D2R }; // the jet's attitude: on its own it cruises; in the cockpit the pilot sets it
  let last = performance.now(), paused = false, thrust = 1;

  function frame(now) {
    if (paused) { last = now; requestAnimationFrame(frame); return; } // a popup covers it: hold the picture
    watch(now, now - last);
    const dt = clamp((now - last) / 1000 || 1 / 60, 0, 1 / 30); // the first frame's timestamp can predate `last`
    last = now;
    const t = now / 1000;

    // the jet: a slow coordinated left turn, banked into it, with a little life in it
    if (!pilotOn) {
      if (!reduceMotion) att.yaw += 0.32 * D2R * dt;
      const settle = 1 - Math.exp(-dt * 2.2); // (after a flight it levels off gently; the rest of the time this changes nothing you'd notice)
      att.roll += ((reduceMotion ? 6 * D2R : (6 + Math.sin(t * 0.23) * 1.6) * D2R) - att.roll) * settle;
      att.pitch += ((reduceMotion ? 0 : Math.sin(t * 0.17) * 0.9 * D2R) - att.pitch) * settle;
    }
    pilot?.step(dt, t);
    jet.rotation.set(att.pitch, att.yaw, att.roll, 'YXZ');
    jet.position.y = reduceMotion || pilotOn ? 0 : Math.sin(t * 0.5) * 30;
    jet.updateMatrixWorld(true);

    // camera target: a flight in progress, or resting at a screen (leaning toward the next while you pull)
    let target = cam;
    if (pilotOn) extHold = pilot.pose();
    else if (ext) {
      if (!pd?.on) {
        // glide to a stop after a drag, with a slow walk-around underneath
        orb.az += (orb.vaz + (flight || reduceMotion ? 0 : 3 * D2R)) * dt;
        orb.el = clamp(orb.el + orb.vel * dt, -EL_MAX, EL_MAX);
        const slow = Math.exp(-dt * 4); orb.vaz *= slow; orb.vel *= slow;
      }
      extHold = orbPose(orb);
    }
    if (flight) {
      flight.t += dt / flight.dur;
      target = path(flight.from, flight.to >= 0 ? rest(flight.to) : extHold, ease(Math.min(1, flight.t)), flight.bump);
      if (flight.to >= 0 && flight.t >= 0.86) powerOn(flight.to);
      if (flight.t >= 1) flight = null;
    } else if (ext) {
      target = extHold;
    } else if (cur >= 0) {
      target = rest(cur);
      if (leanTo >= 0 && leanTo !== cur && leanAmt > 0) target = path(target, rest(leanTo), leanAmt * 0.1, 2500);
    }
    const k = flight ? 1 - Math.exp(-dt * 14) : 1 - Math.exp(-dt * (ext ? 16 : 7));
    cam.pos.lerp(target.pos, k); cam.look.lerp(target.look, k);
    roll(cam.up, target.up, tmp.copy(cam.look).sub(cam.pos).normalize(), k);

    // what you actually see: plus drag-orbit, mouse parallax and a slow drift
    const f = 1 - Math.exp(-dt * 4); smx += (mx - smx) * f; smy += (my - smy) * f;
    const calm = reduceMotion || pd?.on || pilotOn ? 0 : phone() || ext ? 0.3 : 1;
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
    run.value = (run.value + sp * dt) % 120000; streakLen.value = 1200 + sp * 0.035;
    // they're fixed to the jet, which only works while it flies itself: the cockpit has real dust instead (game/dust.js)
    streakVis.value += ((pilotOn ? 0 : 1) - streakVis.value) * (1 - Math.exp(-dt * 4)); streaks.visible = streakVis.value > 0.01;
    thrust += ((pilotOn ? pilot.thrust : 1) - thrust) * (1 - Math.exp(-dt * 5));

    // engines breathe and flicker
    for (const e of engines) {
      const fl = reduceMotion ? 1 : 0.94 + Math.sin(t * 31 + e.ph) * 0.03 + Math.random() * 0.06;
      e.plume.scale.set(1, 1, fl * thrust);
      for (const c of e.cones) c.material.opacity = c.userData.op * (reduceMotion ? 1 : 0.9 + Math.random() * 0.1);
      e.diamonds.forEach((d, i) => { d.material.opacity = 0.6 + 0.4 * Math.sin(t * 9 + i + e.ph); });
      e.light.intensity = 1.1 * fl;
    }
    // tail strobes: a double flash every 1.4 s
    const ph = (t % 1.4) / 1.4, flash = ph < 0.04 || (ph > 0.1 && ph < 0.14);
    for (const s of strobes) s.visible = flash;
    // screen rims + status LEDs light up when a screen is on
    for (const s of SC) {
      s.glow += ((s.on ? 1 : 0) - s.glow) * (1 - Math.exp(-dt * 5));
      s.rimMat.color.setHex(s.acc);
      // stay just under the bloom threshold: lime and gold are bright enough to flare in patches
      const c = s.rimMat.color, lum = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
      c.multiplyScalar(Math.min(0.5 + s.glow * 0.7, 0.85 / lum));
      if (s.on) s.ledMat.color.setHex(0x5effa8).multiplyScalar(1.6);
      else s.ledMat.color.setHex(0xff3030).multiplyScalar(1.1 + Math.sin(t * 3) * 0.6);
    }

    composer.render(dt);
    renderFaces();
    pilot?.overlay();
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
  return {
    stage: { scene, camera, att }, setPilot(p) { pilot = p; }, explore, setReduced(on) { reduceMotion = on; },
    pause(on) { paused = on; }, go, lean, resize, external, extView, get extName() { return EXT[extIdx].name; }, get outside() { return ext; }, get current() { return cur; },
  };
}
