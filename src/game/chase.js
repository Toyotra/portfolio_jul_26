// Third-person camera. It trails the ship's attitude a little, so turns swing the jet across the frame,
// and hands scene.js a pose in the jet's own frame, the same kind every other camera move there uses.
import * as THREE from 'three';

// The jet sits just under the middle of the frame. The camera looks slightly down on it, so the way ahead
// (HORIZON, in half-screens above the middle) is clear of it for aiming.
const BACK = 29000, UP = 4700, OVER = 1500, SLOPE = (UP - OVER) / BACK;
export const HORIZON = SLOPE / Math.tan(19 * Math.PI / 180); // 19° = half of scene.js's field of view

export function createChase(ship, aspect) {
  const { att } = ship, e = new THREE.Euler(0, 0, 0, 'YXZ'), qj = new THREE.Quaternion(), qc = new THREE.Quaternion();
  let yaw = 0, pitch = 0, roll = 0, back = 1;
  return {
    reset() { yaw = att.yaw; pitch = att.pitch; roll = 0; back = 1; },
    update(dt, calm) {
      const k = 1 - Math.exp(-dt * 6);
      yaw += (att.yaw - yaw) * k; pitch += (att.pitch - pitch) * k; roll += (att.roll * (calm ? 0 : 0.3) - roll) * k;
      back += ((ship.boosting && !calm ? 1.28 : 1) - back) * (1 - Math.exp(-dt * 2.5));
    },
    pose() {
      qj.setFromEuler(e.set(att.pitch, att.yaw, att.roll)).invert().multiply(qc.setFromEuler(e.set(pitch, yaw, roll)));
      const d = BACK * back * Math.max(1, 1.25 / aspect());
      const at = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(qj);
      return { pos: at(0, OVER + d * SLOPE, d), look: at(0, OVER - 30000 * SLOPE, -30000), up: at(0, 1, 0) };
    },
  };
}
