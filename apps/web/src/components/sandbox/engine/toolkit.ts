import * as THREE from "three";

import { carry, createSpring, smootherstep, type Spring, stepSpring } from "./motion";
import type { PointerInfo, Tool } from "./tools/types";
import { type Tray, TRAY_HALF } from "./tray";
import type { Turntable } from "./turntable";

interface ToolkitOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  box: THREE.Object3D;
  tray: Tray;
  tools: Tool[];
  /** The disk under the box: a press that starts on it spins the box. Its top is at the box's foot. */
  spinner: Pick<Turntable, "radius" | "press" | "move" | "release" | "reset">;
  /** Height of the disk's top in box space. */
  spinnerLevel: number;
  /**
   * Height of the sand's mean surface in box space. The pointer is aimed at
   * this flat level rather than at the raked sand itself, whose ripples
   * would make the aim point wobble under a steady hand.
   */
  sandLevel: number;
  /** Half the box's outer width, frame included. */
  outer: number;
  reducedMotion(): boolean;
}

export interface Toolkit {
  /** Runs each tool's own work: carving, the box's spin. */
  update(dt: number): void;
  /** Places every tool between its tray spot and the hand; run after the box has moved. */
  place(dt: number): void;
  dispose(): void;
}

interface Flight {
  from: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  /** Velocity and spin the tool had when it set off, carried into the new path. */
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  time: number;
  duration: number;
}

interface Slot {
  tool: Tool;
  rest: THREE.Matrix4;
  hit: THREE.Box3;
  held: boolean;
  hover: Spring;
  flight: Flight | null;
  /** What was drawn last frame, and how fast it was moving. */
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
}

const HOVER_RISE = 0.016;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 6;
const PICK_UP_TIME = 0.45;
const PUT_DOWN_TIME = 0.5;
const REDUCED_FLIGHT_TIME = 0.2;
// How long a tool's earlier motion carries into a new flight, and how far it
// may take it off course; a faster tool sheds its speed sooner instead.
const CARRY_TIME = 0.25;
const MAX_CARRY_DRIFT = 0.08;
const MAX_CARRY_TURN = 0.5;
// Peak of `carry`, so a carry of v over t drifts at most 0.2·v·t.
const CARRY_PEAK = 0.2;
// Clicks this close round a tool's spot still pick it, so thin tools are easy to hit.
const PICK_MARGIN = 0.03;

