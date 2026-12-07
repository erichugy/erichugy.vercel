import * as THREE from "three";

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

  let angle = 0;
  let velocity = 0;
  let dragging = false;
  let pending = 0;
  let lastX = 0;
  let snapping = false;

  const restMatrix = (out: THREE.Matrix4) => out.makeTranslation(rest.x, 0, rest.z);
  const rise = new THREE.Matrix4().makeTranslation(0, HELD_RISE, 0);

  const update = (dt: number) => {
    if (dragging) {
      // Smoothed so the release keeps the drag's recent speed, not one frame's.
      const instant = pending / Math.max(dt, 1e-4);
      velocity += (instant - velocity) * (1 - Math.exp(-dt * 14));
      pending = 0;
    } else {
      angle += velocity * dt;
      velocity *= Math.exp(-dt * FRICTION);
      const home = Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
      if (Math.abs(velocity) < 0.12 && Math.abs(angle - home) < SNAP_WINDOW) snapping = true;
      if (snapping) {
        velocity = 0;
        const rate = ctx.reducedMotion() ? 40 : 4.5;
        angle += (home - angle) * (1 - Math.exp(-dt * rate));
        if (Math.abs(home - angle) < 1e-4) {
          angle = home;
          snapping = false;
        }
      } else if (Math.abs(velocity) < 1e-3) {
        velocity = 0;
      }
    }
    top.rotation.y = angle;
  };

  return {
    id: "turntable",
    object: group,
    dragsView: true,
    restMatrix,
    heldMatrix: (out) => restMatrix(out).premultiply(ctx.tray.matrixWorld).multiply(rise),
    pickUp: () => {},
    putDown: () => {
      dragging = false;
    },
    accepts: () => true,
    press: (p) => {
      dragging = true;
      snapping = false;
      velocity = 0;
      pending = 0;
      lastX = p.clientX;
    },
    move: (p) => {
      if (!dragging) return;
      const delta = ((p.clientX - lastX) / Math.max(p.width, 1)) * TURN_PER_WIDTH;
      lastX = p.clientX;
      angle += delta;
      pending += delta;
    },
    release: () => {
      dragging = false;
      if (ctx.reducedMotion()) velocity = 0;
    },
    update,
    doubleTap: () => {
      dragging = false;
      snapping = true;
    },
    angle: () => angle,
    isTurning: () => dragging || snapping || velocity !== 0,
    dispose: () => {
      for (const g of geometries) g.dispose();
      stone.dispose();
      wood.dispose();
      lacquer.dispose();
      woodTexture.dispose();
    },
  };
}
