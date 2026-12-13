import * as THREE from "three";

import { createMover, type Mover } from "./mover";
import { type Tray, TRAY_HALF } from "./tray";
import type { Tool } from "./types";
import { createSpring, type Spring, stepSpring } from "../lib/motion";
import type { Picker, PointerInfo } from "../stage/picker";
import type { Turntable } from "../stage/turntable";

interface ToolkitOptions {
  canvas: HTMLCanvasElement;
  picker: Picker;
  tray: Tray;
  tools: Tool[];
  /** The disk under the box: a press that starts on it spins the box. */
  spinner: Pick<Turntable, "press" | "move" | "release">;
  /** World transforms tools arrive from, by tool id: each flies from there into its spot. */
  arrivals?: ReadonlyMap<string, THREE.Matrix4>;
  reducedMotion(): boolean;
}

export interface Toolkit {
  /** Runs each tool's own work: carving the sand. */
  update(dt: number): void;
  /** Places every tool between its tray spot and the hand; run after the box has moved. */
  place(dt: number): void;
  /** Stops answering the pointer and sets down whatever is held; the tools keep being placed. */
  leave(): void;
  dispose(): void;
}

interface Slot {
  tool: Tool;
  rest: THREE.Matrix4;
  hit: THREE.Box3;
  held: boolean;
  hover: Spring;
  mover: Mover;
}

const HOVER_RISE = 0.016;
const TAP_SLOP = 6;
const PICK_UP_TIME = 0.45;
// Coming from another page, a tool takes its time, as part of the journey.
const ARRIVAL_TIME = 1.1;
const PUT_DOWN_TIME = 0.5;
const REDUCED_FLIGHT_TIME = 0.2;
// Clicks this close round a tool's spot still pick it, so thin tools are easy to hit.
const PICK_MARGIN = 0.03;

export function createToolkit(opts: ToolkitOptions): Toolkit {
  const { canvas, picker, tray } = opts;

  const slots: Slot[] = opts.tools.map((tool) => {
    const rest = new THREE.Matrix4();
    tool.restMatrix(rest);
    tool.object.matrixAutoUpdate = false;
    tool.object.matrix.copy(rest);
    tool.object.updateMatrixWorld(true);
    const hit = new THREE.Box3().setFromObject(tool.object);
    const arrival = opts.arrivals?.get(tool.id);
    const mover = createMover(tool.object, arrival ?? rest.clone().premultiply(tray.group.matrixWorld));
    if (arrival) mover.launch(opts.reducedMotion() ? REDUCED_FLIGHT_TIME : ARRIVAL_TIME);
    return { tool, rest, hit, held: false, hover: createSpring(), mover };
  });

  let active: Slot | null = null;
  let hovered: Slot | null = null;
  // `spin` marks a press that took hold of the disk rather than working a tool.
  let press: { id: number; x: number; y: number; inBox: boolean; spin: boolean; moved: boolean } | null = null;
  let overBox = false;
  let overDisk = false;
  let pointer: PointerInfo | null = null;

  // --- Picking ------------------------------------------------------------
  const inverse = new THREE.Matrix4();
  const ray = new THREE.Ray();

  // A tool lying on the mat is picked by its own shape first. Failing that,
  // by where the ray meets the mat: among the spots round each tool it
  // falls in, the one whose centre is nearest wins.
  const centre = new THREE.Vector3();
  const trayHit = (): { slot: Slot | null; onMat: boolean } => {
    const lying = slots.filter((s) => !s.mover.isFlying() && !s.held);
    const slot = lying.find((s) => picker.hits(s.tool.object));
    if (slot) return { slot, onMat: true };
    inverse.copy(tray.group.matrixWorld).invert();
    ray.copy(picker.raycaster.ray).applyMatrix4(inverse);
    if (ray.direction.y > -1e-4) return { slot: null, onMat: false };
    const t = -ray.origin.y / ray.direction.y;
    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;
    let best: Slot | null = null;
    let bestDistance = Infinity;
    for (const s of slots) {
      const { min, max } = s.hit;
      if (x < min.x - PICK_MARGIN || x > max.x + PICK_MARGIN) continue;
      if (z < min.z - PICK_MARGIN || z > max.z + PICK_MARGIN) continue;
      s.hit.getCenter(centre);
      const distance = Math.hypot(x - centre.x, z - centre.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = s;
      }
    }
    const onMat = Math.abs(x) <= TRAY_HALF.width + 0.02 && Math.abs(z) <= TRAY_HALF.length + 0.02;
    return { slot: best, onMat };
  };

  // --- Holding ------------------------------------------------------------
  const launch = (slot: Slot, held: boolean) => {
    slot.held = held;
    slot.mover.launch(opts.reducedMotion() ? REDUCED_FLIGHT_TIME : held ? PICK_UP_TIME : PUT_DOWN_TIME);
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
    const p = picker.aim(e.clientX, e.clientY);
    pointer = p;
    const { slot, onMat } = trayHit();
    if (slot) {
      setActive(slot === active ? null : slot, p);
      hovered = e.pointerType === "touch" ? null : slot;
      e.preventDefault();
      updateCursor();
      return;
    }
    // Only a press that starts on the disk spins the box, whatever is held.
    if (picker.onDisk(p)) {
      if (opts.spinner.press(p)) {
        press = { id: e.pointerId, x: e.clientX, y: e.clientY, inBox: false, spin: true, moved: false };
        canvas.setPointerCapture(e.pointerId);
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
    const p = picker.aim(e.clientX, e.clientY);
    pointer = p;
    overBox = p.inBox;
    overDisk = false;
    if (press && e.pointerId === press.id) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) press.moved = true;
      if (press.spin) opts.spinner.move(p);
      else active?.tool.move(p);
    } else if (!press && e.pointerType !== "touch") {
      hovered = trayHit().slot;
      overDisk = !hovered && picker.onDisk(p);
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
  const goal = new THREE.Matrix4();

  const place = (dt: number) => {
    const reduced = opts.reducedMotion();
    tray.update(dt);
    for (const slot of slots) {
      const hoverGoal = slot === hovered && !slot.held ? 1 : 0;
      stepSpring(slot.hover, hoverGoal, reduced ? 40 : 18, dt);
      if (slot.held) {
        slot.tool.heldMatrix(goal);
      } else {
        goal.copy(slot.rest);
        goal.elements[13] += slot.hover.value * HOVER_RISE;
        goal.premultiply(tray.group.matrixWorld);
      }
      slot.mover.place(goal, dt, reduced);
    }
  };

  const detach = () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("keydown", onKeyDown);
  };

  const leave = () => {
    detach();
    if (press?.spin) opts.spinner.release();
    setActive(null, null);
    press = null;
    hovered = null;
    canvas.style.cursor = "default";
  };

  return {
    update: (dt) => {
      for (const slot of slots) slot.tool.update(dt);
    },
    place,
    leave,
    dispose: detach,
  };
}
