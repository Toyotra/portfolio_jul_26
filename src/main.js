import './style.css';
import './cursor.js';
import { createScene } from './scene.js';
import { createGame } from './game/index.js';
// all site content comes from Supabase (falls back to src/data/*.json), see content.js
import {
  face, projects, experiences, awards, cats, music, home, sections,
  contact as CONTACT, skills as SKILLS, stats as STATS,
} from './content.js';
import { skillIcon } from './skill-icons.js';

// the visitor's own choice (flight menu) wins over the system setting
let savedMotion = null;
try { savedMotion = localStorage.getItem('perihelion.calm'); } catch { /* private window */ }
let reduceMotion = savedMotion ? savedMotion === '1' : matchMedia('(prefers-reduced-motion: reduce)').matches;

// flying isn't ready for phones and tablets yet: choosing it there opens a note that says so.
// The touch controls are all still in src/game; set this to true to bring them back.
const FLY_ON_MOBILE = false;
const noFly = !FLY_ON_MOBILE && matchMedia('(pointer: coarse)').matches;

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// JSON text formatting: *word* = accent highlight, _word_ = grey. Everything else is escaped.
const fmt = (str, accentTag = 'span class="acc"') => {
  const close = accentTag.split(' ')[0];
  return esc(str ?? '')
    .replace(/\*(.+?)\*/g, `<${accentTag}>$1</${close}>`)
    .replace(/(^|[\s(])_(.+?)_(?=[\s).,!?]|$)/g, '$1<span class="muted">$2</span>');
};
const pad2 = (n) => String(n).padStart(2, '0');

const ORDER = ['home', 'work', 'builds', 'honors', 'stack', 'contact'];
const LABEL = Object.fromEntries(ORDER.map((id) => [id, sections[id]?.nav || id]));
const TITLE = Object.fromEntries(ORDER.map((id) => [id, id === 'home' ? 'Pilot' : sections[id]?.title || id]));
const FACE_EL = Object.fromEntries(ORDER.map((id) => [id, $(`.face[data-face="${id}"]`)]));
const scrollerOf = (i) => $('.fb', FACE_EL[ORDER[i]]);

const url = (v) => (/^(https?:|mailto:|\/)/.test(v) ? v : 'https://' + v);
// the resume: a link in Supabase's contact.resume wins, any other text there (e.g. "on-request") means this one, empty hides it
const RESUME = 'https://drive.google.com/file/d/1wgzz3oqXSzwwx6K8LilQnhLwxvyoaHtr/view?usp=sharing';
const RESUME_URL = !CONTACT.resume ? '' : /^(https?:\/\/|[\w-]+(\.[\w-]+)+\/)/i.test(CONTACT.resume) ? url(CONTACT.resume) : RESUME;
const RESUME_ATTRS = `href="${esc(RESUME_URL)}" target="_blank" rel="noopener"`;
const CONTACT_LINKS = [
  CONTACT.email && ['email', 'mailto:' + CONTACT.email, CONTACT.email],
  ...['linkedin', 'github', 'devpost'].filter((k) => CONTACT[k]).map((k) => [k, url(CONTACT[k]), CONTACT[k].replace(/^https?:\/\/(www\.)?/, '')]),
].filter(Boolean);
const work = experiences.work, volunteer = experiences.volunteer, fellowships = experiences.fellowships || [];

/* ------------------------------------------------------------- face text */
for (const id of ORDER) {
  const el = FACE_EL[id], sec = sections[id] || {};
  $('.fh-t', el).textContent = TITLE[id];
  $('.fh-t', el).dataset.text = TITLE[id];
  if ($('.kicker', el)) $('.kicker', el).innerHTML = fmt(sec.kicker);
}
$('#hero-name').innerHTML = (home.name || []).map((n) => `<span>${esc(n)}</span>`).join('');
$('#hero-tag').innerHTML = fmt(home.tagline, 'b');
const BIO = (home.bio?.paragraphs || []).map((p) => fmt(p));
$('#bio').innerHTML = `
  <div class="bio-head"><b>${esc(home.bio?.title || '')}</b><span>${esc(home.bio?.subtitle || '')}</span></div>
  ${BIO.map((p) => `<p>${p}</p>`).join('')}`;
$('.big-line').innerHTML = fmt(sections.contact?.bigLine, 'em');
// every face ends with an explicit "next" button (scrolling past the end does the same)
ORDER.forEach((id, i) => {
  const last = i === ORDER.length - 1;
  const b = document.createElement('button');
  b.className = 'fnext';
  b.innerHTML = last ? '<span>back to the top</span><b>↑ 01</b>' : `<span>next · ${esc(LABEL[ORDER[i + 1]])}</span><b>${pad2(i + 2)} →</b>`;
  b.addEventListener('click', () => (last ? go('home') : flow(1)));
  $('.fb', FACE_EL[id]).append(b);
});
$('.foot').textContent = sections.contact?.footer || '';

/* experience */
function renderLog(list) {
  $('#log').innerHTML = list.map((w, i) => `
    <li style="--i:${Math.min(i, 12)}">
      <button class="log-row" aria-expanded="false">
        <img class="log-logo" src="${w.thumbnail}" alt="" loading="lazy" />
        <span class="log-role">${esc(w.name)}<span class="log-co">${esc(w.company)}</span></span>
        <span class="log-date">${esc(w.date)}<span class="plus">+</span></span>
      </button>
      <div class="log-body"><div><ul>${w.bulletPoints.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div></div>
    </li>`).join('');
}
$('#log').addEventListener('click', (e) => {
  const row = e.target.closest('.log-row');
  if (!row) return;
  const li = row.parentElement;
  li.classList.toggle('open');
  row.setAttribute('aria-expanded', li.classList.contains('open'));
});
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
  renderLog({ work, volunteer, fellowships }[t.dataset.tab] || work);
}));
renderLog(work);

