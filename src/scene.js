// The world: a cable-driven parallel robot (CDPR-01) standing in a huge, dark hall.
//
//  - The end effector is the cube. Its six faces are real HTML (see renderFaces),
//    so they stay crisp, scrollable and clickable.
//  - Four lattice towers carry eight winches. Each winch reels a cable to one
//    corner of the cube. Every frame the cube's pose is turned into cable
//    lengths with the robot's inverse kinematics (L_i = |A_i − (p + R·b_i)|);
//    the drums spin by exactly how much cable they paid out or hauled in.
//  - The camera never stops: it frames whichever face is live, swoops wide on
//    the way between faces, drifts while idle, leans with the mouse, and can be
//    grabbed and orbited.
//
// Three layers, back to front: WebGL (hall, towers, cables behind the cube) →
// CSS3D (the faces) → WebGL (cables + cube frame that pass in front of a face).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const D2R = Math.PI / 180;
const S = 800, H = S / 2;              // cube edge, world units (1 unit = 1.5 mm)
const MM = 1.5;
const FLOOR = -1700;
const T = 2900;                        // tower centres at (±T, ±T)
const TOWER_TOP = 3100;
const A_TOP = 2750, A_BOT = -1350;     // winch / anchor heights
const AIN = T - 130;                   // anchors sit on the inner corner of each tower
const FOV = 36;

// face id → outward normal, CSS3D rotation, and the camera shot that reads it
const FACES = {
  home:    { n: [0, 0, 1],  rot: [0, 0, 0],             pose: [0, 0, 0],         tilt: [0, 0, 0],   shot: [16, 9] },
  work:    { n: [1, 0, 0],  rot: [0, 90, 0],            pose: [520, 240, -260],  tilt: [0, -7, 2],  shot: [76, 11] },
  builds:  { n: [0, 0, -1], rot: [0, 180, 0],           pose: [-380, 380, 320],  tilt: [3, 6, 0],   shot: [196, 7] },
  honors:  { n: [-1, 0, 0], rot: [0, -90, 0],           pose: [-560, -60, -380], tilt: [0, 8, -2], shot: [-102, 12] },
  stack:   { n: [0, 1, 0],  rot: [-90, 0, 0],           pose: [220, -300, 340],  tilt: [6, 0, 0],   shot: [6, 60] },
  contact: { n: [0, -1, 0], rot: [90, 0, 0],            pose: [-60, 700, -80],   tilt: [-6, 0, 0],  shot: [-5, -52] },
};

