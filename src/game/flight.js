// The ship: throttle, boost, brakes, steering and the banking that goes with them. It turns by rolling
// into it and can't flip over. Position is in world units; scene.js keeps the jet itself at the origin
// and everything else moves around it, so the wing screens and their camera work never notice.
import * as THREE from 'three';

export const CRUISE = 125000, BOOST = 330000, REVERSE = -35000; // units per second (the jet is ~19 000 long)
const PITCH_MAX = 1.15, { clamp, lerp } = THREE.MathUtils;
// up and down are measured from where the nose points on screen, which sits above the middle; the calm zone reaches down to the middle
const level = (y, y0) => { const d = y - y0; return d > 0 ? Math.max(0, d - 0.16) / (0.84 - y0) : d / (1 + y0); };
const dead = (v) => { const a = Math.abs(v); return a < 0.1 ? 0 : Math.sign(v) * ((a - 0.1) / 0.9) ** 1.35; }; // a calm middle, so it flies straight hands-off

export function createShip(att) {
  const s = {
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, -1), att,
    speed: 0, energy: 1, boosting: false, spent: false, yawRate: 0, pitchRate: 0,
  };
  s.update = (dt, input, horizon) => {
    const h = input.held, t = input.touch;
    const sy = t.on ? Math.sign(t.y) * Math.abs(t.y) ** 1.5 * 0.75 : dead(clamp(level(input.y, horizon), -1, 1));
    const soft = (v) => Math.sign(v) * Math.abs(v) ** 1.5 * 0.8; // a thumb is blunter than a mouse
    const sx = clamp((t.on ? soft(t.x) : dead(clamp(input.x, -1, 1))) + (h.has('right') ? 0.85 : 0) - (h.has('left') ? 0.85 : 0), -1.25, 1.25);
    const fwd = h.has('fwd'), boost = h.has('boost'), brake = h.has('brake');

    if (s.energy <= 0) s.spent = true; else if (s.energy > 0.25) s.spent = false; // run it dry and it has to catch its breath
    s.boosting = boost && !s.spent && !brake;
    s.energy = clamp(s.energy + (s.boosting ? -dt / 4.5 : dt / 6), 0, 1);

    const want = s.boosting ? BOOST : fwd ? CRUISE : h.has('back') ? REVERSE : CRUISE * (input.cruise || 0); // phones fly forward by themselves
    const rate = brake ? 4.5 : s.boosting ? 2.6 : want ? 2.4 : 0.7; // let go and it coasts
    s.speed += ((brake ? 0 : want) - s.speed) * (1 - Math.exp(-dt * rate));

    const ease = 1 - Math.exp(-dt * 8), agile = lerp(1, 0.65, clamp(s.speed / BOOST, 0, 1));
    s.yawRate += (-sx * 1.45 * agile - s.yawRate) * ease;
    s.pitchRate += (-sy * 1.15 * agile - s.pitchRate) * ease;
    att.yaw += s.yawRate * dt;
    att.pitch = clamp(att.pitch + s.pitchRate * dt, -PITCH_MAX, PITCH_MAX);
    att.roll += (s.yawRate * 0.62 - att.roll) * (1 - Math.exp(-dt * 5)); // banked into the turn

    if (input.cruise && !t.on) att.pitch *= Math.exp(-dt * 0.9); // and level off when the stick is let go

    const cp = Math.cos(att.pitch);
    s.fwd.set(-Math.sin(att.yaw) * cp, Math.sin(att.pitch), -Math.cos(att.yaw) * cp);
    // momentum: the path bends toward the nose rather than snapping to it
    s.vel.lerp(new THREE.Vector3().copy(s.fwd).multiplyScalar(s.speed), 1 - Math.exp(-dt * 4.5));
    s.pos.addScaledVector(s.vel, dt);
  };
  return s;
}
