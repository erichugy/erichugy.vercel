import * as THREE from "three";

import { createSpring, stepSpring } from "../motion";
import { createWoodTexture } from "../wood";
import type { Tool } from "./types";

const BASE_RADIUS = 0.07;
const BASE_HEIGHT = 0.013;
const TOP_RADIUS = 0.06;
const TOP_HEIGHT = 0.012;
const KNOB_RADIUS = 0.0085;
const KNOB_HEIGHT = 0.02;
const KNOB_OFFSET = 0.038;
const HELD_RISE = 0.03;
/** Box turn for a drag across the full width of the view. */
const TURN_PER_WIDTH = Math.PI * 1.25;
const FRICTION = 3.2;
const SNAP_WINDOW = 0.07;
// The box trails the hand's turn by a few hundredths of a second, which
// irons out uneven pointer events without feeling slow.
const FOLLOW_OMEGA = 24;
const SNAP_OMEGA = 5;
const REDUCED_SNAP_OMEGA = 14;

export interface Turntable extends Tool {
  /** How far the box has been turned from its home view, in radians. */
  angle(): number;
  isTurning(): boolean;
}

interface TurntableContext {
  tray: THREE.Object3D;
  reducedMotion(): boolean;
}

/**
 * A small lazy susan: a charcoal stone base under a wooden disk with a
 * lacquered crank knob. The disk turns with the box, so the tool always shows
 * how far the box has been turned.
 */
export function createTurntable(
  rest: { x: number; z: number },
  ctx: TurntableContext,
): Turntable {
  const woodTexture = createWoodTexture(
    {
      early: [150, 112, 76],
      late: [120, 86, 56],
      pore: [86, 60, 40],
      ringsPerUnit: 30,
      ringContrast: 0.4,
      seed: 6151,
    },
    256,
    256,
  );
  const stone = new THREE.MeshStandardMaterial({ color: "#3e3b37", roughness: 0.88 });
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture, roughness: 0.55 });
  const lacquer = new THREE.MeshStandardMaterial({ color: "#b8432b", roughness: 0.32 });

  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const top = new THREE.Group();
  group.add(top);
  const geometries: THREE.BufferGeometry[] = [];
  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
  ) => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  add(group, new THREE.CylinderGeometry(BASE_RADIUS * 0.97, BASE_RADIUS, BASE_HEIGHT, 48), stone, 0, BASE_HEIGHT / 2);
  const topY = BASE_HEIGHT + 0.002;
  add(top, new THREE.CylinderGeometry(TOP_RADIUS, TOP_RADIUS * 0.98, TOP_HEIGHT, 48), wood, 0, topY + TOP_HEIGHT / 2);
  const knobY = topY + TOP_HEIGHT;
  add(top, new THREE.CylinderGeometry(KNOB_RADIUS * 0.85, KNOB_RADIUS, KNOB_HEIGHT, 20), lacquer, KNOB_OFFSET, knobY + KNOB_HEIGHT / 2);
  add(top, new THREE.SphereGeometry(KNOB_RADIUS * 0.85, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lacquer, KNOB_OFFSET, knobY + KNOB_HEIGHT);

  // `goal` is where the hand and the box's momentum put the box; `shown` eases after it.
  const goal = createSpring();
  const shown = createSpring();
  let mode: "rest" | "drag" | "coast" | "snap" = "rest";
  let pending = 0;
  let lastX = 0;

  const restMatrix = (out: THREE.Matrix4) => out.makeTranslation(rest.x, 0, rest.z);
  const rise = new THREE.Matrix4().makeTranslation(0, HELD_RISE, 0);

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
    top.rotation.y = shown.value;
  };

  return {
    id: "turntable",
    object: group,
    dragsView: true,
    restMatrix,
    heldMatrix: (out) => restMatrix(out).premultiply(ctx.tray.matrixWorld).multiply(rise),
    pickUp: () => {},
    putDown: () => {
      if (mode === "drag") mode = "coast";
    },
    accepts: () => true,
    press: (p) => {
      mode = "drag";
      goal.velocity = 0;
      pending = 0;
      lastX = p.clientX;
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
    doubleTap: () => {
      mode = "snap";
    },
    angle: () => shown.value,
    isTurning: () => mode !== "rest" || Math.abs(shown.value - goal.value) > 1e-4,
    dispose: () => {
      for (const g of geometries) g.dispose();
      stone.dispose();
      wood.dispose();
      lacquer.dispose();
      woodTexture.dispose();
    },
  };
}