const spring = (x, k, c) => ({ x, v: 0, k, c });
const stepS = (s, target, dt) => { s.v += (s.k * (target - s.x) - s.c * s.v) * dt; s.x += s.v * dt; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

export function createScene({ faces, order, reduceMotion, onTelemetry, onPick }) {
  const root = document.getElementById('world');

  /* ------------------------------------------------------------ renderers */
  const back = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  back.domElement.className = 'gl gl-back';
  back.toneMapping = THREE.ACESFilmicToneMapping;
  back.outputColorSpace = THREE.SRGBColorSpace;
  // The faces are positioned by hand instead of with three's CSS3DRenderer. That one
  // nests every face inside a single camera <div> with preserve-3d; when the camera
  // looks at a side face that div is edge-on and browsers stop hit-testing anything
  // inside it (dead buttons). Here each face is one flat child of the layer with its
  // full camera × object transform, which hit-tests reliably everywhere.
  const css = { domElement: document.createElement('div') };
  css.domElement.className = 'css3d';
  const front = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  front.domElement.className = 'gl gl-front';
  front.setClearColor(0x000000, 0);
  front.outputColorSpace = THREE.SRGBColorSpace;
  root.append(back.domElement, css.domElement, front.domElement);
  const phone = () => innerWidth < 760;
  const lowPower = matchMedia('(pointer: coarse)').matches;

  const BG = new THREE.Color(0x161618);
  const scene = new THREE.Scene();
  scene.background = (() => {                 // dark roof → hazy horizon → dark floor
    const c = document.createElement('canvas'); c.width = 4; c.height = 512;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, '#050506'); gr.addColorStop(0.42, '#131315'); gr.addColorStop(0.55, '#1b1b1e'); gr.addColorStop(1, '#070708');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  scene.fog = new THREE.Fog(BG, 4500, 30000);
  const fscene = new THREE.Scene();   // in front of the faces
  const cscene = new THREE.Scene();   // css faces
  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 80000);

  /* --------------------------------------------------------------- lights */
  scene.add(new THREE.HemisphereLight(0x9a9aa2, 0x0a0a0a, 0.55));
  const key = new THREE.SpotLight(0xffffff, 3.2, 0, 0.55, 0.65, 0);
  key.position.set(0, 9000, 1200);
  key.target.position.set(0, FLOOR, 0);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  fill.position.set(-3000, 4000, 5000);
  scene.add(fill);

  /* -------------------------------------------------------------- the hall */
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x151516, roughness: 0.92, metalness: 0.05 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR;
  scene.add(floor);
  const grid1 = new THREE.GridHelper(60000, 60, 0x3b3b3e, 0x232325);
  grid1.position.y = FLOOR + 1; scene.add(grid1);
  const grid2 = new THREE.GridHelper(12000, 60, 0x2a2a2d, 0x1c1c1e);
  grid2.position.y = FLOOR + 2; scene.add(grid2);

  // painted cell markings: red/white hazard border, keep-out text, centre target
  {
    const c = document.createElement('canvas'); c.width = c.height = 2048;
    const g = c.getContext('2d');
    const m = 2048 / 8400;                // canvas px per world unit
    const toC = (w) => 1024 + w * m;
    g.clearRect(0, 0, 2048, 2048);
    const edge = T + 420, bw = 150;
    g.save();
    g.beginPath();
    g.rect(toC(-edge), toC(-edge), (edge * 2) * m, (edge * 2) * m);
    g.rect(toC(-edge + bw), toC(-edge + bw), (edge - bw) * 2 * m, (edge - bw) * 2 * m);
    g.clip('evenodd');
    g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, 2048, 2048);
    g.fillStyle = '#c8201a';
    for (let x = -2048; x < 4096; x += 56) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 28, 0); g.lineTo(x + 28 - 2048, 2048); g.lineTo(x - 2048, 2048); g.fill(); }
    g.restore();
    g.strokeStyle = 'rgba(233, 231, 225, .5)'; g.lineWidth = 3;
    g.beginPath(); g.arc(1024, 1024, 1100 * m, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(1024, 1024, 600 * m, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(toC(-1300), 1024); g.lineTo(toC(1300), 1024); g.moveTo(1024, toC(-1300)); g.lineTo(1024, toC(1300)); g.stroke();
    g.fillStyle = 'rgba(233, 231, 225, .8)'; g.font = '700 46px Archivo, Arial Narrow, sans-serif'; g.textAlign = 'center';
    for (let i = 0; i < 4; i++) {
      g.save(); g.translate(1024, 1024); g.rotate((i * Math.PI) / 2);
      g.fillText('CDPR-01  ·  CABLE ROBOT CELL  ·  KEEP CLEAR WHILE ENERGISED', 0, (edge - bw - 160) * m);
      g.restore();
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      g.fillStyle = '#c8201a'; g.fillRect(toC(sx * T) - 220 * m, toC(sz * T) - 220 * m, 440 * m, 440 * m);
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const paint = new THREE.Mesh(new THREE.PlaneGeometry(8400, 8400), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8 }));
    paint.rotation.x = -Math.PI / 2; paint.position.y = FLOOR + 3;
    scene.add(paint);
  }

  // the hall goes on forever: colonnade + ceiling light rows fading into fog
  {
    const colGeo = new THREE.BoxGeometry(420, 14000, 420);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.85 });
    const cols = [];
    for (let x = -36000; x <= 36000; x += 9000) for (let z = -36000; z <= 36000; z += 9000) {
      if (Math.abs(x) < 9000 && Math.abs(z) < 9000) continue;
      cols.push(colGeo.clone().translate(x, FLOOR + 7000, z));
    }
    scene.add(new THREE.Mesh(mergeGeometries(cols), colMat));
    // a long red line painted down the hall
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(120, 80000), new THREE.MeshBasicMaterial({ color: 0x8e1a14 }));
    lane.rotation.x = -Math.PI / 2; lane.position.set(-T - 1400, FLOOR + 2, 0);
    scene.add(lane);
  }

  // drifting dust
  const dust = (() => {
    const n = lowPower ? 260 : 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 9000; pos[i * 3 + 1] = FLOOR + Math.random() * 6000; pos[i * 3 + 2] = (Math.random() - 0.5) * 9000; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 7, transparent: true, opacity: 0.35, depthWrite: false }));
    scene.add(pts);
    return { pts, pos, n };
  })();

  /* --------------------------------------------------------------- towers */
  const steel = new THREE.MeshStandardMaterial({ color: 0x2c2c30, roughness: 0.55, metalness: 0.7 });
  const steelLight = new THREE.MeshStandardMaterial({ color: 0x5a5a60, roughness: 0.5, metalness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc8201a, roughness: 0.45, metalness: 0.2 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e7e1, roughness: 0.6 });
  const towerGeo = (() => {
    const w = 260, parts = [], h = TOWER_TOP - FLOOR, seg = 340;
    const beam = (len, t = 26) => new THREE.BoxGeometry(t, len, t);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(beam(h, 34).translate(sx * w / 2, FLOOR + h / 2, sz * w / 2));
    for (let y = FLOOR + seg; y < TOWER_TOP; y += seg) {
      for (const [ax, sx, sz] of [[0, 0, -1], [0, 0, 1], [1, -1, 0], [1, 1, 0]]) {
        const b = new THREE.BoxGeometry(ax ? 18 : w, 18, ax ? w : 18).translate(sx * w / 2, y, sz * w / 2);
        parts.push(b);
        const diag = Math.hypot(w, seg);
        const d = beam(diag, 14);
        d.rotateZ(ax ? 0 : Math.atan2(w, seg)); d.rotateX(ax ? Math.atan2(w, seg) : 0);
        d.translate(sx * w / 2, y - seg / 2, sz * w / 2);
        parts.push(d);
      }
    }
    parts.push(new THREE.BoxGeometry(w + 120, 40, w + 120).translate(0, TOWER_TOP, 0));
    return mergeGeometries(parts);
  })();
  const baseGeo = new THREE.BoxGeometry(520, 120, 520).translate(0, FLOOR + 60, 0);
  const beacons = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const t = new THREE.Mesh(towerGeo, steel); t.position.set(sx * T, 0, sz * T); scene.add(t);
    const b = new THREE.Mesh(baseGeo, white); b.position.set(sx * T, 0, sz * T); scene.add(b);
    const bea = new THREE.Mesh(new THREE.SphereGeometry(46, 16, 12), new THREE.MeshBasicMaterial({ color: 0x5a0d0a }));
    bea.position.set(sx * T, TOWER_TOP + 70, sz * T); scene.add(bea);
    const light = new THREE.PointLight(0xff2a1a, 0, 4200, 0);
    light.position.copy(bea.position);
    if (!lowPower) scene.add(light); // touch devices: beacons glow, but don't light the scene
    beacons.push({ bea, light, ph: (sx + 2) * (sz + 3) });
  }

  /* --------------------------------------------- winches, pulleys, cables */
  // cable i ↔ anchor (sx, sy, sz) ↔ cube corner (sx·H, sy·H, sz·H)
  const CABLES = [];
  const cableMat = new THREE.MeshBasicMaterial({ color: 0xd9d9d6 });
  const cableGeo = new THREE.CylinderGeometry(2.6, 2.6, 1, 6, 1, true);
  const drumGeo = new THREE.CylinderGeometry(70, 70, 150, 20);
  const drumMarkGeo = new THREE.BoxGeometry(12, 152, 30).translate(0, 0, 66);
  const pulleyGeo = new THREE.TorusGeometry(42, 12, 8, 20);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const A = new THREE.Vector3(sx * AIN, sy > 0 ? A_TOP : A_BOT, sz * AIN);
    // winch housing on the tower, drum beside it
    const winch = new THREE.Group();
    winch.position.set(sx * (T - 40), A.y + (sy > 0 ? -170 : 170), sz * (T - 40));
    const box = new THREE.Mesh(new THREE.BoxGeometry(220, 150, 220), red);
    const drum = new THREE.Group();           // spins about its own (local y) axis
    drum.add(new THREE.Mesh(drumGeo, steelLight), new THREE.Mesh(drumMarkGeo, white));
    const axle = new THREE.Group();           // lays the drum on its side, facing the cell
    axle.position.set(0, 0, 170); axle.rotation.z = Math.PI / 2;
    axle.add(drum);
    winch.add(box, axle);
    winch.lookAt(0, winch.position.y, 0);
    scene.add(winch);
    const pulley = new THREE.Mesh(pulleyGeo, steelLight);
    pulley.position.copy(A); scene.add(pulley);
    const b = new THREE.Mesh(cableGeo, cableMat), f = new THREE.Mesh(cableGeo, cableMat);
    scene.add(b); fscene.add(f);
    CABLES.push({ A, local: new THREE.Vector3(sx * H, sy * H, sz * H), drum, pulley, back: b, front: f, len: 0, rate: 0, ang: 0, id: `${sy > 0 ? 'T' : 'B'}${sx > 0 ? 'R' : 'L'}${sz > 0 ? 'F' : 'R'}` });
  }

  /* ----------------------------------------------------------------- cube */
  const cube = new THREE.Group();     // the end effector (pose comes from the springs below)
  cscene.add(cube);
  const fcube = new THREE.Group();    // its frame, mirrored into the front scene
  fscene.add(fcube);
  const shadowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  // a soft white glow on the floor right under the cube (light bouncing off it)
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; scene.add(glow);

  const faceObjs = {};
  for (const id of order) {
    const el = faces[id], F = FACES[id];
    el.style.backfaceVisibility = 'hidden';
    el.style.position = 'absolute'; el.style.left = el.style.top = '0'; el.style.transformOrigin = '0 0';
    css.domElement.append(el);
    const o = new THREE.Object3D(); // stands in for the face so it inherits the cube's pose
    o.userData.el = el;
    o.position.set(F.n[0] * H, F.n[1] * H, F.n[2] * H);
    o.rotation.set(F.rot[0] * D2R, F.rot[1] * D2R, F.rot[2] * D2R, 'YXZ');
    cube.add(o);
    faceObjs[id] = o;
  }
  // steel frame + red corner blocks (where the cables hook on)
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x0e0e10 });
  const cornerMat = new THREE.MeshBasicMaterial({ color: 0xc8201a });
  const EDGES = [], CORNERS = [];
  const cornerList = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) cornerList.push([sx, sy, sz]);
  for (const c of cornerList) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), cornerMat);
    m.position.set(c[0] * H, c[1] * H, c[2] * H);
    const eye = new THREE.Mesh(new THREE.TorusGeometry(13, 4, 6, 14), frameMat);
    eye.position.set(c[0] * (H + 26), c[1] * (H + 26), c[2] * (H + 26));
    eye.lookAt(c[0] * 2 * H, c[1] * 2 * H, c[2] * 2 * H);
    fcube.add(m, eye);
    CORNERS.push({ c, meshes: [m, eye] });
  }
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const a = cornerList[i], b = cornerList[j];
    const diff = [0, 1, 2].filter((k) => a[k] !== b[k]);
    if (diff.length !== 1) continue;
    const ax = diff[0];
    const geo = new THREE.BoxGeometry(ax === 0 ? S : 12, ax === 1 ? S : 12, ax === 2 ? S : 12);
    const m = new THREE.Mesh(geo, frameMat);
    m.position.set(ax === 0 ? 0 : a[0] * H, ax === 1 ? 0 : a[1] * H, ax === 2 ? 0 : a[2] * H);
    // the two faces this edge borders
    const fa = [0, 1, 2].filter((k) => k !== ax).map((k) => { const n = [0, 0, 0]; n[k] = a[k]; return n; });
    fcube.add(m);
    EDGES.push({ m, fa });
  }

  /* -------------------------------------------------------------- motion */
  const P = [spring(0, 26, 10), spring(-900, 26, 10), spring(0, 26, 10)];     // cube position
  const R = [spring(0, 26, 10), spring(0, 26, 10), spring(0, 26, 10)];        // cube tilt (deg)
  const look = [spring(0, 70, 17), spring(-900, 70, 17), spring(0, 70, 17)];  // camera target lags the cube a touch
  const cam = { az: spring(38, 20, 8.4), el: spring(24, 20, 8.4), dist: spring(9000, 14, 7.5) };
  let roll = 0;
  let cur = 0, leanTo = -1, leanAmt = 0;
  let baseDist = 2000;
  const drag = { az: 0, el: 0, on: false };
  let mx = 0, my = 0, smx = 0, smy = 0;
  let moving = 0;

  const AZ0 = { home: 0, work: 90, builds: 180, honors: -90, stack: 0, contact: 0 };
  let squeeze = 1; // < 1 on portrait screens
  const shotOf = (id) => [AZ0[id] + wrap180(FACES[id].shot[0] - AZ0[id]) * squeeze, FACES[id].shot[1]];
  function targets() {
    const A = FACES[order[cur]];
    const tk = squeeze < 1 ? 0.2 : 1; // phones: keep the live face square to the screen
    let pose = A.pose, tilt = A.tilt.map((v) => v * tk), shot = shotOf(order[cur]);
    if (leanTo >= 0 && leanAmt > 0) {
      const B = { ...FACES[order[leanTo]], shot: shotOf(order[leanTo]) }, k = leanAmt * 0.22;
      const mixA = (a, b) => a.map((v, i) => lerp(v, b[i], k));
      pose = mixA(pose, B.pose); tilt = mixA(tilt, B.tilt.map((v) => v * tk));
      shot = [shot[0] + wrap180(B.shot[0] - shot[0]) * k, lerp(shot[1], B.shot[1], k)];
    }
    return { pose, tilt, shot };
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(devicePixelRatio || 1, lowPower ? 1.75 : 2);
    back.setPixelRatio(pr); front.setPixelRatio(pr);
    back.setSize(w, h); front.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // faces are laid out at FACE px and scaled into the 800-unit cube; the reading
    // distance is the one where a face lands at ~1:1 on screen, so text stays crisp
    // phones: shoot faces almost head-on and let the live face fill the width
    // (between the top bar and the bottom nav)
    squeeze = w / h < 0.85 ? 0.12 : 1;
    const facePx = phone()
      ? Math.round(Math.min(w - 48, (h - 170) * 0.9))
      : Math.round(Math.min(h * 0.6, w * 0.86, 760));
    document.documentElement.style.setProperty('--face', facePx + 'px');
    for (const id of order) faceObjs[id].scale.setScalar(S / facePx);
    facePxNow = facePx;
    const focal = (h / 2) / Math.tan((FOV / 2) * D2R);
    baseDist = (S * focal) / facePx + H;
  }

  function go(i, { instant = false } = {}) {
    cur = i; leanTo = -1; leanAmt = 0;
    // shortest way round for the azimuth
    const s = shotOf(order[i]);
    cam.az.target = cam.az.x + wrap180(s[0] - cam.az.x);
    if (instant) {
      const { pose, tilt, shot } = targets();
      P.forEach((p, k) => { p.x = pose[k]; p.v = 0; }); R.forEach((r, k) => { r.x = tilt[k]; r.v = 0; });
      look.forEach((l, k) => { l.x = pose[k]; l.v = 0; });
      cam.az.x = cam.az.target = shot[0]; cam.el.x = shot[1]; cam.dist.x = baseDist; for (const k in cam) cam[k].v = 0;
    }
    for (const id of order) {
      const on = id === order[i];
      faces[id].classList.toggle('live', on);
      faces[id].inert = !on;
    }
  }
  function lean(i, amt) { leanTo = i; leanAmt = amt; }

  /* ---- drag to orbit; let go facing another face and the robot goes there */
  let pd = null;
  css.domElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || reduceMotion || e.pointerType === 'touch') return; // touch swipes are handled in main.js
    if (e.target.closest('.face') && !e.target.closest('.fh')) return; // faces scroll/select; their header is a grab handle
    pd = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, az0: drag.az, el0: drag.el };
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !reduceMotion) { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }
    if (!pd || e.pointerId !== pd.id) return;
    const dx = e.clientX - pd.x, dy = e.clientY - pd.y;
    if (!pd.on && Math.hypot(dx, dy) < 6) return;
    if (!pd.on) { pd.on = drag.on = true; document.documentElement.classList.add('grabbing'); getSelection()?.removeAllRanges(); }
    drag.az = -dx * 0.28; drag.el = clamp(dy * 0.22, -80, 80);
  }, { passive: true });
  addEventListener('pointerup', () => {
    if (!pd) return;
    const was = pd.on; pd = null;
    if (!was) return;
    drag.on = false;
    document.documentElement.classList.remove('grabbing');
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 0);
    // which face is the camera looking at now?
    const v = camera.position.clone().sub(cube.position).normalize();
    let best = cur, bd = -2;
    order.forEach((id, i) => { const n = FACES[id].n; const d = n[0] * v.x + n[1] * v.y + n[2] * v.z; if (d > bd) { bd = d; best = i; } });
    // fold the drag into the camera so it continues smoothly from where it was let go
    cam.az.x += drag.az; cam.el.x += drag.el; drag.az = drag.el = 0;
    if (best !== cur) onPick(best);
  });

  /* ------------------------------------------------------------ the faces */
  const e3 = (v) => (Math.abs(v) < 1e-10 ? 0 : v);
  let facePxNow = 640;
  function renderFaces() {
    const w = innerWidth, h = innerHeight;
    const fov = camera.projectionMatrix.elements[5] * (h / 2);
    cscene.updateMatrixWorld();
    const c = camera.matrixWorldInverse.elements;
    // same conversions as three's CSS3DRenderer (y flipped between three and CSS)
    const camCSS = `translate(${w / 2}px,${h / 2}px) perspective(${fov}px) translateZ(${fov}px) matrix3d(${[
      c[0], -c[1], c[2], c[3], c[4], -c[5], c[6], c[7], c[8], -c[9], c[10], c[11], c[12], -c[13], c[14], c[15]].map(e3).join(',')})`;
    const half = facePxNow / 2;
    for (const id of order) {
      const o = faceObjs[id], m = o.matrixWorld.elements;
      const obj = `matrix3d(${[m[0], m[1], m[2], m[3], -m[4], -m[5], -m[6], -m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]].map(e3).join(',')})`;
      const t = `${camCSS} ${obj} translate(${-half}px,${-half}px)`;
      if (o.userData.t !== t) { o.userData.el.style.transform = t; o.userData.t = t; }
    }
  }

  /* ------------------------------------------------------------ drop test */
  // Press the button: the eight hooks let go, the cube free-falls (real g), hits
  // the floor and goes up. A spare cube is lobbed in on a ballistic arc; the
  // winches fire the hooks at the point where it will be, latch on, and the
  // cables brake it back into the hold pose.
  const G = 9810 / MM;                           // 9.81 m/s² in world units
  const V3 = THREE.Vector3;
  const puffTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const gridTex = (() => {                       // a face plate's look, for the shrapnel
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#eeede8'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(10,10,11,.18)'; g.lineWidth = 2;
    for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const HOT = 0xff4a10;
  const debrisMats = [
    new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.7, emissive: HOT, emissiveIntensity: 0 }),
    new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.5, metalness: 0.6, emissive: HOT, emissiveIntensity: 0 }),
    new THREE.MeshStandardMaterial({ color: 0xc8201a, roughness: 0.45, metalness: 0.2, emissive: HOT, emissiveIntensity: 0 }),
  ];
  const tileGeo = new THREE.BoxGeometry(S / 3 - 10, S / 3 - 10, 14);
  const beamGeos = [0, 1, 2].map((ax) => new THREE.BoxGeometry(ax === 0 ? S / 2 : 12, ax === 1 ? S / 2 : 12, ax === 2 ? S / 2 : 12));
  const lumpGeo = new THREE.BoxGeometry(40, 40, 40);
  // every piece the cube breaks into, in cube-local coordinates
  const PIECES = [];
  {
    const Zv = new V3(0, 0, 1);
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const n = new V3(); n.setComponent(ax, s);
      const [u, w] = [0, 1, 2].filter((k) => k !== ax);
      const q = new THREE.Quaternion().setFromUnitVectors(Zv, n);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const p = n.clone().multiplyScalar(H - 7); p.setComponent(u, i * S / 3); p.setComponent(w, j * S / 3);
        PIECES.push({ geo: tileGeo, mat: i === -1 && j === 1 ? 2 : 0, p, q, h: [S / 6 - 5, S / 6 - 5, 7] });
      }
    }
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const a = cornerList[i], b = cornerList[j];
      const diff = [0, 1, 2].filter((k) => a[k] !== b[k]);
      if (diff.length !== 1) continue;
      const ax = diff[0];
      for (const half of [-1, 1]) {
        const p = new V3(a[0] * H, a[1] * H, a[2] * H); p.setComponent(ax, half * S / 4);
        const h = [6, 6, 6]; h[ax] = S / 4;
        PIECES.push({ geo: beamGeos[ax], mat: 1, p, q: new THREE.Quaternion(), h });
      }
    }
    for (const c of cornerList) PIECES.push({ geo: lumpGeo, mat: 2, p: new V3(c[0] * H, c[1] * H, c[2] * H), q: new THREE.Quaternion(), h: [20, 20, 20] });
  }
  let debris = [];
  const fx = new THREE.Group(); scene.add(fx);
  const flash = new THREE.PointLight(0xff8a3a, 0, 14000, 0); scene.add(flash);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 72), new THREE.MeshBasicMaterial({ color: 0xffa060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
  const scorch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false }));
  scorch.rotation.x = -Math.PI / 2; scorch.scale.setScalar(2400); scene.add(scorch);
  const N_SPARK = lowPower ? 220 : 520;
  const sparkPos = new Float32Array(N_SPARK * 3), sparkVel = new Float32Array(N_SPARK * 3);
  const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xffb060, size: 16, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  sparks.visible = false; sparks.frustumCulled = false; scene.add(sparks);
  let puffs = [];
  const boomFlash = document.createElement('div'); boomFlash.className = 'boom-flash'; root.append(boomFlash);

  // hooks on the cable ends (only drawn while they're off the cube)
  for (const c of CABLES) {
    c.on = true;
    c.E = new V3(); c.Ev = new V3(); c.T = new V3(); c.E0 = new V3();
    c.park = c.A.clone().add(c.A.clone().negate().normalize().multiplyScalar(240));
    c.hook = new THREE.Mesh(lumpGeo, cornerMat); c.hook.visible = false; scene.add(c.hook);
  }

  const show = { phase: 'idle', t: 0, body: null, cam: null, shake: 0, catchAt: 0, fireAt: 0, hot: 0, boomT: 99 };
  const corner = new V3(), qa = new THREE.Quaternion(), wv = new V3();
  const bodyAt = (b, tau) => {
    b.p.copy(b.p0).addScaledVector(b.v0, tau); b.p.y -= 0.5 * G * tau * tau;
    b.v.copy(b.v0); b.v.y -= G * tau;
    const wl = b.w.length();
    b.q.copy(b.q0); if (wl > 1e-6) b.q.premultiply(qa.setFromAxisAngle(wv.copy(b.w).divideScalar(wl), wl * tau));
  };
  const setCubeShown = (on) => {
    css.domElement.style.opacity = on ? '' : '0';
    css.domElement.style.visibility = on ? '' : 'hidden';
    fcube.visible = on; shadow.visible = on;
  };

  function drop() {
    if (reduceMotion || show.phase !== 'idle') return false;
    const { pose } = targets();
    const wide = squeeze < 1 ? 2.1 : 1;
    // between two towers (they stand on the diagonals), a little off-axis
    const azW = Math.round(cam.az.x / 90) * 90 + (wrap180(cam.az.x) % 90 >= 0 ? 16 : -16);
    show.cam = { az: azW, el: 12, dist: Math.max(baseDist * 2.4, 5400) * wide, look: [pose[0], (pose[1] + FLOOR) / 2 + 300, pose[2]] };
    show.phase = 'arm'; show.t = 0;
    return true;
  }

  function release() {
    show.phase = 'fall'; show.t = 0;
    // hooks let go a few ms apart, so the cube picks up a slight, real tumble
    const w = new V3(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).multiplyScalar(1.3);
    show.body = { p0: cube.position.clone(), v0: new V3(), q0: cube.quaternion.clone(), w, p: new V3(), v: new V3(), q: new THREE.Quaternion() };
    for (const c of CABLES) {
      c.on = false;
      c.E.copy(c.local).applyQuaternion(cube.quaternion).add(cube.position);
      c.Ev.copy(c.A).sub(c.E).normalize().multiplyScalar(3000); // recoil as the tension lets go
      c.hook.visible = true;
    }
  }

  function explode(p) {
    show.phase = 'boom'; show.t = 0; show.boomT = 0;
    const q = show.body.q;
    setCubeShown(false);
    for (const d of debris) scene.remove(d.m);
    debris = [];
    const out = new V3();
    for (const pc of PIECES) {
      const m = new THREE.Mesh(pc.geo, debrisMats[pc.mat]);
      m.position.copy(pc.p).applyQuaternion(q).add(p);
      m.quaternion.copy(q).multiply(pc.q);
      out.copy(m.position).sub(p).normalize();
      const v = out.multiplyScalar(1400 + Math.random() * 3400);
      v.y = Math.abs(v.y) * 0.5 + 1400 + Math.random() * 3600;
      const w = new V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(10 + Math.random() * 22);
      scene.add(m);
      debris.push({ m, v: v.clone(), w, h: pc.h, thin: pc.h.map((x) => x <= Math.min(...pc.h) * 1.6), sleep: false, still: 0 });
    }
    // fireball + smoke
    for (const s of puffs) fx.remove(s.s);
    puffs = [];
    const nf = lowPower ? 10 : 18, ns = lowPower ? 10 : 20;
    for (let i = 0; i < nf + ns; i++) {
      const smoke = i >= nf;
      const mat = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending, color: smoke ? 0x2a2a2c : 0xffffff });
      const s = new THREE.Sprite(mat);
      s.position.set(p.x + (Math.random() - 0.5) * 300, FLOOR + 120 + Math.random() * 200, p.z + (Math.random() - 0.5) * 300);
      const v = new V3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar((smoke ? 500 : 1400) * Math.random());
      v.y = smoke ? 220 + Math.random() * 260 : 500 + Math.random() * 1700;
      fx.add(s);
      puffs.push({ s, v, smoke, age: smoke ? -0.15 - Math.random() * 0.4 : -Math.random() * 0.08, life: smoke ? 4 + Math.random() * 2.5 : 0.8 + Math.random() * 0.6, size: smoke ? 1700 + Math.random() * 1700 : 700 + Math.random() * 900 });
    }
    for (let i = 0; i < N_SPARK; i++) {
      sparkPos[i * 3] = p.x; sparkPos[i * 3 + 1] = FLOOR + 80; sparkPos[i * 3 + 2] = p.z;
      const th = Math.random() * Math.PI * 2, u = Math.random() * 0.95, sp = 1800 + Math.random() * 6200;
      sparkVel[i * 3] = Math.cos(th) * Math.sqrt(1 - u * u) * sp; sparkVel[i * 3 + 1] = u * sp; sparkVel[i * 3 + 2] = Math.sin(th) * Math.sqrt(1 - u * u) * sp;
    }
    sparks.visible = true;
    ring.position.set(p.x, FLOOR + 6, p.z); ring.visible = true;
    scorch.position.set(p.x, FLOOR + 4.5, p.z); scorch.material.opacity = 0.95;
    flash.position.set(p.x, FLOOR + 500, p.z);
    show.shake = 1; show.hot = 1;
    show.body = null;
    boomFlash.classList.remove('go'); void boomFlash.offsetWidth; boomFlash.classList.add('go');
  }

  function launch() {
    const { pose, tilt } = targets();
    const C = new V3(...pose);
    const qC = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0] * D2R, tilt[1] * D2R, tilt[2] * D2R, 'YXZ'));
    // lob it in along a hall axis (between two towers), from the camera's left
    const left = new V3().setFromMatrixColumn(camera.matrixWorld, 0).negate();
    const axes = [new V3(1, 0, 0), new V3(-1, 0, 0), new V3(0, 0, 1), new V3(0, 0, -1)];
    const dir = axes.reduce((a, b) => (b.dot(left) > a.dot(left) ? b : a));
    const L = C.clone().addScaledVector(dir, 4300 - C.dot(dir)); L.y = FLOOR + H + 2;
    const over = 520;                                        // apex sits above the catch point
    const tUp = Math.sqrt((2 * (C.y + over - L.y)) / G), tDn = Math.sqrt((2 * over) / G);
    const Tf = tUp + tDn;
    const v0 = C.clone().sub(L).divideScalar(Tf); v0.y = G * tUp;
    show.body = { p0: L, v0, q0: qC, w: new V3(), p: new V3(), v: new V3(), q: new THREE.Quaternion() };
    bodyAt(show.body, 0);
    show.catchAt = Tf; show.fireAt = Tf - 0.42;
    for (const c of CABLES) { c.T.copy(c.local).applyQuaternion(qC).add(C); c.fired = false; }
    show.hold = tilt;
    show.phase = 'flight'; show.t = 0;
    setCubeShown(true);
  }

  function latch() {
    const b = show.body;
    for (const c of CABLES) { c.on = true; c.hook.visible = false; }
    // the cables take the load: the servo loop starts from the cube's actual state
    P.forEach((s, k) => { s.x = b.p.getComponent(k); s.v = b.v.getComponent(k); });
    R.forEach((s, k) => { s.x = show.hold[k]; s.v = 0; });
    show.body = null; show.shake = 0.3;
    show.phase = 'catch'; show.t = 0;
  }

  function updateShow(dt) {
    // wreckage, fire and smoke run on their own clock, also after the show
    show.boomT += dt;
    if (show.hot > 0) { show.hot = Math.max(0, show.hot - dt * 0.35); debrisMats.forEach((m) => (m.emissiveIntensity = show.hot * show.hot * 2.2)); }
    flash.intensity = show.boomT < 1.5 ? 60 * Math.exp(-show.boomT * 7) : 0;
    show.shake *= Math.exp(-dt * 4.5);
    if (ring.visible) {
      const k = show.boomT / 0.75;
      ring.scale.setScalar(60 + 4200 * (1 - (1 - Math.min(1, k)) ** 3));
      ring.material.opacity = Math.max(0, 0.9 * (1 - k));
      if (k >= 1) ring.visible = false;
    }
    if (scorch.material.opacity > 0) scorch.material.opacity = Math.max(0, scorch.material.opacity - dt * 0.02);
    if (sparks.visible) {
      for (let i = 0; i < N_SPARK; i++) {
        const j = i * 3;
        sparkVel[j + 1] -= G * dt;
        sparkPos[j] += sparkVel[j] * dt; sparkPos[j + 1] += sparkVel[j + 1] * dt; sparkPos[j + 2] += sparkVel[j + 2] * dt;
        if (sparkPos[j + 1] < FLOOR + 4) { sparkPos[j + 1] = FLOOR + 4; sparkVel[j + 1] *= -0.3; sparkVel[j] *= 0.6; sparkVel[j + 2] *= 0.6; }
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparks.material.opacity = Math.max(0, 1 - show.boomT / 1.6);
      if (show.boomT > 1.6) sparks.visible = false;
    }
    for (const f of puffs) {
      f.age += dt;
      if (f.age < 0) { f.s.visible = false; continue; }
      f.s.visible = true;
      const k = f.age / f.life;
      if (k >= 1) { f.s.visible = false; continue; }
      f.v.multiplyScalar(Math.exp(-dt * (f.smoke ? 0.6 : 3)));
      if (!f.smoke) f.v.y += 300 * dt;
      f.s.position.addScaledVector(f.v, dt);
      f.s.scale.setScalar(f.size * (0.2 + 0.8 * (1 - (1 - k) ** 3)));
      if (f.smoke) f.s.material.opacity = 0.5 * Math.min(1, k * 5) * (1 - k);
      else {
        f.s.material.opacity = (1 - k) ** 1.5;
        f.s.material.color.setRGB(1, lerp(0.95, 0.3, Math.min(1, k * 1.6)), lerp(0.75, 0.04, Math.min(1, k * 2.5)));
      }
    }
    // debris: rigid boxes under gravity, bouncing on the floor, tipping flat when they settle
    const n = 2, h = dt / n;
    for (let it = 0; it < n; it++) for (const d of debris) {
      if (d.sleep) continue;
      const m = d.m;
      d.v.y -= G * h;
      m.position.addScaledVector(d.v, h);
      const wl = d.w.length();
      if (wl > 1e-4) m.quaternion.premultiply(qa.setFromAxisAngle(wv.copy(d.w).divideScalar(wl), wl * h));
      let sup = 0, bestK = -1, bestY = -1;
      for (let k = 0; k < 3; k++) {
        corner.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(m.quaternion);
        sup += Math.abs(corner.y) * d.h[k];
        if (d.thin[k] && Math.abs(corner.y) > bestY) { bestY = Math.abs(corner.y); bestK = k; }
      }
      const low = m.position.y - sup;
      if (low < FLOOR + 3) {
        m.position.y += FLOOR + 3 - low;
        if (d.v.y < 0) d.v.y = -d.v.y * 0.3;
        if (d.v.y < 120) d.v.y = 0;
        const fr = Math.exp(-h * 5); d.v.x *= fr; d.v.z *= fr; d.w.multiplyScalar(Math.exp(-h * 9));
        if (d.v.length() < 260) {
          // lie down on the nearest flat side
          corner.set(bestK === 0 ? 1 : 0, bestK === 1 ? 1 : 0, bestK === 2 ? 1 : 0).applyQuaternion(m.quaternion);
          qa.setFromUnitVectors(corner, Y.clone().multiplyScalar(corner.y >= 0 ? 1 : -1)).multiply(m.quaternion);
          m.quaternion.slerp(qa, 1 - Math.exp(-h * 9));
          d.still += h;
          if (d.still > 1.2) { m.quaternion.copy(qa); d.sleep = true; m.position.y = FLOOR + 3 + d.h[bestK]; }
        }
      }
    }

    if (show.phase === 'idle') return;
    show.t += dt;
    const ph = show.phase;
    if (ph === 'arm' && show.t > 0.8) release();
    else if (ph === 'fall') {
      const b = show.body;
      bodyAt(b, show.t);
      let lowY = Infinity;
      for (const c of cornerList) lowY = Math.min(lowY, corner.set(c[0] * H, c[1] * H, c[2] * H).applyQuaternion(b.q).y + b.p.y);
      if (lowY <= FLOOR) explode(b.p.clone());
    } else if (ph === 'boom' && show.t > 1.9) launch();
    else if (ph === 'flight') {
      bodyAt(show.body, Math.min(show.t, show.catchAt));
      if (show.t >= show.catchAt) latch();
    } else if (ph === 'catch' && show.t > 1.9) { show.phase = 'idle'; show.cam = null; }

    // loose cable ends: whip back to the pulleys, then get fired at the catch point
    if (show.phase === 'fall' || show.phase === 'boom' || show.phase === 'flight') {
      const firing = show.phase === 'flight' && show.t >= show.fireAt;
      for (const c of CABLES) {
        if (firing) {
          if (!c.fired) { c.fired = true; c.E0.copy(c.E); }
          const s = clamp((show.t - show.fireAt) / (show.catchAt - show.fireAt), 0, 1);
          c.E.lerpVectors(c.E0, c.T, 1 - (1 - s) * (1 - s) * 0.6 - 0.4 * (1 - s));
        } else {
          const sub = 3, hh = dt / sub;
          for (let i = 0; i < sub; i++) {
            c.Ev.addScaledVector(tmpV.copy(c.park).sub(c.E), 55 * hh).multiplyScalar(Math.exp(-6 * hh));
            c.E.addScaledVector(c.Ev, hh);
          }
        }
        c.hook.position.copy(c.E);
      }
    }
  }

  /* ---------------------------------------------------------------- frame */
  const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const camLocal = new THREE.Vector3();
  let last = performance.now(), frameN = 0;
  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000 || 1 / 60);
    last = now; frameN++;
    const t = now / 1000;
    const { pose, tilt, shot } = targets();

    // cube pose (what the winches are trying to reach)
    const sub = 3, h = dt / sub;
    for (let i = 0; i < sub; i++) {
      P.forEach((p, k) => stepS(p, pose[k], h));
      R.forEach((r, k) => stepS(r, tilt[k], h));
      const sc = show.cam; // drop test: a wide, fixed shot of the whole thing
      look.forEach((l, k) => stepS(l, sc ? sc.look[k] : P[k].x, h));
      const azT = cam.az.target ?? shot[0];
      stepS(cam.az, sc ? sc.az : leanTo >= 0 ? cam.az.x + wrap180(shot[0] - cam.az.x) : azT, h);
      stepS(cam.el, sc ? sc.el : shot[1], h);
      // swoop: pull wide while there's a long way to turn, push back in as it lands
      const rem = Math.abs(wrap180((leanTo >= 0 ? shot[0] : azT) - cam.az.x)) + Math.abs(shot[1] - cam.el.x);
      stepS(cam.dist, sc ? sc.dist : baseDist * (1 + 0.75 * Math.min(1, rem / 110)), h);
    }
    updateShow(dt);
    if (reduceMotion) {
      P.forEach((p, k) => (p.x = pose[k])); R.forEach((r, k) => (r.x = tilt[k])); look.forEach((l, k) => (l.x = pose[k]));
      cam.az.x = cam.az.target ?? shot[0]; cam.el.x = shot[1]; cam.dist.x = baseDist;
    }
    // tiny breathing on the cables while holding
    const hover = reduceMotion ? 0 : Math.sin(t * 0.9) * 4;
    if (show.body) { cube.position.copy(show.body.p); cube.quaternion.copy(show.body.q); } // in free flight
    else {
      cube.position.set(P[0].x, P[1].x + hover, P[2].x);
      tmpE.set(R[0].x * D2R, R[1].x * D2R, R[2].x * D2R, 'YXZ');
      cube.quaternion.setFromEuler(tmpE);
    }
    fcube.position.copy(cube.position); fcube.quaternion.copy(cube.quaternion);

    // camera: orbit the (lagging) look target
    const f = 1 - Math.exp(-dt * 4); smx += (mx - smx) * f; smy += (my - smy) * f;
    const calm = reduceMotion ? 0 : phone() ? 0.35 : 1; // phones: less sway, the face nearly fills the screen
    const idleA = calm * (Math.sin(t * 0.16) * 3 + Math.sin(t * 0.07) * 2);
    const idleE = calm * Math.sin(t * 0.21) * 1.6;
    const az = (cam.az.x + drag.az + smx * 9 + idleA) * D2R;
    const el = clamp(cam.el.x + drag.el - smy * 6 + idleE, -82, 82) * D2R;
    const dist = cam.dist.x * (1 + (reduceMotion ? 0 : Math.sin(t * 0.13) * 0.02));
    const lk = tmpV.set(look[0].x, look[1].x, look[2].x);
    camera.position.set(lk.x + Math.sin(az) * Math.cos(el) * dist, lk.y + Math.sin(el) * dist, lk.z + Math.cos(az) * Math.cos(el) * dist);
    if (show.shake > 0.01) camera.position.add(wv.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(show.shake * 140));
    camera.position.y = Math.max(FLOOR + 120, camera.position.y);
    // dutch tilt that follows the swing
    const rollT = reduceMotion ? 0 : clamp(-cam.az.v * 0.05, -7, 7);
    roll += (rollT - roll) * (1 - Math.exp(-dt * 5));
    camera.up.copy(Y);
    camera.lookAt(lk);
    tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), roll * D2R);
    camera.quaternion.multiply(tmpQ);

    // inverse kinematics: pose → cable lengths; drums turn by the change
    camLocal.copy(camera.position).sub(cube.position).applyQuaternion(tmpQ.copy(cube.quaternion).invert());
    const visFace = (n) => n[0] * camLocal.x + n[1] * camLocal.y + n[2] * camLocal.z > H;
    let speed = 0;
    for (const c of CABLES) {
      const B = c.on ? tmpV.copy(c.local).applyQuaternion(cube.quaternion).add(cube.position) : tmpV.copy(c.E);
      const L = c.A.distanceTo(B);
      c.rate = c.len ? (L - c.len) / dt : 0;
      speed = Math.max(speed, Math.abs(c.rate));
      c.ang += (L - (c.len || L)) / 70;
      c.len = L;
      c.drum.rotation.y = c.ang;
      c.pulley.lookAt(B);
      for (const m of [c.back, c.front]) {
        m.position.copy(c.A).add(B).multiplyScalar(0.5);
        m.scale.set(1, L, 1);
        m.quaternion.setFromUnitVectors(Y, up.copy(B).sub(c.A).normalize());
      }
      // in front of the faces? only if its corner is showing and it heads toward the camera
      const s = [Math.sign(c.local.x), Math.sign(c.local.y), Math.sign(c.local.z)];
      const cornerVis = visFace([s[0], 0, 0]) || visFace([0, s[1], 0]) || visFace([0, 0, s[2]]);
      const out = up.copy(c.local).normalize().applyQuaternion(cube.quaternion);
      const toCam = tmpV.copy(camera.position).sub(B).normalize();
      const inFront = c.on && cornerVis && out.dot(toCam) > 0;
      c.front.visible = inFront; c.back.visible = !inFront;
    }
    for (const e of EDGES) e.m.visible = e.fa.some(visFace);
    for (const k of CORNERS) { const v = visFace([k.c[0], 0, 0]) || visFace([0, k.c[1], 0]) || visFace([0, 0, k.c[2]]); k.meshes.forEach((m) => (m.visible = v)); }

    // floor shadow + bounce glow
    const hgt = cube.position.y - FLOOR;
    shadow.position.set(cube.position.x, FLOOR + 4, cube.position.z);
    shadow.scale.setScalar(900 + hgt * 0.35);
    shadow.material.opacity = clamp(1.1 - hgt / 3200, 0.25, 0.9);
    glow.position.set(cube.position.x, FLOOR + 5, cube.position.z);
    glow.scale.setScalar(2600);
    glow.material.opacity = 0.05;

    // warning beacons: on while the cables are moving
    moving += ((speed > 25 ? 1 : 0) - moving) * (1 - Math.exp(-dt * 6));
    for (const b of beacons) {
      const p = moving * (0.5 + 0.5 * Math.sin(t * 12 + b.ph));
      b.light.intensity = p * 4;
      b.bea.material.color.setRGB(0.35 + 0.65 * p, 0.05 + 0.1 * p, 0.04);
    }
    // dust drifts
    if (!reduceMotion) {
      const pp = dust.pos;
      for (let i = 0; i < dust.n; i++) { pp[i * 3 + 1] += Math.sin(t * 0.3 + i) * 0.4 + 0.15; if (pp[i * 3 + 1] > FLOOR + 6000) pp[i * 3 + 1] = FLOOR; }
      dust.pts.geometry.attributes.position.needsUpdate = true;
    }

    back.render(scene, camera);
    renderFaces();
    front.render(fscene, camera);

    if (frameN % 3 === 0) {
      onTelemetry({
        cables: CABLES.map((c) => ({ id: c.id, len: (c.len * MM) / 1000, rate: (c.rate * MM) / 1000 })),
        pos: [cube.position.x * MM, cube.position.y * MM, cube.position.z * MM],
        rot: [R[0].x, R[1].x, R[2].x],
        cam: [wrap180(cam.az.x + drag.az), cam.el.x + drag.el, (cam.dist.x * MM) / 1000],
        moving: moving > 0.3,
        phase: show.phase,
        latched: CABLES.reduce((n, c) => n + (c.on ? 1 : 0), 0),
      });
    }
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
  return { go, lean, resize, drop, get current() { return cur; }, get busy() { return show.phase !== 'idle'; } };
}