/* builds */
$('#grid').innerHTML = projects.map((p, i) => `
  <button class="card ${i === 0 ? 'wide' : ''}" style="--i:${Math.min(i, 12)}" data-open="${i}" aria-label="Open ${esc(p.short)}">
    <span class="card-img"><img src="${p.thumbnail}" alt="" decoding="async" /></span>
    <span class="card-n">${pad2(i + 1)}/${pad2(projects.length)}</span>
    <span class="card-meta"><span class="card-tag">${esc(p.tag)}</span><h3>${esc(p.short)}</h3><p>${esc(p.sub)}</p></span>
  </button>`).join('');
$('#grid').addEventListener('click', (e) => { const c = e.target.closest('[data-open]'); if (c) openDossier(+c.dataset.open); });

/* honors */
$('#stats').innerHTML = STATS.map((st, i) => `<div class="stat" style="--i:${i}"><b>${esc(st.value)}</b><span>${esc(st.label)}</span></div>`).join('');
$('#honor-list').innerHTML = awards.map((a, i) => {
  const t = esc(a.title).replace(/^(\([^)]*\$[^)]*\))/, '<span class="money">$1</span>');
  return `<li style="--i:${Math.min(i + 2, 16)}"><span class="h-n">${pad2(i + 1)}</span><span class="h-title">${t}</span><span class="h-date">${esc(a.date)}</span></li>`;
}).join('');

/* skills: one card per category, a tile with its logo per skill */
$('#stack-list').innerHTML = Object.entries(SKILLS).map(([k, v], i) => `
  <section class="stack-col" style="--i:${i}">
    <h4><span>${pad2(i + 1)}</span>${esc(k)}<em>${v.length}</em></h4>
    <ul>${v.map((s) => { const ic = skillIcon(s); return `<li style="--c:${ic.color}"><i class="sk-ic">${ic.svg}</i><b>${esc(s)}</b></li>`; }).join('')}</ul>
  </section>`).join('');

/* contact */
const LINKS = [
  ...CONTACT_LINKS.map(([label, href, text]) => [href, label, label === 'email' ? text : '↗']),
  RESUME_URL && [RESUME_URL, 'resume.pdf', '↗'],
].filter(Boolean);
$('#contact-links').innerHTML = LINKS.map(([href, label, hint], i) =>
  `<a style="--i:${i}" href="${esc(href)}" ${href.startsWith('mailto') ? '' : 'target="_blank" rel="noopener"'}><b>${esc(label)}</b><span>${esc(hint)}</span></a>`).join('');

