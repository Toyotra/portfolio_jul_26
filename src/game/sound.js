// Small synthesised effects (no files to download). Off until someone turns it on.
const KEY = 'perihelion.sound';
export function createSound() {
  let on = false, ctx = null, master, hum, humGain, noise;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* stays off */ }
  function boot() {
    if (ctx || !on) return;
    ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 46;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 170; humGain = ctx.createGain(); humGain.gain.value = 0;
    hum.connect(f).connect(humGain).connect(master); hum.start();
  }
  const tone = (type, from, to, dur, vol, delay = 0) => {
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur);
  };
  const burst = (freq, dur, vol) => {
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(60, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur);
  };
  const play = (f) => () => { if (!on) return; boot(); if (ctx.state === 'suspended') ctx.resume(); f(); };
  return {
    get on() { return on; },
    set(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* fine */ } if (v) { boot(); ctx.resume(); } else ctx?.suspend(); },
    shot: play(() => tone('square', 1100, 190, 0.11, 0.09)), hit: play(() => burst(1800, 0.12, 0.3)), boom: play(() => { burst(900, 0.9, 0.9); tone('sine', 110, 32, 0.7, 0.6); }),
    reveal: play(() => [523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.5, 0.14, i * 0.09))), open: play(() => [784, 1175].forEach((f, i) => tone('triangle', f, f, 0.3, 0.16, i * 0.08))), bump: play(() => burst(300, 0.35, 0.8)),
    engine(k) { if (!on || !ctx) return; humGain.gain.setTargetAtTime(k * 0.2, ctx.currentTime, 0.12); hum.frequency.setTargetAtTime(42 + k * 46, ctx.currentTime, 0.12); },
  };
}
