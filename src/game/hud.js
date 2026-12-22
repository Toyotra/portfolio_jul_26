// Cockpit overlay: radar, crosshair, speed and boost, prompts, and a name tag on every asteroid that holds
// something, so you can see what's out there and pick. Reads the game's state; the only things it changes are through the buttons.
import * as THREE from 'three';

export const COLORS = { project: 0xff6ebe, experience: 0xff9a3d };
export const css = (kind) => '#' + COLORS[kind].toString(16).padStart(6, '0');
// the jet is 19 000 units long, a real one about 19 m: so 1000 units is a metre
export const metres = (u) => Math.round(u / 1000).toLocaleString('en') + ' m';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RANGE = 330000;
// how far to turn to face something: up is positive, right is positive (radians)
const bearing = (ship, p) => {
  const dx = p.x - ship.pos.x, dy = p.y - ship.pos.y, dz = p.z - ship.pos.z, yaw = Math.atan2(-dx, -dz) - ship.att.yaw;
  return { up: Math.atan2(dy, Math.hypot(dx, dz)) - ship.att.pitch, right: -Math.atan2(Math.sin(yaw), Math.cos(yaw)) };
};
const LEVEL = 0.1; // closer than this counts as lined up

export function createHud({ input, touch, entries, on }) {
  const el = document.createElement('div');
  el.className = 'ghud'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <button type="button" class="gh-exit" data-act="exit">✕ back to screens</button>
    <div class="gh-tags">${entries.map((e) => `<div class="gh-tag ${e.kind}" style="--k:${css(e.kind)}"><b>${esc(e.name)}</b><small><em></em> · ${esc(e.kind === 'project' ? 'project' : e.sub)}</small><i></i></div>`).join('')}</div>
    <div class="gh-aim"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" /><path d="M32 4v12M32 48v12M4 32h12M48 32h12" /></svg><i></i></div>
    <div class="gh-top">
      <div class="ghud-panel gh-count"><small>found</small><b>0</b>/<span>${entries.length}</span><div class="gh-nav"><svg viewBox="0 0 24 24"><path d="M12 2l9 11h-5.5v9h-7v-9H3z" /></svg><div><b></b><small></small></div></div></div>
    </div>
    <div class="ghud-panel gh-hint" role="status"><span></span><button type="button" data-act="hint" aria-label="Hide tips">✕</button></div>
    <div class="gh-prompt"><kbd>E</kbd><span></span></div>
    <div class="ghud-panel gh-radar"><canvas width="336" height="336"></canvas></div>
    <div class="ghud-panel gh-drive">
      <div class="gh-speed"><b>0</b><small>m/s</small></div>
      <div class="gh-boost"><small>boost</small><span><i></i></span></div>
      <div class="gh-btns"><button type="button" data-act="map">map <kbd>M</kbd></button><button type="button" data-act="sound"></button><button type="button" data-act="pause">menu <kbd>esc</kbd></button></div>
    </div>
    <div class="gh-touch"><div class="gh-stick"><i></i></div><div class="gh-pad">
      <button type="button" data-hold="boost">boost</button><button type="button" data-hold="brake">brake</button><button type="button" data-hold="fire" class="fire">fire</button></div></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  el.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a) { e.target.blur(); on[a](); } });
  const prompt = $('.gh-prompt'); prompt.addEventListener('click', () => on.use());
  if (touch) { el.classList.add('touch'); document.documentElement.classList.add('touch-fly'); input.bindStick($('.gh-stick'), $('.gh-stick i')); el.querySelectorAll('[data-hold]').forEach((b) => input.bindHold(b, b.dataset.hold)); }

  const back = document.createElement('button');
  back.type = 'button'; back.className = 'gh-return'; back.innerHTML = '<b>▶</b> <span>back to the cockpit</span>';
  back.addEventListener('click', () => on.fly()); document.body.append(back);

  const g = $('.gh-radar canvas').getContext('2d'), aim = $('.gh-aim'), v = new THREE.Vector3();
  const text = (node, s) => { if (node.textContent !== s) node.textContent = s; };
  const parts = { speed: $('.gh-speed b'), boost: $('.gh-boost i'), boostBox: $('.gh-boost'), found: $('.gh-count b'), nav: $('.gh-nav'), navArrow: $('.gh-nav svg'), navWay: $('.gh-nav b'), navName: $('.gh-nav small'), hint: $('.gh-hint'), hintText: $('.gh-hint span'), prompt: $('.gh-prompt span'), sound: $('[data-act="sound"]') };
  const tags = [...el.querySelectorAll('.gh-tag')].map((node, i) => ({ node, e: entries[i], dist: node.querySelector('em'), w: 0, h: 0, d: 0 })), order = [...tags];
  let panels = [], top = 80; // where the interface is, so names keep out from under it
  let n = 0, next = null;

  // which way to the nearest one still to open, in the words you'd steer by
  function guide(ship) {
    const far = (e) => v.set(e.pos.x, e.pos.y, e.pos.z).distanceTo(ship.pos);
    if (next?.status === 'discovered') next = null;
    for (const e of entries) if (e.status !== 'discovered' && (!next || far(e) < far(next) * 0.75)) next = e; // clearly nearer, so it doesn't flicker between two
    parts.nav.classList.toggle('on', !!next); if (!next) return;
    const { up, right } = bearing(ship, next.pos), vert = up > LEVEL ? 'up' : up < -LEVEL ? 'down' : '', side = right > LEVEL ? 'right' : right < -LEVEL ? 'left' : '';
    const way = [vert, side].filter(Boolean).join(' + ');
    text(parts.navWay, !way ? 'straight ahead' : Math.abs(right) > 1.9 ? `behind you: ${way}` : `go ${way}`);
    text(parts.navName, `${metres(far(next))} · ${next.name}`);
    parts.navArrow.style.transform = `rotate(${way ? Math.atan2(side ? right : 0, vert ? up : 0).toFixed(2) : 0}rad)`;
    parts.nav.style.setProperty('--k', css(next.kind)); parts.nav.classList.toggle('ahead', !way);
  }

  function radar(ship, rocks, specials) {
    const S = 336, R = S / 2, sin = Math.sin(ship.att.yaw), cos = Math.cos(ship.att.yaw);
    g.clearRect(0, 0, S, S); g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, 7); g.clip();
    g.strokeStyle = 'rgba(94,240,255,.2)'; g.lineWidth = 2;
    for (const k of [0.33, 0.66, 0.985]) { g.beginPath(); g.arc(R, R, R * k, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(R, 0); g.lineTo(R, S); g.moveTo(0, R); g.lineTo(S, R); g.stroke();
    // nose-up: turn the world by the ship's heading
    const at = (p) => { const dx = p.x - ship.pos.x, dz = p.z - ship.pos.z; return [((dx * cos - dz * sin) / RANGE) * R, ((dx * sin + dz * cos) / RANGE) * R]; };
    g.fillStyle = 'rgba(180,197,226,.5)';
    for (const k of rocks) if (k.alive && k.size > 0.2) { const [x, y] = at(k.pos); if (x * x + y * y < R * R) { const s = k.radius > 9000 ? 5 : 3; g.fillRect(R + x - s / 2, R + y - s / 2, s, s); } }
    for (const k of specials) {
      let [x, y] = at(k.pos); const d = Math.hypot(x, y), edge = R - 28; const far = d > edge; if (far) { x *= edge / d; y *= edge / d; } // further than the radar reaches: its direction, on the rim
      const s = far ? 4 : 7.5; g.fillStyle = g.strokeStyle = css(k.entry.kind); g.lineWidth = 3;
      g.beginPath(); if (k.entry.kind === 'project') { g.moveTo(R + x, R + y - s * 1.3); g.lineTo(R + x + s * 1.3, R + y); g.lineTo(R + x, R + y + s * 1.3); g.lineTo(R + x - s * 1.3, R + y); g.closePath(); } else g.rect(R + x - s, R + y - s, s * 2, s * 2);
      k.entry.status === 'hidden' ? g.stroke() : g.fill();
      if (k.entry === next) { g.strokeStyle = '#fff'; g.beginPath(); g.arc(R + x, R + y, s * 1.3 + 6, 0, 7); g.stroke(); }
      // ▲ it's above where you're heading, ▼ it's below
      const { up } = bearing(ship, k.pos);
      if (k.entry.status !== 'discovered' && Math.abs(up) > LEVEL) { const u = up > 0 ? -1 : 1, b = R + y + u * (s * 1.3 + 9); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(R + x, b + u * 9); g.lineTo(R + x - 7, b); g.lineTo(R + x + 7, b); g.fill(); }
    }
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(R, R - 13); g.lineTo(R + 9, R + 10); g.lineTo(R, R + 5); g.lineTo(R - 9, R + 10); g.fill();
    g.restore();
  }
  // name tags, nearest first. One that would land on top of a nearer one shrinks to just its dot
  function names(ship, camera, target) {
    const k = innerHeight / 2 / Math.tan(camera.fov * Math.PI / 360);
    if (n % 30 === 0) {
      panels = [...el.querySelectorAll('.ghud-panel, .gh-exit, .gh-stick, .gh-pad button'), ...document.querySelectorAll('.mark, .links, .sections')].map((p) => p.getBoundingClientRect()).filter((b) => b.width).map((b) => [b.left - 6, b.top - 6, b.right + 6, b.bottom + 6]);
      top = innerWidth > 860 ? 112 : 70;
    }
    const taken = [...panels];
    for (const t of tags) t.d = v.set(t.e.pos.x, t.e.pos.y, t.e.pos.z).distanceTo(ship.pos);
    order.sort((a, b) => a.d - b.d);
    for (const t of order) {
      v.set(t.e.pos.x, t.e.pos.y, t.e.pos.z).sub(ship.pos).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v.z, size = (t.e.status === 'hidden' ? t.e.radius * 1.15 : 5200) * k / Math.max(depth, 1);
      v.applyMatrix4(camera.projectionMatrix);
      let x = (v.x + 1) / 2 * innerWidth; const cy = (1 - v.y) / 2 * innerHeight; let y = cy - size - 8; const on = depth > 8000 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.1;
      t.node.classList.toggle('on', on); if (!on) continue;
      if (!t.w || n % 30 === 0) { t.w = t.node.offsetWidth; t.h = t.node.offsetHeight; }
      // keep the whole name on screen; if its place above the rock is taken by a panel, it goes on or below the rock instead
      x = Math.min(innerWidth - t.w / 2 - 10, Math.max(t.w / 2 + 10, x));
      const free = (b) => b >= top && !panels.some((p) => x - t.w / 2 < p[2] && x + t.w / 2 > p[0] && b - t.h < p[3] && b > p[1]);
      y = [y, cy + t.h / 2, cy + size + t.h + 10].find(free) ?? y;
      const aimed = target?.entry === t.e, r = [x - t.w / 2 - 4, y - t.h, x + t.w / 2 + 4, y], clash = taken.some((b) => r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1]);
      if (!clash) taken.push(r);
      t.node.classList.toggle('dot', clash); t.node.classList.toggle('aimed', aimed); t.node.classList.toggle('done', t.e.status === 'discovered');
      t.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; t.node.style.opacity = aimed ? 1 : Math.max(0.5, 1 - t.d / 1500000).toFixed(2);
      if (n % 10 === 0) text(t.dist, metres(t.d));
    }
  }
  return {
    show(v) { if (!v) { prompt.classList.remove('on'); parts.hint.classList.remove('on'); } el.classList.toggle('on', v); el.setAttribute('aria-hidden', String(!v)); },
    canReturn(v) { back.classList.toggle('on', v); },
    set sound(v) { text(parts.sound, v ? 'sound on' : 'sound off'); parts.sound.setAttribute('aria-pressed', String(v)); },
    set found(v) { text(parts.found, String(v)); },
    hint(s) {
      // on a phone there's no room to leave it up: each tip shows for a few seconds
      if (s !== parts.hint._last) { parts.hint._last = s; parts.hint._at = performance.now(); }
      if (touch && performance.now() - parts.hint._at > 5000) s = '';
      parts.hint.classList.toggle('on', !!s); if (s && parts.hint._s !== s) { parts.hint._s = s; parts.hintText.innerHTML = s; }
    },
    update({ ship, camera, rocks, specials, capsule, target }) {
      names(ship, camera, target);
      if (!touch) aim.style.transform = `translate(${input.px}px, ${input.py}px)`;
      aim.classList.toggle('hot', !!target); prompt.classList.toggle('on', !!capsule);
      if (capsule) text(parts.prompt, `${touch ? 'tap to open' : 'open'} ${capsule.entry.name}`);
      if (n % 5 === 0) guide(ship);
      if (n++ % 2 === 0 && !touch) radar(ship, rocks, specials);
      if (n % 5) return;
      text(parts.speed, String(Math.round(Math.abs(ship.speed) / 1000)));
      parts.boost.style.transform = `scaleX(${ship.energy.toFixed(3)})`; parts.boostBox.classList.toggle('spent', ship.spent);
    },
    esc,
  };
}