/* --------------------------------------------------------------------- HUD */
$('#mark-name').textContent = (home.name || ['JAD', 'MENKARA']).join(' ');
$('#mark-sub').textContent = home.bio?.subtitle || 'robotics + mechatronics';
$('#links').innerHTML = [
  ...CONTACT_LINKS.filter(([l]) => l !== 'email').map(([l, href]) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(l)}</a>`),
  CONTACT.email && `<a href="mailto:${esc(CONTACT.email)}">email</a>`,
  RESUME_URL && `<a ${RESUME_ATTRS} class="primary">résumé</a>`,
].filter(Boolean).join('');
$('#sections').innerHTML = (noFly ? '<button data-fly class="sec-fly"><i>▶</i><span>fly</span></button>' : '<button data-fly class="sec-fly play"><i>▶</i><span>steal my jet</span></button>') + '<button data-ext class="sec-ext"><i>00</i><span>the jet</span></button>' + ORDER.map((id, i) => `<button data-i="${i}"><i>${pad2(i + 1)}</i><span>${esc(LABEL[id])}</span></button>`).join('') + '<b class="sec-ind" aria-hidden="true"></b>';
const secBtns = [...document.querySelectorAll('#sections [data-i]')];
const extBtn = $('#sections [data-ext]');
const flyBtn = $('#sections [data-fly]');
const secInd = $('.sec-ind');

/* ------------------------------------------------------------- navigation */
let cur = 0;
const scene = createScene({
  faces: FACE_EL, order: ORDER, labels: ORDER.map((id) => LABEL[id]), reduceMotion,
  onPick: (i) => go(ORDER[i]),
  onArrive: (i) => arrive(ORDER[i]),
});

function setInd(pull = 0, dir = 0) {
  const a = exploring ? flyBtn : extOn ? extBtn : secBtns[cur];
  if (!a) return;
  let top = a.offsetTop, h = a.offsetHeight;
  const n = secBtns[cur + dir];
  if (pull && n) {
    if (dir > 0) h += (n.offsetTop + n.offsetHeight - top - h) * pull;
    else { const d = top - n.offsetTop; top -= d * pull; h += d * pull; }
  }
  $('#sections').classList.toggle('pulling', pull > 0);
  secInd.style.transform = `translateY(${top}px)`;
  secInd.style.height = h + 'px';
}
function setCue(pull = 0) {
  const last = cur === ORDER.length - 1;
  $('.cue-k').textContent = last ? 'scroll ↑' : 'scroll ↓';
  $('.cue-next').textContent = last ? 'back up' : 'next · ' + LABEL[ORDER[cur + 1]];
  $('.cue-bar i').style.transform = `scaleX(${pull.toFixed(3)})`;
  $('#cue').classList.toggle('pulling', pull > 0);
}
function go(id, { instant = false } = {}) {
  const i = ORDER.indexOf(id);
  if (i < 0) return;
  const wasOut = extOn || exploring;
  if (exploring) land();
  if (extOn) setExtUI(false); // picking a section brings you back in
  if (i === cur && !instant && !wasOut) { scene.lean(-1, 0); setInd(); setCue(); return; }
  cur = i;
  document.documentElement.dataset.sec = id; // the HUD wears this screen's colours
  scene.go(i, { instant });
  secBtns.forEach((b, j) => b.classList.toggle('on', j === i));
  setInd(); setCue();
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  if (id === 'home' && matchMedia('(pointer: fine)').matches) setTimeout(() => $('#cmd').focus({ preventScroll: true }), instant ? 0 : 1200);
}
const step = (d) => go(ORDER[(cur + d + ORDER.length) % ORDER.length]);

/* external view: step outside and look at the whole jet */
let extOn = false;
/* the cockpit: flying is one more camera mode, next to the jet view and the screens */
let exploring = false;
function fly() {
  if (noFly) { WIP.open(); return; }
  if (exploring) return;
  if (extOn) setExtUI(false);
  exploring = true;
  document.activeElement?.blur?.();
  scene.lean(-1, 0); scene.explore();
  exploreUI(true);
}
function land() { exploring = false; game.leave(); exploreUI(false); }
function exploreUI(on) {
  document.documentElement.classList.toggle('exploring', on);
  flyBtn.classList.toggle('on', on);
  if (on) { secBtns.forEach((b) => b.classList.remove('on')); document.documentElement.dataset.sec = 'jet'; history.replaceState(null, '', '#fly'); }
  setInd();
}
const extCard = $('#ext-card'), extTag = $('#ext-tag');
$('#ext-title').innerHTML = (home.name || ['JAD', 'MENKARA']).map((w, k) =>
  `<span class="w">${[...w].map((ch, j) => `<span style="--d:${k * 5 + j}">${esc(ch)}</span>`).join('')}</span>`).join(' ');
let tagRun = 0;
async function typeTag() {
  const run = ++tagRun, text = home.catchphrase || '';
  extTag.textContent = '';
  if (reduceMotion) { extTag.textContent = text; return; }
  await sleep(700);
  for (const ch of text) { if (run !== tagRun) return; extTag.textContent += ch; await sleep(26); }
}
function setExtUI(on) {
  extOn = on;
  extCard.hidden = !on;
  document.documentElement.classList.toggle('ext-on', on);
  extBtn.classList.toggle('on', on);
  secBtns.forEach((b, j) => b.classList.toggle('on', !on && j === cur));
  setInd();
  if (on) {
    $('#ext-name').textContent = scene.extName;
    extCard.classList.remove('show'); void extCard.offsetWidth; extCard.classList.add('show');
    typeTag();
  } else tagRun++;
  const want = on ? 'jet' : ORDER[cur];
  if (want) document.documentElement.dataset.sec = want;
  if (want && location.hash.slice(1) !== want) history.replaceState(null, '', '#' + want);
}
function setExt(on, opts) { if (on === extOn) return; if (exploring) land(); scene.external(on, opts); setExtUI(on); }
function extView(d) { scene.extView(d); $('#ext-name').textContent = scene.extName; }
$('#ext-back').addEventListener('click', () => setExt(false));
$('#ext-prev').addEventListener('click', () => extView(-1));
$('#ext-next').addEventListener('click', () => extView(1));
// the 3D scene holds still behind a popup, which frees the whole machine for it
new MutationObserver(() => { scene.pause(modalOpen()); document.documentElement.classList.toggle('popup', modalOpen()); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
const modalOpen = () => ['#dossier', '#vault', '#map', '#pause', '#find', '#fly-wip', '#reward'].some((s) => $(s) && !$(s).hidden);
const atEdge = (sc, dir) => !sc || (dir > 0 ? sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4 : sc.scrollTop <= 4);
function flow(dir) {
  const n = cur + dir;
  if (n < 0 || n >= ORDER.length) return false;
  const sc = scrollerOf(n);
  if (sc) sc.scrollTop = dir > 0 ? 0 : sc.scrollHeight;
  go(ORDER[n]);
  return true;
}

// smooth programmatic scrolling (wheel outside the screen, arrow keys)
let gSc = null, gY = 0, gRaf = 0;
function glide(sc, dy) {
  if (gSc !== sc || !gRaf) { gSc = sc; gY = sc.scrollTop; }
  gY = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, gY + dy));
  if (reduceMotion) { sc.scrollTop = gY; return; }
  if (!gRaf) gRaf = requestAnimationFrame(gStep);
}
function gStep() {
  const d = gY - gSc.scrollTop;
  if (Math.abs(d) < 0.6) { gSc.scrollTop = gY; gRaf = 0; return; }
  gSc.scrollTop += d * 0.2;
  gRaf = requestAnimationFrame(gStep);
}

/* scroll: read the face, keep scrolling past its end and the camera flies on */
const PULL = 280;
let acc = 0, lastWheel = 0, lastMag = 0, lastDir = 0, armed = false, swallow = false, relax = 0;
function setPull(p, dir) {
  scene.lean(p ? cur + dir : -1, p);
  setInd(p, dir); setCue(dir > 0 ? p : 0);
}
function pushPull(dir, amount) {
  const n = cur + dir;
  if (n < 0 || n >= ORDER.length) { armed = false; return; }
  acc += amount;
  setPull(Math.min(1, acc / PULL), dir);
  clearTimeout(relax);
  relax = setTimeout(() => { acc = 0; setPull(0, dir); }, 260);
  if (acc >= PULL) { clearTimeout(relax); acc = 0; armed = false; swallow = true; flow(dir); }
}
addEventListener('wheel', (e) => {
  if (modalOpen() || e.ctrlKey || extOn || exploring) return;
  if (e.target.closest?.('.chips, .d-thumbs')) return;
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  if (!dy || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const now = performance.now(), dir = Math.sign(dy), mag = Math.abs(dy);
  const fresh = now - lastWheel > 180 || dir !== lastDir || mag > lastMag * 1.6 + 8;
  lastWheel = now; lastMag = mag; lastDir = dir;
  const sc = scrollerOf(cur);
  // (acc itself only resets when the pull goes idle, so slow frames can't keep restarting it)
  if (fresh) { swallow = false; armed = armed && acc > 0 ? true : atEdge(sc, dir); }
  if (swallow) { e.preventDefault(); return; }
  if (!atEdge(sc, dir)) {
    // browsers won't wheel-scroll inside a CSS3D-transformed face, so the page scrolls it
    if (acc) { acc = 0; setPull(0, dir); }
    e.preventDefault();
    if (e.deltaMode === 0 && mag < 50) { cancelAnimationFrame(gRaf); gRaf = 0; sc.scrollTop += dy; } // trackpad: 1:1
    else glide(sc, dy);                                                                              // wheel notches: eased
    return;
  }
  e.preventDefault();
  if (!armed) return;
  pushPull(dir, Math.min(mag, 120));
}, { passive: false });

/* touch: the page scrolls the live face itself (with momentum), swipes sideways move
   between faces, and dragging past the end of a face pulls the camera to the next one */
let tx = 0, ty = 0, tAxis = null, tArmed = false, tLast = 0, tT = 0, tV = 0, coast = 0;
addEventListener('touchstart', (e) => {
  cancelAnimationFrame(coast);
  if (modalOpen() || extOn || exploring || e.touches.length > 1) { tAxis = 'none'; return; } // outside, scene.js orbits on drag
  tx = e.touches[0].clientX; ty = tLast = e.touches[0].clientY; tT = performance.now(); tV = 0; tAxis = null; acc = 0;
}, { passive: true });
addEventListener('touchmove', (e) => {
  if (tAxis === 'none') return;
  const x = e.touches[0].clientX, y = e.touches[0].clientY, dx = x - tx, dy = y - ty;
  if (!tAxis) {
    if (Math.hypot(dx, dy) < 8) return;
    tAxis = Math.abs(dx) > Math.abs(dy) * 1.2 && !e.target.closest('.chips, .d-thumbs, .tabs') ? 'x' : 'y';
    tArmed = tAxis === 'y' && atEdge(scrollerOf(cur), dy < 0 ? 1 : -1);
  }
  if (tAxis !== 'y') return;
  const d = tLast - y, now = performance.now(), sc = scrollerOf(cur);
  tV = tV * 0.6 + (d / Math.max(8, now - tT)) * 0.4; tT = now; tLast = y;
  if (!d) return;
  if (!atEdge(sc, Math.sign(d))) { sc.scrollTop += d; return; }
  if (tArmed) pushPull(Math.sign(d), Math.abs(d) * 1.6);
  else tArmed = true; // reached the end mid-drag: the next push past it pulls
}, { passive: true });
addEventListener('touchend', (e) => {
  if (tAxis === 'x') {
    const dx = (e.changedTouches[0]?.clientX ?? tx) - tx;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  } else if (tAxis === 'y' && !reduceMotion && Math.abs(tV) > 0.05) {
    const sc = scrollerOf(cur);
    let v = tV * 16, last = performance.now();
    const run = (now) => {
      const k = Math.min(3, (now - last) / 16); last = now;
      sc.scrollTop += v * k; v *= Math.pow(0.95, k);
      if (Math.abs(v) > 0.3 && !atEdge(sc, Math.sign(v))) coast = requestAnimationFrame(run);
    };
    coast = requestAnimationFrame(run);
  }
  tAxis = null;
}, { passive: true });

addEventListener('keydown', (e) => {
  if (modalOpen()) return;
  if (exploring && !/^[1-6]$/.test(e.key)) return; // the game has the keys (src/game/input.js); 1–6 still jump to a screen
  if (extOn && !e.target.matches('input, textarea')) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { extView(e.key === 'ArrowRight' ? 1 : -1); return; }
    if (e.key === 'Escape') { setExt(false); return; }
    if (!/^[1-6]$/.test(e.key)) return;
  }
  const typing = e.target.matches('input, textarea');
  const page = e.key === 'PageDown' || e.key === 'PageUp';
  if (typing && !page) return;
  if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if (/^[1-6]$/.test(e.key)) go(ORDER[+e.key - 1]);
  else if (page || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const dir = /Down/.test(e.key) ? 1 : -1, sc = scrollerOf(cur);
    if (!atEdge(sc, dir)) glide(sc, dir * (page ? sc.clientHeight * 0.85 : 110));
    else flow(dir);
  }
});
$('#sections').addEventListener('click', (e) => {
  if (e.target.closest('[data-fly]')) return fly();
  if (e.target.closest('[data-ext]')) return setExt(true);
  const b = e.target.closest('[data-i]'); if (b) go(ORDER[+b.dataset.i]);
});
$('#sections').addEventListener('pointerover', (e) => {
  const b = e.target.closest('[data-i]');
  if (b && e.pointerType === 'mouse' && !acc && !exploring && +b.dataset.i !== cur) scene.lean(+b.dataset.i, 0.35);
});
$('#sections').addEventListener('pointerleave', () => { if (!acc) scene.lean(-1, 0); });
document.addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (a) { e.preventDefault(); go(a.dataset.go); } });
addEventListener('hashchange', () => (location.hash === '#jet' ? setExt(true) : location.hash === '#fly' ? fly() : go(location.hash.slice(1))));
addEventListener('resize', () => setInd());

/* arrival: header decodes, numbers count, items cascade (CSS keyed on .arrive) */
const GLYPHS = '#%&@*+=-_/\\<>[]01';
function scramble(el) {
  const text = el.dataset.text || el.textContent;
  const t0 = performance.now(), dur = 700, order = [...text].map(() => Math.random());
  cancelAnimationFrame(el._raf);
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    el.textContent = [...text].map((ch, i) => (ch === ' ' || order[i] * 0.75 + (i / text.length) * 0.25 < t ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
    if (t < 1) el._raf = requestAnimationFrame(tick);
  };
  el._raf = requestAnimationFrame(tick);
}
function countUp(el) {
  const raw = el.dataset.v || (el.dataset.v = el.textContent);
  const m = raw.match(/^(\D*)(\d+)(.*)$/);
  if (!m) return;
  const [, pre, num, post] = m, n = +num, t0 = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / 1200), e = 1 - Math.pow(1 - t, 4);
    el.textContent = pre + Math.round(n * e) + post;
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function arrive(id) {
  if (reduceMotion) return;
  const el = FACE_EL[id];
  el.classList.remove('arrive'); void el.offsetWidth; el.classList.add('arrive');
  scramble($('.fh-t', el));
  el.querySelectorAll('.stat b').forEach(countUp);
}

/* ---------------------------------------------------------------- ASCII face */
const FACE = (() => {
  const el = $('#ascii');
  const rows = face.rows, H = rows.length, W = Math.max(...rows.map((r) => r.length));
  const RAMP = ".`':;-~=+*xoX#%&@";
  const tier = (ch) => { const i = RAMP.indexOf(ch); return i < 0 ? 0 : i < 6 ? 1 : i < 12 ? 2 : 3; };
  function render(charAt = (x, y) => rows[y][x] || ' ') {
    let html = '';
    for (let y = 0; y < H; y++) {
      html += '<span class="r">';
      let run = '', runT = -1;
      const flush = () => { if (run) html += runT > 0 ? `<span class="t${runT}">${run}</span>` : run; run = ''; };
      for (let x = 0; x < W; x++) {
        const ch = charAt(x, y), t = ch === ' ' ? runT : tier(ch);
        if (t !== runT) { flush(); runT = t; }
        run += ch === ' ' ? ' ' : esc(ch);
      }
      flush();
      html += '</span>\n';
    }
    el.innerHTML = html;
  }
  async function decode() {
    if (reduceMotion) { render(); return; }
    const seed = rows.map((r) => [...r].map(() => Math.random()));
    const t0 = performance.now(), dur = 1200;
    await new Promise((done) => {
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        render((x, y) => { const ch = rows[y][x] || ' '; return ch === ' ' ? ' ' : seed[y][x] * 0.7 + (y / H) * 0.3 < t ? ch : RAMP[(Math.random() * RAMP.length) | 0]; });
        t < 1 ? requestAnimationFrame(frame) : done();
      };
      requestAnimationFrame(frame);
    });
  }
  function fit() {
    const avail = $('#home-body').clientWidth;
    const target = avail > 520 ? avail * 0.4 : avail * 0.62;
    el.style.setProperty('--ascii-fs', Math.max(2.5, Math.min(9, target / (W * 0.6))).toFixed(2) + 'px');
  }
  return { decode, render, fit };
})();