export function createToolkit(opts: ToolkitOptions): Toolkit {
  const { canvas, camera, box, tray } = opts;

  const slots: Slot[] = opts.tools.map((tool) => {
    const rest = new THREE.Matrix4();
    tool.restMatrix(rest);
    tool.object.matrixAutoUpdate = false;
    tool.object.matrix.copy(rest);
    tool.object.updateMatrixWorld(true);
    const hit = new THREE.Box3().setFromObject(tool.object);
    const lying = rest.clone().premultiply(tray.group.matrixWorld);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    lying.decompose(position, quaternion, new THREE.Vector3());
    return {
      tool,
      rest,
      hit,
      held: false,
      hover: createSpring(),
      flight: null,
      position,
      quaternion,
      velocity: new THREE.Vector3(),
      spin: new THREE.Vector3(),
    };
  });

  let active: Slot | null = null;
  let hovered: Slot | null = null;
  // `spin` marks a press that took hold of the disk rather than working a tool.
  let press: { id: number; x: number; y: number; inBox: boolean; spin: boolean; moved: boolean } | null = null;
  let lastSpin = -Infinity;
  let overBox = false;
  let overDisk = false;
  let pointer: PointerInfo | null = null;

  // --- Picking ------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const inverse = new THREE.Matrix4();
  const ray = new THREE.Ray();

  const aimRay = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
  };

  // A tool lying on the mat is picked by its own shape first. Failing that,
  // by where the ray meets the mat: among the spots round each tool it
  // falls in, the one whose centre is nearest wins.
  const centre = new THREE.Vector3();
  const trayHit = (): { slot: Slot | null; onMat: boolean } => {
    for (const hit of raycaster.intersectObjects(
      slots.filter((s) => !s.flight && !s.held).map((s) => s.tool.object),
      true,
    )) {
      const slot = slots.find((s) => {
        let o: THREE.Object3D | null = hit.object;
        while (o && o !== s.tool.object) o = o.parent;
        return o === s.tool.object;
      });
      if (slot) return { slot, onMat: true };
    }
    inverse.copy(tray.group.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    if (ray.direction.y > -1e-4) return { slot: null, onMat: false };
    const t = -ray.origin.y / ray.direction.y;
    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;
    let best: Slot | null = null;
    let bestDistance = Infinity;
    for (const slot of slots) {
      const { min, max } = slot.hit;
      if (x < min.x - PICK_MARGIN || x > max.x + PICK_MARGIN) continue;
      if (z < min.z - PICK_MARGIN || z > max.z + PICK_MARGIN) continue;
      slot.hit.getCenter(centre);
      const distance = Math.hypot(x - centre.x, z - centre.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = slot;
      }
    }
    const onMat = Math.abs(x) <= TRAY_HALF.width + 0.02 && Math.abs(z) <= TRAY_HALF.length + 0.02;
    return { slot: best, onMat };
  };

  const pointerInfo = (clientX: number): PointerInfo => {
    inverse.copy(box.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    const width = canvas.getBoundingClientRect().width;
    if (ray.direction.y > -1e-4) return { clientX, width, local: null, inBox: false };
    const t = (opts.sandLevel - ray.origin.y) / ray.direction.y;
    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;
    const inBox = Math.abs(x) <= opts.outer && Math.abs(z) <= opts.outer;
    return { clientX, width, local: { x, z }, inBox };
  };

  // Where the ray meets the top of the disk, in box space: on it, beyond the
  // box standing in its middle, is where a press takes hold of it.
  const diskHit = (p: PointerInfo) => {
    if (p.inBox) return false;
    inverse.copy(box.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    if (ray.direction.y > -1e-4) return false;
    const t = (opts.spinnerLevel - ray.origin.y) / ray.direction.y;
    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;
    const onBox = Math.abs(x) <= opts.outer && Math.abs(z) <= opts.outer;
    return !onBox && Math.hypot(x, z) <= opts.spinner.radius;
  };

  // --- Holding ------------------------------------------------------------
  const launch = (slot: Slot, held: boolean) => {
    slot.held = held;
    const duration = opts.reducedMotion() ? REDUCED_FLIGHT_TIME : held ? PICK_UP_TIME : PUT_DOWN_TIME;
    slot.flight = {
      from: slot.position.clone(),
      fromQuat: slot.quaternion.clone(),
      velocity: slot.velocity.clone(),
      spin: slot.spin.clone(),
      time: 0,
      duration,
    };
  };

  const setActive = (slot: Slot | null, p: PointerInfo | null) => {
    if (slot === active) return;
    if (active) {
      if (press && !press.spin) {
        active.tool.release();
        press = null;
      }
      active.tool.putDown();
      launch(active, false);
    }
    active = slot;
    if (slot && p) {
      slot.tool.pickUp(p);
      launch(slot, true);
      tray.dismissHint();
    }
  };

  const updateCursor = () => {
    let cursor = "default";
    const grabs = active?.tool.grabs ?? false;
    if (press) cursor = press.spin || grabs ? "grabbing" : "none";
    else if (hovered || overDisk) cursor = "grab";
    else if (active && grabs) cursor = pointer && active.tool.accepts(pointer) ? "grab" : "default";
    else if (active && overBox) cursor = "none";
    canvas.style.cursor = cursor;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (press || !e.isPrimary) return;
    aimRay(e.clientX, e.clientY);
    const p = pointerInfo(e.clientX);
    pointer = p;
    const { slot, onMat } = trayHit();
    if (slot) {
      setActive(slot === active ? null : slot, p);
      hovered = e.pointerType === "touch" ? null : slot;
      e.preventDefault();
      updateCursor();
      return;
    }
    // Only a press that starts on the disk spins the box, whatever is held;
    // a double press brings it home.
    if (diskHit(p)) {
      const now = performance.now();
      const double = now - lastSpin < DOUBLE_TAP_MS;
      lastSpin = double ? -Infinity : now;
      if (double) {
        opts.spinner.reset();
      } else {
        press = { id: e.pointerId, x: e.clientX, y: e.clientY, inBox: false, spin: true, moved: false };
        canvas.setPointerCapture(e.pointerId);
        opts.spinner.press(p);
      }
      e.preventDefault();
      updateCursor();
      return;
    }
    if (onMat || !active) {
      setActive(null, null);
      updateCursor();
      return;
    }
    if (!active.tool.accepts(p)) {
      // Off the box it sets the tool down; on the sand beside a tool that
      // must be grabbed, it leaves the tool where it lies.
      if (!p.inBox) setActive(null, null);
      updateCursor();
      return;
    }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, inBox: p.inBox, spin: false, moved: false };
    canvas.setPointerCapture(e.pointerId);
    active.tool.press(p);
    e.preventDefault();
    updateCursor();
  };

  const onPointerMove = (e: PointerEvent) => {
    aimRay(e.clientX, e.clientY);
    const p = pointerInfo(e.clientX);
    pointer = p;
    overBox = p.inBox;
    overDisk = false;
    if (press && e.pointerId === press.id) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) press.moved = true;
      if (press.spin) opts.spinner.move(p);
      else active?.tool.move(p);
    } else if (!press && e.pointerType !== "touch") {
      hovered = trayHit().slot;
      overDisk = !hovered && diskHit(p);
      active?.tool.move(p);
    }
    updateCursor();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const { spin } = press;
    const tap = !press.moved && !press.inBox && !spin;
    press = null;
    if (spin) opts.spinner.release();
    else active?.tool.release();
    // A tap on the bare table, away from the box, sets the tool back down.
    if (tap) setActive(null, null);
    updateCursor();
  };

  const onPointerLeave = () => {
    hovered = null;
    overDisk = false;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && active) {
      setActive(null, null);
      updateCursor();
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("keydown", onKeyDown);

  // --- Placement ----------------------------------------------------------
  const end = new THREE.Matrix4();
  const goalPosition = new THREE.Vector3();
  const goalQuat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const delta = new THREE.Quaternion();

  const carryFor = (speed: number, most: number, duration: number, time: number) => {
    const span = Math.min(CARRY_TIME, duration, most / (CARRY_PEAK * Math.max(speed, 1e-6)));
    return span * carry(time / span);
  };

  const fly = (flight: Flight, dt: number) => {
    flight.time += dt;
    const u = flight.time / flight.duration;
    const s = smootherstep(u);
    // Lifted in an arc rather than slid, so a tool never cuts through the
    // frame on its way between the tray and the sand.
    const arc = opts.reducedMotion() ? 0 : Math.min(0.12, flight.from.distanceTo(goalPosition) * 0.3);
    position.lerpVectors(flight.from, goalPosition, s);
    position.y += arc * Math.sin(Math.PI * s);
    quaternion.slerpQuaternions(flight.fromQuat, goalQuat, s);
    const drift = carryFor(flight.velocity.length(), MAX_CARRY_DRIFT, flight.duration, flight.time);
    position.addScaledVector(flight.velocity, drift);
    const turn = flight.spin.length() * carryFor(flight.spin.length(), MAX_CARRY_TURN, flight.duration, flight.time);
    if (turn > 1e-6) {
      twist.setFromAxisAngle(axis.copy(flight.spin).normalize(), turn);
      quaternion.premultiply(twist);
    }
    return u >= 1;
  };

  const place = (dt: number) => {
    const reduced = opts.reducedMotion();
    tray.update(dt);
    for (const slot of slots) {
      const hoverGoal = slot === hovered && !slot.held ? 1 : 0;
      stepSpring(slot.hover, hoverGoal, reduced ? 40 : 18, dt);
      if (slot.held) {
        slot.tool.heldMatrix(end);
      } else {
        end.copy(slot.rest);
        end.elements[13] += slot.hover.value * HOVER_RISE;
        end.premultiply(tray.group.matrixWorld);
      }
      end.decompose(goalPosition, goalQuat, scale);
      if (slot.flight) {
        if (fly(slot.flight, dt)) slot.flight = null;
      } else {
        position.copy(goalPosition);
        quaternion.copy(goalQuat);
      }
      if (dt > 0) {
        slot.velocity.subVectors(position, slot.position).divideScalar(dt);
        delta.copy(slot.quaternion).invert().premultiply(quaternion);
        if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
        const angle = 2 * Math.acos(Math.min(1, delta.w));
        const sin = Math.sqrt(Math.max(0, 1 - delta.w * delta.w));
        if (sin > 1e-6) slot.spin.set(delta.x, delta.y, delta.z).multiplyScalar(angle / sin / dt);
        else slot.spin.set(0, 0, 0);
      }
      slot.position.copy(position);
      slot.quaternion.copy(quaternion);
      slot.tool.object.matrix.compose(position, quaternion, unit);
      slot.tool.object.matrixWorldNeedsUpdate = true;
    }
  };
  const dispose = () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("keydown", onKeyDown);
  };

  return {
    update: (dt) => {
      for (const slot of slots) slot.tool.update(dt);
    },
    place,
    dispose,
  };
}
