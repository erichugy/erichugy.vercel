import * as THREE from "three";

import { createMaple } from "../maple";
import { createMover } from "../mover";
import { mapleOn } from "../season";
import type { Controls, Stage } from "./types";
import { createSandTool } from "../tools/hand";
import { createRake } from "../tools/rake";
import type { PointerInfo } from "../tools/types";

// Where the rake first lies across the sand, in box space: tine tips at
// (x, z), handle along `heading`.
const START = { x: -0.32, z: -0.27, heading: -0.03 };
const PICK_UP_TIME = 0.45;
const PUT_DOWN_TIME = 0.4;
const REDUCED_FLIGHT_TIME = 0.2;
const TAP_SLOP = 6;
// Below this the rake's tines are in the sand, working it.
const WORKING_LIFT = 0.006;

type Press =
  | { kind: "spin"; id: number }
  | { kind: "brush"; id: number }
  // A left press or touch while holding the rake: a click sets it down, a drag brushes.
  | { kind: "drag"; id: number; x: number; y: number; start: PointerInfo; brushing: boolean };

/**
 * The landing garden: the box on its turntable, with a maple in the middle
 * dressed for today's season and a rake lying in the sand. Click the rake
 * to pick it up and it follows the pointer; drag (or hold the right button)
 * to brush the sand with it; click again to lay it down.
 */
export function createGardenControls(stage: Stage): Controls {
  const { canvas, picker, box, turntable } = stage;
  const rake = createRake({ x: 0, z: 0, heading: 0 });
  const plant = (day: number) => {
    const tree = createMaple({
      state: mapleOn(day),
      groundAt: stage.sand.groundAt,
      half: stage.half,
      reducedMotion: stage.reducedMotion,
    });
    box.add(tree.group);
    return tree;
  };
  let maple = plant(stage.day);
  // The mound is the same size whatever the season, so the rake keeps clear of it all year.
  const tool = createSandTool("rake", rake, { ...stage.sand, obstacles: [maple.obstacle] });
  stage.scene.add(tool.object);

  // Turns a rake about to be laid down until its handle clears the tree,
  // the least it can, either way.
  const clearOfTree = (x: number, z: number, heading: number) => {
    const { obstacle } = maple;
    const clear = (h: number) => {
      const dx = Math.sin(h);
      const dz = Math.cos(h);
      const s = Math.max(0, Math.min(rake.reach, (obstacle.x - x) * dx + (obstacle.z - z) * dz));
      return Math.hypot(x + dx * s - obstacle.x, z + dz * s - obstacle.z) > obstacle.radius + 0.012;
    };
    for (let step = 0; step <= 16; step++) {
      for (const sign of [1, -1]) {
        const h = heading + sign * step * 0.2;
        if (clear(h)) return h;
      }
    }
    return heading;
  };

  // Where it lies when set down, in box space, so it turns with the box.
  const at = { ...START };
  const lying = rake.lieMatrix(at, stage.sand.groundAt, new THREE.Matrix4());
  const goal = new THREE.Matrix4().multiplyMatrices(box.matrixWorld, lying);
  const mover = createMover(tool.object, goal);
  let held = false;
  let press: Press | null = null;
  let overRake = false;
  let overDisk = false;
  let overBox = false;

  const flightTime = (time: number) => (stage.reducedMotion() ? REDUCED_FLIGHT_TIME : time);

  const pickUp = (p: PointerInfo) => {
    held = true;
    tool.pickUp(p, at.heading);
    mover.launch(flightTime(PICK_UP_TIME));
  };

  // Laid down where the hand is, the way it faces.
  const putDown = () => {
    if (!held) return;
    held = false;
    tool.putDown();
    at.x = tool.pose.x;
    at.z = tool.pose.z;
    at.heading = clearOfTree(at.x, at.z, tool.pose.heading);
    rake.lieMatrix(at, stage.sand.groundAt, lying);
    mover.launch(flightTime(PUT_DOWN_TIME));
  };

  const updateCursor = () => {
    let cursor = "default";
    if (press) cursor = press.kind === "spin" ? "grabbing" : "none";
    else if (overDisk || overRake) cursor = "grab";
    else if (held && overBox) cursor = "none";
    canvas.style.cursor = cursor;
  };

  const capture = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerDown = (e: PointerEvent) => {
    if (press || !e.isPrimary) return;
    const p = picker.aim(e.clientX, e.clientY);
    // Only a press that starts on the disk spins the box, whatever is held.
    if (e.button === 0 && picker.onDisk(p)) {
      if (turntable.press(p)) {
        press = { kind: "spin", id: e.pointerId };
        capture(e);
      }
    } else if (!held) {
      if (e.button === 0 && !mover.isFlying() && picker.hits(tool.object)) {
        pickUp(p);
        e.preventDefault();
      }
    } else if (e.button === 2) {
      press = { kind: "brush", id: e.pointerId };
      tool.press(p);
      capture(e);
    } else if (e.button === 0) {
      // A trackpad has no easy right button, so a plain drag brushes too.
      press = { kind: "drag", id: e.pointerId, x: e.clientX, y: e.clientY, start: p, brushing: false };
      capture(e);
    }
    overRake = false;
    updateCursor();
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = picker.aim(e.clientX, e.clientY);
    overBox = p.inBox;
    overRake = false;
    overDisk = false;
    if (press && e.pointerId === press.id) {
      if (press.kind === "spin") {
        turntable.move(p);
      } else if (press.kind === "brush") {
        tool.move(p);
      } else {
        if (!press.brushing && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) {
          press.brushing = true;
          tool.press(press.start);
        }
        tool.move(p);
      }
    } else if (!press && e.pointerType !== "touch") {
      if (held) tool.move(p);
      else overRake = !mover.isFlying() && picker.hits(tool.object);
      overDisk = !overRake && picker.onDisk(p);
    }
    updateCursor();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const done = press;
    press = null;
    if (done.kind === "spin") turntable.release();
    else if (done.kind === "brush") tool.release();
    else if (done.brushing) tool.release();
    else putDown();
    updateCursor();
  };

  const onPointerLeave = () => {
    overRake = false;
    overDisk = false;
    overBox = false;
    updateCursor();
  };

  // The right button brushes, so it never opens the page's menu over the garden.
  const onContextMenu = (e: Event) => e.preventDefault();

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !held) return;
    if (press?.kind !== "spin") {
      if (press) tool.release();
      press = null;
    }
    putDown();
    updateCursor();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("keydown", onKeyDown);

  return {
    update: (dt) => {
      tool.update(dt);
      maple.update(dt);
      const { pose } = tool;
      if (held && pose.lift < WORKING_LIFT) maple.sweep(pose.x, pose.z, pose.heading, rake.shape.halfWidth);
    },
    place: (dt) => {
      if (held) tool.heldMatrix(goal);
      else goal.multiplyMatrices(box.matrixWorld, lying);
      mover.place(goal, dt, stage.reducedMotion());
    },
    // A new season grows the tree afresh; the raked sand is left as it is.
    setDay: (day) => {
      box.remove(maple.group);
      maple.dispose();
      maple = plant(day);
    },
    // The crown is round, so it reaches the same however the box has turned.
    bounds: () => maple.crown,
    dispose: () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      tool.dispose();
      maple.dispose();
    },
  };
}