/* ----------------------------------------------------------------- console */
const out = $('#out'), body = $('#home-body'), input = $('#cmd'), ghost = $('#ghost');
const cmdHistory = [];
let hIdx = 0, follow = false;
function print(html, cls = '') {
  const div = document.createElement('div');
  div.className = 'line ' + cls;
  div.innerHTML = html;
  out.appendChild(div);
  if (follow) body.scrollTop = body.scrollHeight;
  return div;
}
async function typeOut(lines, delay = 22) { for (const l of lines) { print(l); if (!reduceMotion) await sleep(delay); } }
const findProject = (arg) => {
  if (!arg) return null;
  const n = parseInt(arg, 10);
  if (!Number.isNaN(n)) return projects[n - 1] || null;
  const a = arg.toLowerCase();
  return projects.find((p) => p.slug === a || p.short.toLowerCase().includes(a)) || null;
};
const faceLink = (id, text) => `<button class="link" data-go="${id}">${text}</button>`;
const ALBUMS = music.albums || [];
const COMMANDS = {
  help: {
    desc: 'list commands',
    run: () => typeOut([
      '<span class="acc">available commands</span>',
      ...Object.entries(COMMANDS).filter(([, c]) => c.desc).map(([k, c]) => `  ${k.padEnd(12)}<span class="dim">${c.desc}</span>`),
      '<span class="dim">tab completes · ↑↓ history · scroll / drag / ←→ to fly between screens</span>',
    ], 12),
  },
  whoami: { desc: 'the short version', run: () => typeOut([`<span class="acc">${esc(home.bio?.title || '')}</span>`, ...BIO]) },
  ls: { desc: 'list directory', run: () => print(['experience/', 'builds/', 'honors/', 'skills/', 'contact/'].map((d) => `<span class="acc">${d}</span>`).join('  ') + '  resume.pdf  cat.jpg') },
  cd: {
    desc: 'fly to a screen: cd builds',
    run: (a) => {
      const map = { work: 'work', experience: 'work', builds: 'builds', honors: 'honors', skills: 'stack', toolchain: 'stack', stack: 'stack', contact: 'contact', '~': 'home', '..': 'home', home: 'home' };
      const k = (a || '').replace(/\/$/, '');
      if (!k) return print('<span class="dim">cd where? try</span> cd builds');
      if (!map[k]) return print(`<span class="err">cd: no such directory: ${esc(a)}</span>`);
      print(`<span class="dim">camera → ${map[k]} screen</span>`);
      go(map[k]);
    },
  },
  work: {
    desc: 'industry + research log',
    run: () => typeOut(['<span class="acc">// experience</span>', ...work.map((w) => `  <span class="dim">${esc(w.date.padEnd(20))}</span>${esc(w.name)} <span class="dim">@ ${esc(w.company)}</span>`), faceLink('work', '→ go to experience')]),
  },
  community: { desc: 'non-profits, hackathons, teaching', run: () => typeOut(['<span class="acc">// community</span>', ...volunteer.map((w) => `  <span class="dim">${esc(w.date.padEnd(20))}</span>${esc(w.name)} <span class="dim">@ ${esc(w.company)}</span>`)]) },
  fellowships: { desc: 'fellowships + cohorts', run: () => typeOut(['<span class="acc">// fellowships</span>', ...fellowships.map((w) => `  <span class="dim">${esc(w.date.padEnd(20))}</span>${esc(w.name)} <span class="dim">@ ${esc(w.company)}</span>`)]) },
  builds: {
    desc: 'list projects',
    run: () => typeOut(['<span class="acc">// builds</span> <span class="dim">— open &lt;n&gt; for the dossier</span>', ...projects.map((p, i) => `  <button class="link" data-open="${i}">[${i + 1}]</button> ${esc(p.short.padEnd(20))}<span class="dim">${esc(p.tag)}</span>`), faceLink('builds', '→ go to builds')]),
  },
  open: {
    desc: 'open a build: open 1 · open gripper',
    run: (a) => {
      const p = findProject(a);
      if (!p) return print(`<span class="err">open: no build "${esc(a || '')}". try</span> builds`);
      print(`<span class="dim">opening dossier → ${esc(p.short)}</span>`);
      openDossier(projects.indexOf(p));
    },
  },
  honors: { desc: 'awards + scholarships', run: () => typeOut(['<span class="acc">// honors</span>', ...awards.map((a) => `  <span class="dim">${esc(a.date.padEnd(11))}</span>${esc(a.title)}`)], 14) },
  stack: { desc: 'tools + languages', run: () => typeOut(Object.entries(SKILLS).map(([k, v]) => `  <span class="acc">${k.padEnd(16)}</span>${v.map(esc).join(' · ')}`)) },
  contact: {
    desc: 'reach me',
    run: () => typeOut([
      ...CONTACT_LINKS.map(([label, href, text]) => `  ${label.padEnd(10)}<a href="${esc(href)}" ${href.startsWith('mailto:') ? '' : 'target="_blank" rel="noopener"'}>${esc(text)}</a>`),
      ...(RESUME_URL ? [`  resume    <a ${RESUME_ATTRS}>resume.pdf</a>`] : []),
    ]),
  },
  resume: { desc: 'get my resume', run: () => {
    if (!RESUME_URL) return print('<span class="dim">no resume up right now</span>');
    print(`<span class="dim">opening</span> <a ${RESUME_ATTRS}>resume.pdf ↗</a>`); window.open(RESUME_URL, '_blank', 'noopener');
  } },
  spin: {
    desc: 'run the full tour',
    run: async () => {
      print('<span class="acc">tour: visiting all six screens</span>');
      for (let i = 1; i <= ORDER.length; i++) { step(1); await sleep(reduceMotion ? 0 : 1500); }
    },
  },
  cat: {
    desc: 'cat cat.jpg',
    run: (a) => {
      if (a && !/cat/.test(a)) {
        if (a === 'resume.pdf') return print('<span class="dim">%PDF-1.7 ������ (binary — try</span> resume<span class="dim">)</span>');
        return print(`<span class="err">cat: ${esc(a)}: No such file</span>`);
      }
      const div = print(`<img class="catpic" src="${cats[(Math.random() * cats.length) | 0]}" alt="a cat" />`);
      div.querySelector('img').addEventListener('load', () => { body.scrollTop = body.scrollHeight; });
    },
  },
  sudo: { run: (a) => ((a && /hire/.test(a)) ? COMMANDS.hire.run() : print('<span class="dim">[sudo] password for guest: ******** — </span>nice try. jad is already root.')) },
  music: { desc: 'favorite albums + the music vault', run: () => typeOut(['<span class="acc">// favorite albums</span>', ...ALBUMS.map((a) => `  ${esc(a.title.padEnd(32))}<span class="dim">${esc(a.artist)}</span>`), '<button class="link" data-vault>→ open the music vault</button>']) },
  fly: { desc: 'take the controls', run: () => { print(`<span class="dim">${noFly ? 'interactive piloting: in progress on mobile devices' : 'you have the stick'}</span>`); fly(); } },
  map: { desc: 'star chart of every project + job', run: () => { input.blur(); game.openMap(); } },
  jet: { desc: 'step outside and look at the jet', run: () => { print('<span class="dim">screens off · camera going outside</span>'); setExt(true); } },
  hire: {
    desc: 'the correct command',
    run: () => typeOut(['<span class="acc">[ok]</span> verifying candidate…', '<span class="acc">[ok]</span> surgical robotics · rocket avionics · bionic limbs', '<span class="acc">[ok]</span> overclocked', `→ ${faceLink('contact', 'initiate contact')}`], 220),
  },
  date: { run: () => print(new Date().toString()) },
  echo: { run: (a) => print(esc(a || '')) },
  history: { run: () => print(cmdHistory.map((h, i) => `  ${String(i + 1).padStart(3)}  ${esc(h)}`).join('\n') || '<span class="dim">empty</span>') },
  clear: { desc: 'clear output', run: () => { out.innerHTML = ''; } },
  exit: { run: () => print('<span class="dim">there is no exit. only more builds.</span>') },
  rm: { run: () => print('<span class="err">rm: refusing to delete a portfolio this clean</span>') },
  vim: { run: () => print('<span class="dim">you are now trapped in vim. (just kidding.)</span>') },
};
COMMANDS.projects = { run: COMMANDS.builds.run };
COMMANDS.awards = { run: COMMANDS.honors.run };
COMMANDS.skills = { run: COMMANDS.stack.run };
COMMANDS.experience = { run: COMMANDS.work.run };
COMMANDS.about = { run: COMMANDS.whoami.run };

