import * as THREE from "three";

import { carry, smootherstep } from "../lib/motion";

/** Moves an object to wherever it is aimed each frame, flying there in an arc when launched. */
export interface Mover {
  /** Sets off from where the object is now, reaching its aim over `duration` seconds. */
  launch(duration: number): void;
  isFlying(): boolean;
  /** Places the object at `goal` (world space), or along its flight towards it. */
  place(goal: THREE.Matrix4, dt: number, reduced: boolean): void;
}

interface Flight {
  from: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  /** Velocity and spin the object had when it set off, carried into the new path. */
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  time: number;
  duration: number;
}

// How long earlier motion carries into a new flight, and how far it may take
// the object off course; a faster object sheds its speed sooner instead.
const CARRY_TIME = 0.25;
const MAX_CARRY_DRIFT = 0.08;
const MAX_CARRY_TURN = 0.5;
// Peak of `carry`, so a carry of v over t drifts at most 0.2·v·t.
const CARRY_PEAK = 0.2;

const carryFor = (speed: number, most: number, duration: number, time: number) => {
  const span = Math.min(CARRY_TIME, duration, most / (CARRY_PEAK * Math.max(speed, 1e-6)));
  return span * carry(time / span);
};

export function createMover(object: THREE.Object3D, start: THREE.Matrix4): Mover {
  object.matrixAutoUpdate = false;
  // What was drawn last frame, and how fast it was moving.
  const shown = new THREE.Vector3();
  const shownQuat = new THREE.Quaternion();
  start.decompose(shown, shownQuat, new THREE.Vector3());
  const velocity = new THREE.Vector3();
  const spin = new THREE.Vector3();
  let flight: Flight | null = null;

  const goalPosition = new THREE.Vector3();
  const goalQuat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const delta = new THREE.Quaternion();

  const fly = (f: Flight, dt: number, reduced: boolean) => {
    f.time += dt;
    const u = f.time / f.duration;
    const s = smootherstep(u);
    // Lifted in an arc rather than slid, so it never cuts through the frame
    // on its way.
    const arc = reduced ? 0 : Math.min(0.12, f.from.distanceTo(goalPosition) * 0.3);
    position.lerpVectors(f.from, goalPosition, s);
    position.y += arc * Math.sin(Math.PI * s);
    quaternion.slerpQuaternions(f.fromQuat, goalQuat, s);
    const drift = carryFor(f.velocity.length(), MAX_CARRY_DRIFT, f.duration, f.time);
    position.addScaledVector(f.velocity, drift);
    const turn = f.spin.length() * carryFor(f.spin.length(), MAX_CARRY_TURN, f.duration, f.time);
    if (turn > 1e-6) {
      twist.setFromAxisAngle(axis.copy(f.spin).normalize(), turn);
      quaternion.premultiply(twist);
    }
    return u >= 1;
  };

  return {
    launch: (duration) => {
      flight = {
        from: shown.clone(),
        fromQuat: shownQuat.clone(),
        velocity: velocity.clone(),
        spin: spin.clone(),
        time: 0,
        duration,
      };
    },
    isFlying: () => flight !== null,
    place: (goal, dt, reduced) => {
      goal.decompose(goalPosition, goalQuat, scale);
      if (flight) {
        if (fly(flight, dt, reduced)) flight = null;
      } else {
        position.copy(goalPosition);
        quaternion.copy(goalQuat);
      }
      if (dt > 0) {
        velocity.subVectors(position, shown).divideScalar(dt);
        delta.copy(shownQuat).invert().premultiply(quaternion);
        if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
        const angle = 2 * Math.acos(Math.min(1, delta.w));
        const sin = Math.sqrt(Math.max(0, 1 - delta.w * delta.w));
        if (sin > 1e-6) spin.set(delta.x, delta.y, delta.z).multiplyScalar(angle / sin / dt);
        else spin.set(0, 0, 0);
      }
      shown.copy(position);
      shownQuat.copy(quaternion);
      object.matrix.compose(position, quaternion, unit);
      object.matrixWorldNeedsUpdate = true;
    },
  };
}
