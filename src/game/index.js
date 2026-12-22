// Puts the game together and is the only part the rest of the site talks to:
//   scene.js calls step() every frame and pose() for the camera; main.js calls enter() / leave().
import './game.css';
import * as THREE from 'three';
import { createRegistry } from './data.js';
import { createInput } from './input.js';
import { createShip, CRUISE } from './flight.js';
import { createChase, HORIZON } from './chase.js';
import { createDust } from './dust.js';
import { createAsteroids } from './asteroids.js';
import { createCombat, bump } from './combat.js';
import { createCapsules } from './capsules.js';
import { createEffects } from './effects.js';
import { createSound } from './sound.js';
import { createHud, COLORS } from './hud.js';
import { createMap } from './map.js';
import { createReveal } from './reveal.js';

export function createGame({ stage, projects, experiences, modal, blocked, canStart, fly, exitTo, motion, onComplete }) {
  const touch = matchMedia('(pointer: coarse)').matches;
  const registry = createRegistry({ projects, experiences }), sound = createSound();
  const ship = createShip(stage.att), chase = createChase(ship, () => stage.camera.aspect);
  const rocks = createAsteroids(registry, { count: touch ? 84 : 160, color: COLORS }), capsules = createCapsules(registry, COLORS), fx = createEffects(), dust = createDust(touch ? 500 : 1100);
  let active = false, vis = 0, shook = 0, near = null, aloft = 0;

  const world = new THREE.Group(); world.visible = false; stage.scene.add(world);
  const combat = createCombat(stage.camera, {
    onShot: sound.shot,
    onHit(k, p) { fx.hit(p, k.entry ? COLORS[k.entry.kind] : 0x9fe9ff, motion.calm); sound.hit(); shook = Math.max(shook, 0.25); },
    onBreak(k) {
      fx.explode(k.pos, k.radius, k.entry ? COLORS[k.entry.kind] : 0xffb070, motion.calm); sound.boom();
      shook = Math.max(shook, 1.1 * Math.min(1, 90000 / ship.pos.distanceTo(k.pos)));
      if (k.entry) { registry.set(k.entry, 'revealed'); setTimeout(sound.reveal, 350); }
    },
  });
  world.add(dust.lines, rocks.group, capsules.group, fx.group, combat.mesh);
  // a second, icy world on the far side of the sky (beyond every asteroid)
  {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    for (let y = 0; y < 256; y++) { const k = Math.sin(y * 0.09) + Math.sin(y * 0.23 + 1) * 0.6; g.fillStyle = `hsl(${218 + k * 16} ${46 + k * 10}% ${60 + k * 9}%)`; g.fillRect(0, y, 4, 1); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const ice = new THREE.Mesh(new THREE.SphereGeometry(95000, 48, 24), new THREE.MeshStandardMaterial({ map: t, roughness: 1 })); ice.position.set(1150000, 330000, 1050000); ice.rotation.z = -0.5; stage.scene.add(ice);
  }

  /* ---- interface */
  // opened every capsule: the reward comes up once the last one is closed (a moment later, so the Escape that closed
  // it doesn't close the reward too). The engine goes quiet for the music. After that it's in the flight menu
  let won = false;
  const celebrate = () => { input.clear(); sound.engine(0); onComplete(); };
  const reveal = createReveal({ modal, registry, onClose() { if (!won && registry.found === registry.entries.length) { won = true; setTimeout(celebrate); } } });
  const map = createMap({ registry, ship, rocks: rocks.rocks, modal, onOpen: (e) => open(e) });
  const menu = document.createElement('div');
  menu.className = 'modal'; menu.id = 'pause'; menu.hidden = true;
  menu.innerHTML = `<div class="resume-inner gpause" role="dialog" aria-modal="true" aria-labelledby="gp-t"><button class="close" aria-label="Close">esc ✕</button><p class="d-tag">paused</p><h3 id="gp-t">Flight menu</h3>
    <dl>${(touch ? [['stick', 'steer (it flies by itself)'], ['fire', 'shoot (aims for you)'], ['boost / brake', 'hold'], ['map', 'everything out there']]
    : [['W / S', 'forward / reverse'], ['mouse, A / D', 'steer + aim'], ['click', 'fire lasers'], ['shift', 'boost'], ['space', 'brake'], ['E', 'open a capsule'], ['M', 'map'], ['▲ ▼ radar', 'it’s above / below you']]).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
    <p class="gp-egg">btw there’s an easter egg if you collect all the highlighted asteroids</p>
    <div class="gp-btns"><button type="button" class="go" data-p="resume">resume</button><button type="button" data-p="map">map</button><button type="button" data-p="leave">portfolio view</button>
    <button type="button" data-p="sound"></button><button type="button" data-p="motion"></button><button type="button" data-p="reset">reset discoveries</button><button type="button" data-p="reward">reward</button></div></div>`;
  document.body.append(menu);
  const P = modal(menu, menu.querySelector('.close'));
  const labels = () => { menu.querySelector('[data-p="reward"]').hidden = !won; hud.sound = sound.on; menu.querySelector('[data-p="sound"]').textContent = `sound: ${sound.on ? 'on' : 'off'}`; menu.querySelector('[data-p="motion"]').textContent = `motion: ${motion.calm ? 'reduced' : 'full'}`; };
  const toggleSound = () => { sound.set(!sound.on); labels(); };
  const openMap = () => { input.clear(); map.show(); tips.map = true; };
  const openMenu = () => { input.clear(); labels(); P.open(); };
  menu.addEventListener('click', (e) => {
    const a = e.target.closest('[data-p]')?.dataset.p; if (!a) return;
    if (a === 'sound') return toggleSound();
    if (a === 'motion') { motion.set(!motion.calm); return labels(); }
    if (a === 'reset') { won = false; registry.reset(); rocks.restore(); return P.close(); }
    P.close(); if (a === 'map') openMap(); if (a === 'reward') celebrate(); if (a === 'leave') exitTo('builds');
  });

  // (created after the popups, so a popup's own Escape is dealt with before these see the key)
  const input = createInput({
    surface: document.getElementById('world'), active: () => active && !blocked(),
    onKey(e) {
      if (map.open) { if (e.code === 'KeyM') map.close(); return; }
      if (reveal.open) { if (e.code === 'KeyE') reveal.close(); return; }
      if (blocked()) return;
      if (e.code === 'KeyM') return openMap();
      if (active) { if (e.code === 'KeyE') use(); else if (e.code === 'Escape') openMenu(); } else if (e.code === 'KeyW' && canStart()) { fly(); input.held.add('fwd'); input.used.add('fwd'); } // already holding it: go
    },
  });
  input.touch.auto = touch;
  const hud = createHud({ input, touch, entries: registry.entries, on: { map: openMap, pause: openMenu, exit: () => exitTo(), sound: toggleSound, use: () => use(), fly, hint: () => { tips.off = true; try { localStorage.setItem('perihelion.tips', '0'); } catch { /* fine */ } } } });
  labels(); hud.found = registry.found;
  registry.onChange(() => { hud.found = registry.found; });

  function open(e) { input.clear(); registry.set(e, 'discovered'); sound.open(); reveal.show(e, active); }
  function use() {
    if (!active || !near) return;
    const e = near.entry; tips.opened = true; near = null; ship.speed *= 0.2; ship.vel.multiplyScalar(0.2); // ease off, so you come back to the same spot
    open(e);
  }
  // clicking the capsule itself works too
  document.getElementById('world').addEventListener('pointerdown', (ev) => {
    if (!active || !near || ev.button !== 0) return;
    const p = near.pos.clone().sub(ship.pos).project(stage.camera);
    if (p.z < 1 && Math.hypot((p.x + 1) / 2 * innerWidth - ev.clientX, (1 - p.y) / 2 * innerHeight - ev.clientY) < 110) use();
  });

  /* ---- one tip at a time, each gone once you've done it */
  const tips = { off: false, map: false, opened: registry.found > 0 };
  try { tips.off = localStorage.getItem('perihelion.tips') === '0'; } catch { /* fine */ }
  const K = (k) => `<kbd>${k}</kbd>`;
  function tip() {
    if (tips.off) return '';
    if (!input.used.has('fwd')) return touch ? 'It flies by itself. Steer with the stick.' : `Hold ${K('W')} to fly and steer with the mouse. ${K('shift')} boosts, ${K('space')} brakes.`;
    if (!tips.opened) {
      if (near) return touch ? 'Tap to open it.' : `Press ${K('E')} to open the capsule.`;
      if (registry.entries.some((x) => x.status === 'revealed')) return touch ? 'Now fly up to the capsule.' : 'There’s a capsule inside. Fly up to it.';
      return touch ? 'Pick a glowing asteroid and hold fire.' : 'Every glowing asteroid holds a project or a job. Pick one by its name and click to fire.';
    }
    return tips.map ? '' : touch ? 'Pick another. The map shows them all.' : `Follow the arrow up top to the next one, or press ${K('M')} to see them all. Btw there’s an easter egg if you collect all the highlighted asteroids.`;
  }

  const to = new THREE.Vector3(), ahead = () => rocks.specials.some((s) => s.alive && to.copy(s.pos).sub(ship.pos).length() < 115000 && to.angleTo(ship.fwd) < 0.55);
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), jetQ = new THREE.Quaternion(), still = { held: new Set(), touch: { on: false }, x: 0, y: 0 };
  return {
    registry, map, ship,
    get active() { return active; },
    get thrust() { return 0.3 + 0.7 * Math.min(1, Math.abs(ship.speed) / CRUISE) + (ship.boosting ? 0.8 : 0); },
    get shake() { return shook; },
    openMap,
    enter() { active = true; ship.speed = Math.max(ship.speed, 0); ship.vel.copy(ship.fwd).multiplyScalar(ship.speed); chase.reset(); fx.resetTrails(); input.clear(); input.used.delete('fire'); hud.show(true); hud.canReturn(false); },
    leave() { active = false; ship.speed = 0; ship.boosting = false; ship.vel.set(0, 0, 0); combat.clear(); input.clear(); sound.engine(0); hud.show(false); hud.canReturn(true); },
    pose: () => chase.pose(),
    step(dt, t) {
      vis += ((active ? 1 : 0) - vis) * (1 - Math.exp(-dt * (active ? 2.2 : 5)));
      world.visible = vis > 0.01; shook *= Math.exp(-dt * 4);
      if (active) {
        if (touch && (aloft += dt) > 4.5) input.used.add('fwd'); // it flies without being touched, so the first tip just has its moment
        // phones: cruising along, easing off with a glowing asteroid ahead (time to aim and fire), nearly stopping by a capsule
        input.cruise = !touch ? 0 : near && near.entry.status !== 'discovered' ? 0.1 : ahead() ? 0.2 : 0.6;
        ship.update(dt, input, -HORIZON);
        const hard = bump(ship, rocks); if (hard > 4000) { shook = Math.max(shook, Math.min(1.6, hard / 45000)); sound.bump(); }
        chase.update(dt, motion.calm); sound.engine(this.thrust / 1.8);
      } else if (!world.visible) return;
      jetQ.setFromEuler(e.set(stage.att.pitch, stage.att.yaw, stage.att.roll));
      rocks.update(ship, dt, t, vis); capsules.update(ship, dt, t, vis); fx.update(ship, jetQ, dt, t, vis, stage.camera.position); dust.update(ship, vis);
      combat.update(dt, ship, jetQ, rocks, active ? input : { ...still, px: 0, py: 0, fire: false });
    },
    // after the camera has moved, so markers sit exactly on their targets
    overlay() {
      if (!active) return;
      near = capsules.nearest(ship);
      hud.hint(tip()); hud.update({ ship, camera: stage.camera, rocks: rocks.rocks, specials: rocks.specials, capsule: near, target: combat.target });
    },
  };
}
