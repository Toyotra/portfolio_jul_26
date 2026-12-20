// What a capsule opens into: a hologram of that one project or job, right there in the cockpit. Every
// entry has its own colour and its own layout (pictures for projects, a badge and a timeline for jobs).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GROUP = { work: 'industry + research', volunteer: 'community', fellowships: 'fellowship' };

export function createReveal({ modal, registry, onClose }) {
  const el = document.createElement('div');
  el.className = 'modal greveal'; el.id = 'find'; el.hidden = true;
  el.innerHTML = '<div class="gr-card" role="dialog" aria-modal="true" aria-labelledby="gr-t"><button class="close" aria-label="Close">esc ✕</button><div class="gr-body"></div></div>';
  document.body.append(el);
  const card = el.querySelector('.gr-card'), body = el.querySelector('.gr-body'), M = modal(el, el.querySelector('.close'), onClose);
  let pics = [], at = 0;

  function show(i) {
    at = (i + pics.length) % pics.length;
    const old = body.querySelector('.gr-pic img'), img = new Image(); // a fresh one each time, so the last picture never lingers
    img.alt = `${card.dataset.name}, picture ${at + 1} of ${pics.length}`; img.src = pics[at]; old.replaceWith(img);
    body.querySelector('.gr-n').textContent = `${at + 1} / ${pics.length}`;
    body.querySelectorAll('.gr-thumbs button').forEach((b, j) => b.classList.toggle('on', j === at));
  }
  function project(d) {
    pics = d.images?.length ? d.images : [d.thumbnail];
    const many = pics.length > 1;
    return `<div class="gr-media"><div class="gr-pic"><img alt="" />${many ? '<button type="button" data-step="-1" aria-label="Previous picture">◀</button><button type="button" data-step="1" aria-label="Next picture">▶</button>' : ''}<span class="gr-n"></span></div>
      ${many ? `<div class="gr-thumbs">${pics.map((p, i) => `<button type="button" data-pic="${i}" aria-label="Picture ${i + 1}"><img src="${esc(p)}" alt="" /></button>`).join('')}</div>` : ''}</div>
      <div class="gr-text"><p class="gr-kind">project · ${esc(d.tag)}</p><h3 id="gr-t">${esc(d.short)}</h3><p class="gr-date">${esc(d.date)} · ${esc(d.name)}</p><p>${esc(d.description)}</p>`;
  }
  const job = (d, e) => `<div class="gr-badge"><i></i><img src="${esc(d.thumbnail)}" alt="" /><b>${esc(d.date)}</b></div>
      <div class="gr-text"><p class="gr-kind">experience · ${GROUP[e.group] || ''}</p><h3 id="gr-t">${esc(d.name)}</h3><p class="gr-date">${esc(d.company)}</p><p>${esc(d.description)}</p>`;

  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) { if (ev.target.closest('.gr-pic') && pics.length > 1) show(at + 1); return; }
    if (b.dataset.step) show(at + +b.dataset.step); else if (b.dataset.pic) show(+b.dataset.pic); else if (b.dataset.done !== undefined) M.close();
  });
  addEventListener('keydown', (ev) => { if (el.hidden || pics.length < 2) return; if (ev.key === 'ArrowRight') show(at + 1); else if (ev.key === 'ArrowLeft') show(at - 1); });

  return {
    get open() { return !el.hidden; }, close: M.close,
    show(e, flying) {
      const d = e.data, isProject = e.kind === 'project', i = registry.entries.indexOf(e);
      pics = [];
      card.className = `gr-card ${isProject ? 'is-project' : 'is-job'}`; card.dataset.name = e.name;
      // a colour of its own: projects run from pink to blue, jobs from gold to green
      card.style.setProperty('--k', `hsl(${isProject ? 325 - e.index * 21 : 28 + (i * 13) % 110} 100% 70%)`);
      const link = /^https?:/.test(d.link || '') ? `<a class="d-link" href="${esc(d.link)}" target="_blank" rel="noopener">${isProject ? 'view source / writeup' : 'visit'} ↗</a>` : '';
      body.innerHTML = (isProject ? project(d) : job(d, e)) + `<ul>${(d.bulletPoints || []).map((b, n) => `<li style="--i:${n}">${esc(b)}</li>`).join('')}</ul><div class="gr-foot">${link}<button type="button" data-done>${flying ? 'keep flying' : 'close'}</button></div></div>`;
      if (isProject) show(0);
      M.open(); card.scrollTop = 0; body.scrollTop = 0;
    },
  };
}