async function exec(raw) {
  follow = true;
  const line = raw.trim();
  print(`<span class="acc">jad@perihelion</span>:~$ <b>${esc(line)}</b>`, 'echo');
  if (!line) return;
  cmdHistory.push(line); hIdx = cmdHistory.length;
  const [name, ...rest] = line.split(/\s+/);
  const cmd = COMMANDS[name.toLowerCase()];
  if (!cmd) return print(`<span class="err">zsh: command not found: ${esc(name)}</span> <span class="dim">— try</span> help`);
  await cmd.run(rest.join(' '));
}
const names = Object.keys(COMMANDS);
function suggest(v) {
  if (/^open \S*$/.test(v)) { const part = v.slice(5), p = projects.find((x) => x.slug.startsWith(part)); return p && part ? 'open ' + p.slug : ''; }
  if (/^cd \S*$/.test(v)) { const part = v.slice(3), d = ['experience', 'builds', 'honors', 'skills', 'contact'].find((x) => x.startsWith(part)); return d && part ? 'cd ' + d : ''; }
  if (!v || v.includes(' ')) return '';
  return names.find((n) => n.startsWith(v) && n !== v) || '';
}
input.addEventListener('input', () => { ghost.textContent = suggest(input.value); });
input.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') { const v = input.value; input.value = ''; ghost.textContent = ''; await exec(v); }
  else if (e.key === 'Tab') { const s = suggest(input.value); if (s) { e.preventDefault(); input.value = s; ghost.textContent = ''; } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); hIdx = Math.max(0, hIdx - 1); input.value = cmdHistory[hIdx] || ''; ghost.textContent = ''; }
  else if (e.key === 'ArrowDown') { e.preventDefault(); hIdx = Math.min(cmdHistory.length, hIdx + 1); input.value = cmdHistory[hIdx] || ''; ghost.textContent = ''; }
  else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); out.innerHTML = ''; }
});
$('.term').addEventListener('click', (e) => {
  const t = e.target.closest('[data-open]');
  if (t) return openDossier(+t.dataset.open);
  if (!e.target.closest('a, button') && !getSelection().toString()) input.focus({ preventScroll: true });
});
const CHIPS = (home.quickCommands || []).filter((c) => COMMANDS[c.split(' ')[0]]);
$('#chips').innerHTML = CHIPS.map((c) => `<button data-cmd="${esc(c)}">${esc(c)}</button>`).join('');
$('#chips').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!c) return;
  if (!reduceMotion) for (const ch of c) { input.value += ch; await sleep(28); }
  input.value = ''; ghost.textContent = '';
  exec(c);
});

