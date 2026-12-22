// Full-screen chart. Drawn straight from the registry and the live ship, so a marker is always where the
// thing really is. The list beside it does everything the chart does, for keyboards and screen readers.
import { css, metres } from './hud.js';
import { STATUS } from './data.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createMap({ registry, ship, rocks, modal, onOpen }) {
  const el = document.createElement('div');
  el.className = 'modal gmap'; el.id = 'map'; el.hidden = true;
  el.innerHTML = `<div class="gmap-inner" role="dialog" aria-modal="true" aria-labelledby="gmap-t">
      <button class="close" aria-label="Close">esc ✕</button>
      <div class="gmap-chart"><canvas></canvas><div class="gmap-tip"></div>
        <div class="gmap-zoom"><button type="button" data-z="1.4" aria-label="Zoom in">+</button><button type="button" data-z="0.714" aria-label="Zoom out">−</button><button type="button" data-z="0">recenter</button></div></div>
      <aside class="gmap-side"><p class="d-tag">navigation</p><h3 id="gmap-t">Star chart</h3>
        <div class="gmap-filters" role="group" aria-label="Filter">
          <button type="button" data-f="project" aria-pressed="true"><i class="pj"></i>projects</button><button type="button" data-f="experience" aria-pressed="true"><i class="xp"></i>experience</button>
          <button type="button" data-f="new" aria-pressed="true">undiscovered</button><button type="button" data-f="found" aria-pressed="true">discovered</button></div>
        <div class="gmap-info" aria-live="polite"></div><ul class="gmap-list"></ul></aside></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s), box = $('.gmap-chart'), canvas = $('canvas'), g = canvas.getContext('2d'), tip = $('.gmap-tip');
  const M = modal(el, $('.close'));
  const show = { project: true, experience: true, new: true, found: true };
  let cx = 0, cz = 0, zoom = 0.0004, sel = null, hover = null, W = 0, H = 0, spots = [];
  const seen = (e) => show[e.kind] && (e.status === 'discovered' ? show.found : show.new);
  const dist = (e) => Math.hypot(e.pos.x - ship.pos.x, e.pos.y - ship.pos.y, e.pos.z - ship.pos.z);
  const X = (x) => W / 2 + (x - cx) * zoom, Y = (z) => H / 2 + (z - cz) * zoom;

  function glyph(e, x, y, s) {
    g.beginPath();
    if (e.kind === 'project') { g.moveTo(x, y - s * 1.25); g.lineTo(x + s * 1.25, y); g.lineTo(x, y + s * 1.25); g.lineTo(x - s * 1.25, y); g.closePath(); } else g.rect(x - s, y - s, s * 2, s * 2);
  }
  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2); W = box.clientWidth; H = box.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const step = [50000, 100000, 200000, 400000].find((k) => k * zoom > 60) || 800000;
    g.strokeStyle = 'rgba(94,240,255,.09)'; g.lineWidth = 1; g.beginPath();
    for (let x = Math.ceil((cx - W / 2 / zoom) / step) * step; X(x) < W; x += step) { g.moveTo(X(x), 0); g.lineTo(X(x), H); }
    for (let z = Math.ceil((cz - H / 2 / zoom) / step) * step; Y(z) < H; z += step) { g.moveTo(0, Y(z)); g.lineTo(W, Y(z)); }
    g.stroke();
    g.fillStyle = 'rgba(180,197,226,.3)'; for (const k of rocks) if (k.alive && k.size > 0.1) { const s = Math.max(1, k.radius * zoom); g.beginPath(); g.arc(X(k.pos.x), Y(k.pos.z), s, 0, 7); g.fill(); }
    const sx = X(ship.pos.x), sy = Y(ship.pos.z);
    const taken = [], hit = (a) => taken.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
    spots = [];
    const list = registry.entries.filter(seen);
    for (const e of list) { const x = X(e.pos.x), y = Y(e.pos.z); taken.push([x - 12, y - 12, x + 12, y + 12]); }
    taken.push([sx - 12, sy - 12, sx + 12, sy + 12]);
    g.font = '500 11px "JetBrains Mono", monospace'; g.textBaseline = 'middle';
    for (const e of list) {
      const x = X(e.pos.x), y = Y(e.pos.z), s = e === hover || e === sel ? 9 : 7, c = css(e.kind); spots.push({ e, x, y });
      if (x < -200 || y < -50 || x > W + 50 || y > H + 50) continue;
      g.strokeStyle = g.fillStyle = c; g.lineWidth = 2; glyph(e, x, y, s);
      if (e.status === 'discovered') g.fill(); else { g.save(); g.fillStyle = '#080b1c'; g.fill(); g.restore(); g.stroke(); if (e.status === 'revealed') { glyph(e, x, y, s * 0.45); g.fillStyle = c; g.fill(); } }
      if (e === sel) { g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.stroke(); }
      const name = e.name.length > 30 && e !== hover && e !== sel ? e.name.slice(0, 29) + '…' : e.name, tw = g.measureText(name).width;
      const spot = [[x + 16, y], [x - 16 - tw, y], [x - tw / 2, y + 21], [x - tw / 2, y - 21], [x + 14, y + 16], [x + 14, y - 16]].find(([a, b]) => !hit([a - 2, b - 7, a + tw + 2, b + 7])) || [x + 16, y];
      taken.push([spot[0] - 2, spot[1] - 7, spot[0] + tw + 2, spot[1] + 7]);
      g.fillStyle = e.status === 'discovered' ? c : '#e6f6ff'; g.fillText(name, ...spot);
    }
    g.save(); g.translate(sx, sy); g.rotate(-ship.att.yaw); g.fillStyle = '#fff'; g.shadowColor = '#5ef0ff'; g.shadowBlur = 12;
    g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.fill(); g.restore();
    // scale bar
    g.fillStyle = 'rgba(230,246,255,.7)'; g.fillRect(16, H - 18, step * zoom, 2); g.fillText(metres(step), 16, H - 29);
  }
  function info() {
    const e = sel;
    $('.gmap-info').innerHTML = e ? `<p class="d-tag" style="color:${css(e.kind)}">${e.kind} · ${STATUS[e.status]}</p><h4>${esc(e.name)}</h4><p>${esc(e.sub)}<br>${esc(e.date)} · ${metres(dist(e))} away</p><p>${esc(e.text)}</p>
      <div><button type="button" class="go" data-do="open">open it now</button></div>`
      : '<p>Pick a marker to see what it is and how far. The white arrow is you, pointing the way you’re facing.</p>';
  }
  function rows() {
    $('.gmap-list').innerHTML = registry.entries.filter(seen).map((e) => `<li><button type="button" data-id="${registry.entries.indexOf(e)}" class="${e === sel ? 'on' : ''}" style="--k:${css(e.kind)}"><i class="${e.kind === 'project' ? 'pj' : 'xp'} ${e.status}"></i><span>${esc(e.name)}<small>${esc(e.sub)}</small></span><em>${metres(dist(e))}</em></button></li>`).join('') || '<li class="none">nothing matches those filters</li>';
  }
  const refresh = () => { draw(); info(); rows(); };
  function pick(e, center) { sel = e; if (center) { cx = e.pos.x; cz = e.pos.z; } refresh(); }
  function zoomAt(k, x = W / 2, y = H / 2) { const wx = cx + (x - W / 2) / zoom, wz = cz + (y - H / 2) / zoom; zoom = Math.max(0.00018, Math.min(0.004, zoom * k)); cx = wx - (x - W / 2) / zoom; cz = wz - (y - H / 2) / zoom; draw(); }
  function recenter() { cx = ship.pos.x; cz = ship.pos.z; draw(); }

  const near = (ev) => { const b = canvas.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top; let best = null, d = ev.pointerType === 'touch' ? 30 : 18; for (const s of spots) { const k = Math.hypot(s.x - x, s.y - y); if (k < d) { d = k; best = s; } } return best; };
  const touches = new Map(); let moved = 0, pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size === 1) moved = 0; pinch = 0; });
  canvas.addEventListener('pointermove', (e) => {
    const p = touches.get(e.pointerId);
    if (p) {
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = canvas.getBoundingClientRect(); if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pinch = d; } else if (moved > 5) { cx -= dx / zoom; cz -= dy / zoom; draw(); }
      return;
    }
    const s = near(e); if ((s?.e || null) !== hover) { hover = s?.e || null; draw(); }
    canvas.style.setProperty('--grab', hover ? 'pointer' : 'grab'); tip.classList.toggle('on', !!hover);
    if (hover) { tip.innerHTML = `<b>${esc(hover.name)}</b>${hover.kind} · ${STATUS[hover.status]} · ${metres(dist(hover))}`; tip.style.transform = `translate(${Math.min(s.x + 14, W - 250)}px, ${Math.min(s.y + 18, H - 60)}px)`; }
  });
  const up = (e) => { if (!touches.delete(e.pointerId)) return; pinch = 0; if (moved <= 5 && e.type === 'pointerup') { const s = near(e); if (s) pick(s.e); } };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; tip.classList.remove('on'); draw(); } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const b = canvas.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.z !== undefined) return +b.dataset.z ? zoomAt(+b.dataset.z) : recenter();
    if (b.dataset.f) { show[b.dataset.f] = !show[b.dataset.f]; b.setAttribute('aria-pressed', String(show[b.dataset.f])); if (sel && !seen(sel)) sel = null; return refresh(); }
    if (b.dataset.id) { pick(registry.entries[+b.dataset.id], true); return el.querySelector(`.gmap-list [data-id="${b.dataset.id}"]`)?.focus({ preventScroll: true }); }
    if (b.dataset.do) { const it = sel; M.close(); onOpen(it); }
  });
  new ResizeObserver(() => { if (!el.hidden) draw(); }).observe(box);
  registry.onChange(() => { if (!el.hidden) refresh(); });
  return {
    el, close: M.close, get open() { return !el.hidden; },
    show() { M.open(); W = box.clientWidth; H = box.clientHeight; zoom = Math.min(W, H) / 1750000; cx = ship.pos.x * 0.5; cz = ship.pos.z * 0.5; refresh(); },
  };
}
