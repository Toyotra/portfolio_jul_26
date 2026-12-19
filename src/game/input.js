// Keyboard, mouse and touch, boiled down to what the ship wants to know. Nothing here moves anything.
const HELD = { KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'brake' };

export function createInput({ surface, active, onKey }) {
  const held = new Set(), touch = { on: false, x: 0, y: 0 };
  const s = { x: 0, y: 0, px: innerWidth / 2, py: innerHeight / 2, fire: false, touch, held, used: new Set() };
  const typing = (e) => e.target.matches?.('input, textarea');

  addEventListener('keydown', (e) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!active()) return;
    const h = HELD[e.code];
    // a focused button would also be "clicked" by the space bar
    if (h) { if (e.target !== document.body) e.target.blur?.(); e.preventDefault(); held.add(h); s.used.add(h); }
  });
  addEventListener('keyup', (e) => { const h = HELD[e.code]; if (h) held.delete(h); });
  // one-shot keys (map, interact, pause) go to whoever is listening, in or out of the cockpit
  addEventListener('keydown', (e) => { if (!typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !e.defaultPrevented) onKey(e); });

  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    s.px = e.clientX; s.py = e.clientY;
    // over a button or panel you're using the interface, not steering
    const ui = e.target.closest?.('a, button, .ghud-panel');
    s.x = ui ? 0 : (e.clientX / innerWidth) * 2 - 1;
    s.y = ui ? 0 : (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });
  surface.addEventListener('pointerdown', (e) => { if (active() && e.button === 0 && e.pointerType !== 'touch') { s.fire = true; s.used.add('fire'); } });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') s.fire = false; });
  document.addEventListener('pointerleave', () => { s.x = s.y = 0; });
  const clear = () => { held.clear(); s.fire = false; touch.on = false; touch.x = touch.y = 0; };
  addEventListener('blur', () => { clear(); s.x = s.y = 0; });
  s.clear = clear;

  // on-screen controls: a stick, and buttons that act like held keys
  s.bindStick = (el, nub) => {
    let id = null;
    const move = (e) => {
      const b = el.getBoundingClientRect(), r = b.width / 2;
      let x = (e.clientX - b.left - r) / r, y = (e.clientY - b.top - r) / r;
      const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      touch.on = true; touch.x = x; touch.y = y; s.used.add('fwd');
      nub.style.transform = `translate(${x * r * 0.6}px, ${y * r * 0.6}px)`;
    };
    el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; touch.on = false; touch.x = touch.y = 0; nub.style.transform = ''; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  s.bindHold = (el, what) => {
    const on = (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); if (what === 'fire') s.fire = true; else held.add(what); s.used.add(what); };
    const off = () => { if (what === 'fire') s.fire = false; else held.delete(what); };
    el.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press is a long press
    el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
  };
  return s;
}