/* ------------------------------------------------------------------ modals */
function modal(el, closeBtn, onClose) {
  let back = null;
  const open = () => { back = document.activeElement; el.hidden = false; closeBtn.focus({ preventScroll: true }); };
  const close = () => { el.hidden = true; back?.focus?.({ preventScroll: true }); onClose?.(); };
  closeBtn.addEventListener('click', close);
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  addEventListener('keydown', (e) => { if (!el.hidden && e.key === 'Escape') { close(); e.preventDefault(); } }); // (prevented = handled: the game's own Escape leaves it alone)
  return { open, close };
}
const WIP = modal($('#fly-wip'), $('#fw-close'));

// the prize for opening every capsule. Closing it removes the player, which also stops the music
const SOLO = 'G5nmCXJ8XYc'; // YouTube video id
const REWARD = modal($('#reward'), $('#rw-close'), () => $('#rw-video').replaceChildren());
$('#rw-email').href = 'mailto:' + CONTACT.email;
$('#rw-email').textContent = CONTACT.email;
function openReward() {
  $('#rw-video').innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${SOLO}?rel=0" title="Untitled guitar solo by Jad Menkara" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
  REWARD.open();
}

$('#vault-grid').innerHTML = ALBUMS.map((a, i) => `
  <figure class="album" data-i="${i}">
    <img src="${esc(a.cover)}" alt="${esc(a.title)} by ${esc(a.artist)} — album cover" loading="lazy" />
    <figcaption><b>${esc(a.title)}</b><span>${esc(a.artist)} · ${esc(a.year)}</span></figcaption>
  </figure>`).join('');
