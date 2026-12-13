import * as THREE from "three";

import type { PointerInfo } from "./picker";
import { createSpring, stepSpring } from "../lib/motion";
import { createWoodTexture } from "../lib/wood";

/** Radius of the turning disk, just past the reach of the box's corners. */
export const TURNTABLE_RADIUS = 0.87;
const TOP_THICK = 0.03;
const TOP_BEVEL = 0.008;
const BASE_THICK = 0.014;
const BASE_INSET = 0.05;
/** Box turn for a drag across the full width of the view. */
const TURN_PER_WIDTH = Math.PI * 1.25;
const FRICTION = 3.2;
const SNAP_WINDOW = 0.07;
// The box trails the hand's turn by a few hundredths of a second, which
// irons out uneven pointer events without feeling slow.
const FOLLOW_OMEGA = 24;
const SNAP_OMEGA = 5;
const REDUCED_SNAP_OMEGA = 14;
const DOUBLE_PRESS_MS = 300;

export interface Turntable {
  /** The turning disk, to be added to the box so it turns with it; its top is at `top`. */
  readonly disk: THREE.Object3D;
  /** The stand the disk turns on, which stays put on the table. */
  readonly stand: THREE.Object3D;
  /** Height from the table to the disk's top. */
  readonly height: number;
  readonly radius: number;
  /** How far the box has been turned from its home view, in radians. */
  angle(): number;
  isTurning(): boolean;
  /**
   * Takes hold of the disk. A second press straight after the first instead
   * brings the box home, with whatever spin it has flowing into the turn,
   * and returns false as there is nothing to hold.
   */
  press(p: PointerInfo): boolean;
  move(p: PointerInfo): void;
  release(): void;
  update(dt: number): void;
  dispose(): void;
}

/**
 * A lazy susan under the box: a wooden disk on a low charcoal stand. Dragging
 * sideways from the disk spins the box, which coasts on and settles home
 * when it comes to rest near it.
 */
export function createTurntable(top: number, ctx: { reducedMotion(): boolean }): Turntable {
  const woodTexture = createWoodTexture(
    {
      early: [128, 92, 62],
      late: [104, 72, 48],
      pore: [72, 50, 34],
      ringsPerUnit: 26,
      ringContrast: 0.36,
      seed: 6151,
    },
    1024,
    1024,
  );
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture, roughness: 0.6 });
  const stone = new THREE.MeshStandardMaterial({ color: "#3e3b37", roughness: 0.88 });

  // Lathed, so the disk's rim is rounded over rather than cut square.
  const r = TURNTABLE_RADIUS;
  const b = TOP_BEVEL;
  const profile: THREE.Vector2[] = [new THREE.Vector2(0, -TOP_THICK), new THREE.Vector2(r - b, -TOP_THICK)];
  for (let i = 0; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    profile.push(new THREE.Vector2(r - b + Math.cos(a) * b, -TOP_THICK + b + Math.sin(a) * b));
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    profile.push(new THREE.Vector2(r - b + Math.cos(a) * b, -b + Math.sin(a) * b));
  }
  profile.push(new THREE.Vector2(0, 0));
  const diskGeometry = new THREE.LatheGeometry(profile, 128);
  // The grain lies across the top as if planed from one board, so it shows the turn.
  const uv = diskGeometry.attributes.uv as THREE.BufferAttribute;
  const pos = diskGeometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (2 * r) + 0.5, pos.getZ(i) / (2 * r) + 0.5);
  const disk = new THREE.Mesh(diskGeometry, wood);
  disk.position.y = top;
  disk.castShadow = true;
  disk.receiveShadow = true;

  const standGeometry = new THREE.CylinderGeometry(r - BASE_INSET, r - BASE_INSET + 0.006, BASE_THICK, 96);
  const stand = new THREE.Mesh(standGeometry, stone);
  stand.position.y = top - TOP_THICK - BASE_THICK / 2;
  stand.castShadow = true;
  stand.receiveShadow = true;

  // `goal` is where the hand and the box's momentum put the box; `shown` eases after it.
  const goal = createSpring();
  const shown = createSpring();
  let mode: "rest" | "drag" | "coast" | "snap" = "rest";
  let pending = 0;
  let lastX = 0;
  let lastPress = -Infinity;

  const update = (dt: number) => {
    if (dt <= 0) return;
    const home = Math.round(goal.value / (Math.PI * 2)) * Math.PI * 2;
    if (mode === "drag") {
      // Smoothed so the release keeps the drag's recent speed, not one frame's.
      const instant = pending / dt;
      goal.velocity += (instant - goal.velocity) * (1 - Math.exp(-dt * 14));
      pending = 0;
    } else if (mode === "coast") {
      goal.value += goal.velocity * dt;
      goal.velocity *= Math.exp(-dt * FRICTION);
      if (Math.abs(goal.velocity) < 0.12 && Math.abs(goal.value - home) < SNAP_WINDOW) mode = "snap";
      else if (Math.abs(goal.velocity) < 1e-3) {
        goal.velocity = 0;
        mode = "rest";
      }
    }
    if (mode === "snap") {
      // A spring from the current speed, so momentum flows into the snap.
      stepSpring(goal, home, ctx.reducedMotion() ? REDUCED_SNAP_OMEGA : SNAP_OMEGA, dt);
      if (Math.abs(goal.value - home) < 1e-4 && Math.abs(goal.velocity) < 1e-3) {
        goal.value = home;
        goal.velocity = 0;
        mode = "rest";
      }
    }
    stepSpring(shown, goal.value, FOLLOW_OMEGA, dt);
  };

  return {
    disk,
    stand,
    height: TOP_THICK + BASE_THICK,
    radius: r,
    angle: () => shown.value,
    isTurning: () => mode !== "rest" || Math.abs(shown.value - goal.value) > 1e-4,
    press: (p) => {
      const now = performance.now();
      const double = now - lastPress < DOUBLE_PRESS_MS;
      lastPress = double ? -Infinity : now;
      if (double) {
        mode = "snap";
        return false;
      }
      mode = "drag";
      goal.velocity = 0;
      pending = 0;
      lastX = p.clientX;
      return true;
    },
    move: (p) => {
      if (mode !== "drag") return;
      const delta = ((p.clientX - lastX) / Math.max(p.width, 1)) * TURN_PER_WIDTH;
      lastX = p.clientX;
      goal.value += delta;
      pending += delta;
    },
    release: () => {
      if (mode !== "drag") return;
      mode = "coast";
      if (ctx.reducedMotion()) goal.velocity = 0;
    },
    update,
    dispose: () => {
      diskGeometry.dispose();
      standGeometry.dispose();
      wood.dispose();
      stone.dispose();
      woodTexture.dispose();
    },
  };
}
