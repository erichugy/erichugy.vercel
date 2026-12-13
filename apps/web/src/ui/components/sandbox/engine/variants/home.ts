import * as THREE from "three";

import { createSpring, stepSpring } from "../lib/motion";
import type { CreateControls } from "../stage/types";
import { createMover, type Mover } from "../tools/mover";
import { createRake } from "../tools/rake";

/** A place on the site that an object in the garden leads to. */
export interface GardenPath {
  readonly href: string;
  /** What the path is, for the object's link read out in place of the scene. */
  readonly label: string;
}

/** Every path the home garden offers, in the order a keyboard reaches them. */
export const HOME_PATHS = {
  rake: { href: "/sandbox", label: "Play in the sandbox" },
} as const satisfies Record<string, GardenPath>;

// Where the rake lies across the sand, in box space: tine tips at (x, z),
// handle along `heading`.
const RAKE_AT = { x: -0.32, z: -0.27, heading: -0.03 };
// How far an object lifts off the sand while the pointer is over it.
const HOVER_LIFT = 0.012;
const TAP_SLOP = 6;
// Coming from another page, an object takes its time settling into the sand.
const ARRIVAL_TIME = 1.1;
const REDUCED_ARRIVAL_TIME = 0.2;

interface Item {
  /** The name it is handed over by, to and from other pages. */
  id: string;
  object: THREE.Object3D;
  /** Where it lies, in box space. */
  rest: THREE.Matrix4;
  path: GardenPath;
  hover: ReturnType<typeof createSpring>;
  mover: Mover;
  dispose(): void;
}

/**
 * The home garden: things lying in the sand round the garden's objects,
 * each one a path to another part of the site. Pressing an object follows its path; the disk still turns the box.
 */
export const createHomeControls: CreateControls = (stage, arrival) => {
  const { canvas, picker, box, turntable } = stage;

  // Each object starts where it lies, or, handed over from another page,
  // where it was there, and flies down into its place.
  const boxInverse = box.matrixWorld.clone().invert();
  const moverFor = (id: string, object: THREE.Object3D, rest: THREE.Matrix4) => {
    const from = arrival?.get(id);
    const mover = createMover(object, from ? from.clone().premultiply(boxInverse) : rest);
    if (from) mover.launch(stage.reducedMotion() ? REDUCED_ARRIVAL_TIME : ARRIVAL_TIME);
    return mover;
  };

  const rake = createRake({ x: 0, z: 0, heading: 0 });
  const rakeRest = rake.lieMatrix(RAKE_AT, stage.sand.groundAt, new THREE.Matrix4());
  const items: Item[] = [
    {
      id: "rake",
      object: rake.object,
      rest: rakeRest,
      path: HOME_PATHS.rake,
      hover: createSpring(),
      mover: moverFor("rake", rake.object, rakeRest),
      dispose: rake.dispose,
    },
  ];
  for (const item of items) box.add(item.object);
  let left = false;

  let hovered: Item | null = null;
  let overDisk = false;
  let press: { id: number; x: number; y: number; spin: boolean; item: Item | null } | null = null;

  const itemAt = () => items.find((item) => picker.hits(item.object)) ?? null;

  const updateCursor = () => {
    let cursor = "default";
    if (press?.spin) cursor = "grabbing";
    else if (hovered) cursor = "pointer";
    else if (overDisk) cursor = "grab";
    canvas.style.cursor = cursor;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (press || !e.isPrimary || e.button !== 0) return;
    const p = picker.aim(e.clientX, e.clientY);
    // Only a press that starts on the disk spins the box.
    if (picker.onDisk(p)) {
      if (turntable.press(p)) {
        press = { id: e.pointerId, x: e.clientX, y: e.clientY, spin: true, item: null };
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    } else {
      const item = itemAt();
      if (item) press = { id: e.pointerId, x: e.clientX, y: e.clientY, spin: false, item };
    }
    updateCursor();
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = picker.aim(e.clientX, e.clientY);
    if (press && e.pointerId === press.id) {
      if (press.spin) turntable.move(p);
      else if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) press.item = null;
    } else if (!press && e.pointerType !== "touch") {
      hovered = itemAt();
      overDisk = !hovered && picker.onDisk(p);
    }
    updateCursor();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const done = press;
    press = null;
    if (done.spin) turntable.release();
    else if (done.item) stage.navigate(done.item.path.href);
    updateCursor();
  };

  const onPointerLeave = () => {
    hovered = null;
    overDisk = false;
    updateCursor();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);

  const detach = () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("pointerleave", onPointerLeave);
  };

  const goal = new THREE.Matrix4();

  return {
    update: () => {},
    place: (dt) => {
      const reduced = stage.reducedMotion();
      for (const item of items) {
        stepSpring(item.hover, item === hovered ? 1 : 0, reduced ? 40 : 14, dt);
        goal.copy(item.rest);
        goal.elements[13] += item.hover.value * HOVER_LIFT;
        item.mover.place(goal, dt, reduced);
      }
    },
    bounds: () => [],
    // The next page takes each object on from where it is now, so this
    // page's copy of it goes at once.
    leave: () => {
      detach();
      press = null;
      hovered = null;
      canvas.style.cursor = "default";
      left = true;
      const handover = new Map<string, THREE.Matrix4>();
      for (const item of items) {
        handover.set(item.id, item.object.matrixWorld.clone());
        item.object.visible = false;
      }
      return handover;
    },
    gone: () => left,
    dispose: () => {
      detach();
      for (const item of items) {
        box.remove(item.object);
        item.dispose();
      }
    },
  };
};