$('#v-covers-title').textContent = music.guitarCovers?.title || 'Guitar Covers';
$('#v-covers-status').textContent = music.guitarCovers?.status || 'Coming soon';
$('#v-yt').href = music.youtube?.url || '#';
$('#v-yt-handle').textContent = music.youtube?.handle || 'YouTube';
$('#v-yt-note').textContent = music.youtube?.note || '';
const VAULT = modal($('#vault'), $('#v-close'));
document.addEventListener('click', (e) => { if (e.target.closest('[data-vault]')) { e.preventDefault(); VAULT.open(); } });

const dossier = $('#dossier');
const DOSSIER = modal(dossier, $('#d-close'));
let dProj = null, dImg = 0;
/* project pictures are fetched ahead, quietly, so a project opens with everything already there */
const loaded = new Set(), loading = new Map();
function load(src, priority = 'high') {
  if (!loading.has(src)) loading.set(src, new Promise((ok, no) => {
    const im = new Image();
    im.fetchPriority = priority; im.decoding = 'async';
    im.onload = () => { loaded.add(src); ok(im); }; // the resolved promise keeps the image, so it stays in memory
    im.onerror = () => { loading.delete(src); no(new Error(src)); };
    im.src = src;
  }));
  return loading.get(src);
}
const pics = (p) => (p.images.length ? p.images : [p.thumbnail]);
async function preloadProjects() {
  // card pictures, then the first picture of each project, then the rest; three at a time, so a slow line isn't swamped
  const queue = [...new Set([...projects.map((p) => p.thumbnail), ...projects.map((p) => pics(p)[0]), ...projects.flatMap(pics)])];
  const worker = async () => { while (queue.length) await load(queue.shift(), 'low').catch(() => {}); };
  await Promise.all([worker(), worker(), worker()]);
}
if (document.readyState === 'complete') preloadProjects(); else addEventListener('load', preloadProjects, { once: true });
// pointing at a card moves its pictures to the front
$('#grid').addEventListener('pointerover', (e) => { const c = e.target.closest('[data-open]'); if (c) pics(projects[+c.dataset.open]).slice(0, 3).forEach((s) => load(s).catch(() => {})); });
function showImg(i) {
  const imgs = dProj.images.length ? dProj.images : [dProj.thumbnail];
  dImg = (i + imgs.length) % imgs.length;
  const el = $('#d-img'), ready = loaded.has(imgs[dImg]);
  el.style.background = ready ? '' : `url("${dProj.thumbnail}") center / contain no-repeat`; // still on its way: show the card's picture, not the last project's
  if (!ready) { el.removeAttribute('src'); load(imgs[dImg]).catch(() => {}); }
  el.src = imgs[dImg];
  $('#d-img').alt = `${dProj.short} — image ${dImg + 1} of ${imgs.length}`;
  $('#d-thumbs').querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === dImg));
}
function openDossier(i) {
  dProj = projects[i];
  if (!dProj) return;
  $('#d-tag').textContent = dProj.tag;
  $('#d-title').textContent = dProj.short;
  $('#d-date').textContent = `${dProj.date} — ${dProj.name}`;
  $('#d-desc').textContent = dProj.description;
  $('#d-bullets').innerHTML = dProj.bulletPoints.map((b) => `<li>${esc(b)}</li>`).join('');
  const link = $('#d-link');
  link.hidden = !dProj.link || dProj.link === '#';
  link.href = dProj.link || '#';
  const imgs = dProj.images.length ? dProj.images : [dProj.thumbnail];
  $('#d-thumbs').innerHTML = imgs.length > 1 ? imgs.map((s, j) => `<button data-i="${j}" aria-label="Image ${j + 1}"><img src="${s}" alt="" decoding="async" /></button>`).join('') : '';
  showImg(0);
  DOSSIER.open();
}
$('#d-thumbs').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) showImg(+b.dataset.i); });
$('#d-img').addEventListener('click', () => showImg(dImg + 1));
addEventListener('keydown', (e) => {
  if (dossier.hidden) return;
  if (e.key === 'ArrowRight') showImg(dImg + 1);
  if (e.key === 'ArrowLeft') showImg(dImg - 1);
});

