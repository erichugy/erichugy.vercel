import * as THREE from "three";

import { HEAD_HALF_WIDTH, TINE_COUNT, TINE_SPACING } from "./raking";
import { createWoodTexture } from "./wood";

const HEAD_LENGTH = HEAD_HALF_WIDTH * 2 + 0.02;
const HEAD_THICK = 0.03;
const HEAD_HEIGHT = 0.034;
const TINE_LENGTH = 0.03;
const TINE_WIDTH = 0.011;
const TINE_TAPER = 0.72;
const HANDLE_RADIUS = 0.0085;
const HANDLE_LENGTH = 0.56;
const HANDLE_ANGLE = (50 * Math.PI) / 180;
const HANDLE_SOCKET = 0.012;
const TINE_SINK = 0.0055;
const JOINT_Y = TINE_LENGTH + HEAD_HEIGHT;
const MAX_PITCH = HANDLE_ANGLE + 0.4;
const HANDLE_SAMPLES = 56;

/** Upper bound on how far the handle reaches along the heading when laid down. */
export const HANDLE_REACH = HANDLE_LENGTH + JOINT_Y;
/** How far the head can tip forward of the tines once laid down. */
export const HEAD_REST_REACH = JOINT_Y + HEAD_THICK / 2;

// The head's side silhouette (y, z) about the tine tips; the lowest of these
// decides how high a tilted head has to sit to stay out of the sand.
const HEAD_PROFILE: readonly [number, number][] = [
  [0, (TINE_WIDTH * TINE_TAPER) / 2],
  [0, (-TINE_WIDTH * TINE_TAPER) / 2],
  [TINE_LENGTH, HEAD_THICK / 2],
  [TINE_LENGTH, -HEAD_THICK / 2],
  [JOINT_Y, HEAD_THICK / 2],
  [JOINT_Y, -HEAD_THICK / 2],
];

/** Pitch is a rotation of the whole rigid rake about its tine tips; 0 is tines vertical. */
export interface RakePose {
  x: number;
  z: number;
  heading: number;
  lift: number;
  pitch: number;
}

/** Height of whatever would hold the rake up at (x, z): sand, the frame top, or the table. */
export type GroundFn = (x: number, z: number) => number;

export interface Rake {
  group: THREE.Group;
  /** The pitch at which a rake laid down at (x, z, heading) comes to rest on its tines and handle. */
  restPitch(x: number, z: number, heading: number, groundAt: GroundFn): number;
  apply(pose: RakePose, groundAt: GroundFn): void;
  dispose(): void;
}

export function createRake(): Rake {
  const texture = createWoodTexture(
    {
      early: [212, 186, 146],
      late: [178, 148, 108],
      pore: [140, 112, 80],
      ringsPerUnit: 26,
      ringContrast: 0.45,
      seed: 4411,
    },
    512,
    256,
  );
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.6,
    metalness: 0,
  });

  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  const geometries: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry) => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // The group origin sits at the tine tips so tipping the rake over pivots on
  // them, the way a real rake falls.
  const bar = new THREE.BoxGeometry(HEAD_LENGTH, HEAD_HEIGHT, HEAD_THICK);
  bar.translate(0, TINE_LENGTH + HEAD_HEIGHT / 2, 0);
  add(bar);

  const tine = new THREE.BoxGeometry(TINE_WIDTH, TINE_LENGTH, TINE_WIDTH);
  const tinePos = tine.getAttribute("position");
  for (let i = 0; i < tinePos.count; i++) {
    if (tinePos.getY(i) < 0) {
      tinePos.setX(i, tinePos.getX(i) * TINE_TAPER);
      tinePos.setZ(i, tinePos.getZ(i) * TINE_TAPER);
    }
  }
  tine.computeVertexNormals();
  tine.translate(0, TINE_LENGTH / 2, 0);
  for (let i = 0; i < TINE_COUNT; i++) {
    add(tine).position.x = (i - (TINE_COUNT - 1) / 2) * TINE_SPACING;
  }

  const handleSpan = HANDLE_LENGTH + HANDLE_SOCKET;
  const handle = new THREE.CylinderGeometry(HANDLE_RADIUS * 0.9, HANDLE_RADIUS, handleSpan, 16);
  handle.translate(0, handleSpan / 2 - HANDLE_SOCKET, 0);
  handle.rotateX(Math.PI / 2 - HANDLE_ANGLE);
  handle.translate(0, JOINT_Y, 0);
  add(handle);

  const headBase = (x: number, z: number, heading: number, pitch: number, groundAt: GroundFn) => {
    const sideX = Math.cos(heading);
    const sideZ = -Math.sin(heading);
    let ground = groundAt(x, z);
    for (const s of [-1, 1]) {
      ground = Math.max(
        ground,
        groundAt(x + sideX * s * HEAD_HALF_WIDTH, z + sideZ * s * HEAD_HALF_WIDTH),
      );
    }
    const cos = Math.cos(pitch);
    const sin = Math.sin(pitch);
    let lowest = Infinity;
    for (const [py, pz] of HEAD_PROFILE) lowest = Math.min(lowest, py * cos - pz * sin);
    return ground - TINE_SINK - lowest;
  };

  const handleClearance = (
    x: number,
    z: number,
    heading: number,
    pitch: number,
    groundAt: GroundFn,
  ) => {
    const baseY = headBase(x, z, heading, pitch, groundAt);
    const dirX = Math.sin(heading);
    const dirZ = Math.cos(heading);
    const cos = Math.cos(pitch);
    const sin = Math.sin(pitch);
    const slope = HANDLE_ANGLE - pitch;
    const underside = HANDLE_RADIUS / Math.max(Math.cos(slope), 0.3);
    let clearance = Infinity;
    for (let i = 1; i <= HANDLE_SAMPLES; i++) {
      const s = (i / HANDLE_SAMPLES) * HANDLE_LENGTH;
      const ly = JOINT_Y + s * Math.sin(HANDLE_ANGLE);
      const lz = s * Math.cos(HANDLE_ANGLE);
      const along = ly * sin + lz * cos;
      const y = baseY + ly * cos - lz * sin;
      clearance = Math.min(clearance, y - underside - groundAt(x + dirX * along, z + dirZ * along));
    }
    return clearance;
  };

  const restPitch: Rake["restPitch"] = (x, z, heading, groundAt) => {
    if (handleClearance(x, z, heading, MAX_PITCH, groundAt) >= 0) return MAX_PITCH;
    let lo = 0;
    let hi = MAX_PITCH;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (handleClearance(x, z, heading, mid, groundAt) >= 0) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  const apply: Rake["apply"] = (pose, groundAt) => {
    const y = headBase(pose.x, pose.z, pose.heading, pose.pitch, groundAt) + pose.lift;
    group.position.set(pose.x, y, pose.z);
    group.rotation.set(pose.pitch, pose.heading, 0);
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    material.dispose();
    texture.dispose();
  };

  return { group, restPitch, apply, dispose };
}
