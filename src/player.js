// Music player: one <audio> element that keeps playing while you fly around.
// Songs (with album art) come from Supabase (content.js → songs).
// With no songs, nothing shows.
//
// UI it drives (from index.html):
//   #deck        the "now spinning" card in the HUD corner
//   #pl-now      the big now-playing header in the music vault
//   #tracklist   the song list in the music vault
//   #vol         the volume slider in the music vault
//   .eq          bar groups that show the live frequency spectrum (real FFT, see below)

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00');

// songs without a cover get a tile: their initials on a colour from their name
const initials = (s) => (s.title.match(/[A-Za-z0-9]/g) || ['♪']).slice(0, 1).join('') + (s.artist.match(/[A-Z]/g) || ['']).slice(0, 1).join('');
const hue = (s) => [...s.slug].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function paintArt(el, s) {
  const img = $('img', el);
  el.classList.toggle('noart', !s.cover);
  el.style.setProperty('--h', hue(s));
  el.dataset.initials = initials(s);
  if (img) { if (s.cover) img.src = s.cover; else img.removeAttribute('src'); }
}
const artHTML = (s, cls = '') => `<span class="art ${cls} ${s.cover ? '' : 'noart'}" style="--h:${hue(s)}" data-initials="${esc(initials(s))}">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy" />` : ''}</span>`;

export function createPlayer(songs) {
  const deck = $('#deck'), now = $('#pl-now'), list = $('#tracklist'), vol = $('#vol');
  const listeners = new Set();
  if (!songs.length) {
    $('.playlist')?.setAttribute('hidden', '');
    return { songs, play() {}, pause() {}, toggle() {}, next() {}, prev() {}, get index() { return -1; }, get playing() { return false; }, onChange() {} };
  }

  const audio = new Audio();
  audio.crossOrigin = 'anonymous'; // lets the analyser read the audio (Supabase allows it)
  audio.preload = 'none'; // don't download anything until someone presses play
  audio.volume = +(localStorage.getItem('vol') ?? 0.7);
  let index = 0, started = false;

  /* ---------------------------------------------------------- controls */
  function load(i) {
    index = (i + songs.length) % songs.length;
    audio.src = songs[index].url;
    render();
  }
  function play(i) {
    started = true;
    startAnalyser();
    if (i != null && i !== index) load(i);
    else if (!audio.src) load(index);
    return audio.play().catch(() => {}); // browsers refuse play() without a click: fine, the button still works
  }
  const pause = () => audio.pause();
  const toggle = () => (audio.paused ? play() : pause());
  const next = () => play(index + 1);
  const prev = () => (audio.currentTime > 3 ? (audio.currentTime = 0) : play(index - 1)); // like every music app

  audio.addEventListener('ended', next);
  audio.addEventListener('play', render);
  audio.addEventListener('pause', render);
  audio.addEventListener('waiting', () => document.documentElement.classList.add('music-loading'));
  let fails = 0; // a broken file skips to the next one, but don't loop forever if they all fail
  audio.addEventListener('playing', () => { fails = 0; document.documentElement.classList.remove('music-loading'); });
  audio.addEventListener('error', () => {
    document.documentElement.classList.remove('music-loading');
    if (audio.src && ++fails < songs.length) next();
  });
  audio.addEventListener('timeupdate', progress);
  audio.addEventListener('durationchange', progress);

  // every [data-p] button anywhere (deck + vault) is a control
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    ({ toggle, next, prev })[b.dataset.p]?.();
  });

  // seek bars (deck + vault): click or drag anywhere on them, ← → when focused
  for (const bar of $$('.seek-bar')) {
    const seekTo = (e) => {
      const r = bar.getBoundingClientRect();
      if (!r.width || !Number.isFinite(audio.duration)) return; // bar hidden, or song not loaded yet
      audio.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * audio.duration;
    };
    bar.addEventListener('pointerdown', (e) => { if (!audio.src) return; bar.setPointerCapture?.(e.pointerId); seekTo(e); });
    bar.addEventListener('pointermove', (e) => { if (bar.hasPointerCapture?.(e.pointerId)) seekTo(e); });
    bar.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault(); e.stopPropagation();
      audio.currentTime = Math.max(0, audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
    });
  }
  function progress() {
    const f = audio.duration ? audio.currentTime / audio.duration : 0;
    document.documentElement.style.setProperty('--prog', f);
    $$('.seek-cur').forEach((el) => (el.textContent = time(audio.currentTime)));
    $$('.seek-dur').forEach((el) => (el.textContent = time(audio.duration)));
    $$('.seek-bar').forEach((el) => el.setAttribute('aria-valuenow', Math.round(f * 100)));
  }

  /* -------------------------------------------------- vault tracklist */
  if (list) {
    list.innerHTML = songs.map((s, i) => `
      <li><button class="tl-row" data-t="${i}">
        <span class="tl-n">${String(i + 1).padStart(2, '0')}</span>
        ${artHTML(s, 'tl-art')}
        <span class="tl-name"><b>${esc(s.title)}</b><span>${esc(s.artist)}${s.album ? ` · ${esc(s.album)}` : ''}</span></span>
        <span class="tl-eq eq" aria-hidden="true"><i></i><i></i><i></i></span>
      </button></li>`).join('');
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      const i = +b.dataset.t;
      i === index && audio.src ? toggle() : play(i);
    });
  }
  if (vol) {
    vol.value = audio.volume;
    vol.addEventListener('input', () => { audio.volume = +vol.value; localStorage.setItem('vol', vol.value); });
  }

  /* ------------------------------------- phone lock screen / headphones */
  const ms = navigator.mediaSession;
  if (ms) {
    ms.setActionHandler('play', () => play());
    ms.setActionHandler('pause', pause);
    ms.setActionHandler('nexttrack', next);
    ms.setActionHandler('previoustrack', prev);
  }

  /* --------------------------------------------------- live spectrum */
  // The browser's Web Audio API does the FFT: an AnalyserNode sits between
  // the <audio> and the speakers and hands back the loudness of each
  // frequency bin every frame. We group bins into log-spaced bands
  // (bass on the left, treble on the right), one per bar.
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ctx = null, analyser = null, bins = null, raf = 0;
  function startAnalyser() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return; // very old browser: music still plays, bars just rest
    try {
      ctx = new AC();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;                                   // 1024 frequency bins
      analyser.smoothingTimeConstant = reduceMotion ? 0.9 : 0.72; // calmer, never frozen, with reduced motion
      analyser.minDecibels = -85;                                  // the loudness range the bars cover:
      analyser.maxDecibels = -12;                                  // headroom so loud songs don't pin them
      ctx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(ctx.destination);
      bins = new Uint8Array(analyser.frequencyBinCount);
    } catch { ctx = null; }
  }
  // which FFT bins feed each bar of a group with n bars
  const bandCache = new Map();
  function bands(n) {
    if (bandCache.has(n)) return bandCache.get(n);
    const hzPerBin = ctx.sampleRate / analyser.fftSize, lo = 40, hi = 12000; // mp3s have little above 12 kHz
    const out = Array.from({ length: n }, (_, i) => {
      const a = Math.max(1, Math.floor((lo * (hi / lo) ** (i / n)) / hzPerBin));
      const b = Math.max(a + 1, Math.floor((lo * (hi / lo) ** ((i + 1) / n)) / hzPerBin));
      // +3 dB per octave above 40 Hz, like real analysers: music has less energy up high,
      // so without this the treble bars barely move. (bins are 0-255 over the analyser's dB range)
      const octaves = Math.log2((lo * (hi / lo) ** ((i + 0.5) / n)) / lo);
      return [a, b, (octaves * 3 * 255) / (analyser.maxDecibels - analyser.minDecibels)];
    });
    bandCache.set(n, out);
    return out;
  }
  // bar groups on screen right now: the deck art, the vault header, the current track row
  const eqGroups = () => [...$$('#deck .eq, #pl-now .eq'), ...$$('#tracklist .tl-row.on .eq')].map((g) => [...g.children]);
  function frame() {
    raf = 0;
    if (!analyser || audio.paused) return rest();
    analyser.getByteFrequencyData(bins);
    for (const bars of eqGroups()) {
      const b = bands(bars.length);
      bars.forEach((bar, i) => {
        const [x, y, tilt] = b[i];
        let sum = 0;
        for (let k = x; k < y; k++) sum += bins[k];
        const v = Math.min(1, (sum / (y - x) + (sum ? tilt : 0)) / 255); // 0..1 loudness of this band
        bar.style.transform = `scaleY(${(0.08 + 0.92 * v ** 1.6).toFixed(3)})`; // curve = more contrast
      });
    }
    raf = requestAnimationFrame(frame);
  }
  function rest() { for (const bars of eqGroups()) bars.forEach((bar) => (bar.style.transform = '')); }
  const loop = () => { if (!raf && !audio.paused && !document.hidden) raf = requestAnimationFrame(frame); };
  audio.addEventListener('playing', loop);
  document.addEventListener('visibilitychange', loop);
  // the vault's wide spectrum: 32 bars
  const plEq = $('#pl-now .eq');
  if (plEq) plEq.innerHTML = '<i></i>'.repeat(32);

  /* ----------------------------------------------------------- render */
  if (deck) deck.hidden = false;
  if (now) now.hidden = false;
  function render() {
    const s = songs[index], on = !audio.paused;
    const root = document.documentElement;
    root.classList.toggle('music-on', on);
    root.classList.toggle('music-started', started);
    for (const el of [deck, now].filter(Boolean)) {
      paintArt($('.art', el), s);
      $('.np-title', el).textContent = s.title;
      $('.np-artist', el).textContent = s.album ? `${s.artist} · ${s.album}` : s.artist;
      $('.np-state', el).textContent = on ? 'now spinning' : started ? 'paused' : `my playlist · ${songs.length} tracks`;
      const glow = $('.np-glow', el);
      if (glow) glow.style.backgroundImage = s.cover ? `url("${s.cover}")` : '';
    }
    $$('[data-p="toggle"]').forEach((t) => { t.setAttribute('aria-label', on ? 'Pause' : 'Play'); t.dataset.state = on ? 'pause' : 'play'; });
    rest();
    list?.querySelectorAll('[data-t]').forEach((b) => {
      const cur = +b.dataset.t === index && started;
      b.classList.toggle('on', cur);
      b.classList.toggle('playing', cur && on);
      b.setAttribute('aria-current', cur ? 'true' : 'false');
    });
    progress();
    if (ms) {
      ms.metadata = new MediaMetadata({ title: s.title, artist: s.artist, album: s.album || '', artwork: s.cover ? [{ src: s.cover, sizes: '600x600', type: 'image/jpeg' }] : [] });
      ms.playbackState = on ? 'playing' : 'paused';
    }
    listeners.forEach((fn) => fn());
  }
  render();

  return {
    songs, play, pause, toggle, next, prev,
    get index() { return index; },
    get playing() { return !audio.paused; },
    onChange: (fn) => listeners.add(fn),
  };
}