/* -------------------------------------------------------------------- init */
// a section link (#builds …) opens that screen; otherwise the site opens on the jet view
const game = createGame({
  stage: scene.stage, projects, experiences, modal, blocked: modalOpen, fly, exitTo: (id) => go(id || ORDER[cur]),
  canStart: () => extOn, onComplete: openReward,
  motion: {
    get calm() { return reduceMotion; },
    set(v) { reduceMotion = v; scene.setReduced(v); try { localStorage.setItem('perihelion.calm', v ? '1' : '0'); } catch { /* not remembered */ } },
  },
});
scene.setPilot(game);
$('#ext-fly').addEventListener('click', fly);
if (noFly) { $('#ext-fly').textContent = '▶ take the controls'; $('#ext-egg').hidden = true; } // (nothing to play there yet)
const linked = ORDER.includes(location.hash.slice(1)), asked = location.hash;
const start = linked ? location.hash.slice(1) : 'home';
cur = -1;
go(start); // not instant: the jet comes in out of the dark and the camera swoops in
if (!linked) setExt(true, { intro: true });
if (asked === '#fly') fly();
// a fresh visit gets the jet and the title first, then the controls, unless they've already started doing something
// (phones, reduced motion and direct links wait to be asked)
else if (!linked && asked !== '#jet' && !reduceMotion && !matchMedia('(pointer: coarse)').matches) {
  const timer = setTimeout(() => { if (extOn && !modalOpen()) fly(); }, 6500), stay = () => clearTimeout(timer);
  for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, stay, { once: true });
}
FACE.fit();
new ResizeObserver(() => FACE.fit()).observe(body);
FACE.render((x, y) => (face.rows[y][x] && face.rows[y][x] !== ' ' ? '.' : ' '));
(async () => {
  await FACE.decode();
  await typeOut(['<span class="dim">last login: ' + new Date().toDateString() + ' on perihelion</span>', ...(home.consoleGreeting || []).map((l) => fmt(l))], 80);
})();
