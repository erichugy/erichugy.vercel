import * as THREE from "three";

import type { GroundFn, Implement, Teeth } from "./types";
import { createWoodTexture } from "../lib/wood";
import type { CarveShape } from "../sand/carve";

const TINE_COUNT = 5;
export const TINE_SPACING = 0.032;
export const GROOVE_AMPLITUDE = 0.0029;
const HEAD_HALF_WIDTH = (TINE_COUNT / 2) * TINE_SPACING;

const HEAD_LENGTH = HEAD_HALF_WIDTH * 2 + 0.02;
const HEAD_THICK = 0.03;
const HEAD_HEIGHT = 0.034;
const TINE_LENGTH = 0.03;
const TINE_WIDTH = 0.011;
const TINE_TAPER = 0.72;
const HANDLE_RADIUS = 0.0085;
const HANDLE_LENGTH = 0.44;
const HANDLE_ANGLE = (50 * Math.PI) / 180;
const HANDLE_SOCKET = 0.012;
const TINE_SINK = 0.0055;
const JOINT_Y = TINE_LENGTH + HEAD_HEIGHT;
const MAX_PITCH = HANDLE_ANGLE + 0.4;
const HANDLE_SAMPLES = 56;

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

const SHAPE: CarveShape = {
  halfWidth: HEAD_HALF_WIDTH,
  edge: 0.007,
  profile: (level, u) => level - GROOVE_AMPLITUDE * Math.cos((u / TINE_SPACING) * Math.PI * 2),
  bermShare: 0.32,
  sideShare: 0.1,
  sideSigma: 0.005,
  kickShare: 0.05,
};

// Only the tapered tine tips reach the sand; what lies between them slips through.
const TEETH: Teeth = {
  centres: Array.from({ length: TINE_COUNT }, (_, i) => (i - (TINE_COUNT - 1) / 2) * TINE_SPACING),
  halfWidth: (TINE_WIDTH * TINE_TAPER) / 2,
};

/** Pitch is a rotation of the whole rigid rake about its tine tips; 0 is tines vertical. */
interface RakePose {
  x: number;
  z: number;
  heading: number;
  lift: number;
  pitch: number;
}

/** Where the rake lies in the tray: tine tips at (x, z), handle along `heading`. */
interface RakeRest {
  x: number;
  z: number;
  heading: number;
}

export interface Rake extends Implement {
  /** How far the handle of a rake laid down reaches from its tine tips. */
  readonly reach: number;
  /** Box-space transform of the rake laid down with its tine tips at (x, z) and its handle along `heading`. */
  lieMatrix(at: { x: number; z: number; heading: number }, groundAt: GroundFn, out: THREE.Matrix4): THREE.Matrix4;
}

export function createRake(rest: RakeRest): Rake {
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
  group.matrixAutoUpdate = false;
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

  const handleClearance = (pose: RakePose, groundAt: GroundFn) => {
    const { x, z, heading, pitch } = pose;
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

  /** The pitch at which a rake laid down comes to rest on its tines and handle. */
  const restPitch = (pose: RakePose, groundAt: GroundFn) => {
    if (handleClearance({ ...pose, pitch: MAX_PITCH }, groundAt) >= 0) return MAX_PITCH;
    let lo = 0;
    let hi = MAX_PITCH;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (handleClearance({ ...pose, pitch: mid }, groundAt) >= 0) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  const position = new THREE.Vector3();
  const rotation = new THREE.Euler(0, 0, 0, "YXZ");
  const quaternion = new THREE.Quaternion();
  const unit = new THREE.Vector3(1, 1, 1);
  const poseMatrix = (pose: RakePose, groundAt: GroundFn, out: THREE.Matrix4) => {
    const y = headBase(pose.x, pose.z, pose.heading, pose.pitch, groundAt) + pose.lift;
    position.set(pose.x, y, pose.z);
    quaternion.setFromEuler(rotation.set(pose.pitch, pose.heading, 0, "YXZ"));
    return out.compose(position, quaternion, unit);
  };

  const trayGround: GroundFn = () => 0;
  const restPose: RakePose = { ...rest, lift: 0, pitch: 0 };
  restPose.pitch = restPitch(restPose, trayGround);

  const dispose = () => {
    for (const g of geometries) g.dispose();
    material.dispose();
    texture.dispose();
  };

  return {
    object: group,
    shape: SHAPE,
    teeth: TEETH,
    footprint: { across: HEAD_HALF_WIDTH + 0.01, along: 0.016 },
    lead: 0,
    // Leaves ride a little way ahead of the tines, on the sand the head heaps up.
    front: 0.016,
    grabbed: false,
    hoverLift: 0.075,
    carryHeading: 0.55,
    restMatrix: (out) => poseMatrix(restPose, trayGround, out),
    handMatrix: (pose, groundAt, _yaw, out) => poseMatrix({ ...pose, pitch: 0 }, groundAt, out),
    reach: JOINT_Y + HANDLE_LENGTH,
    lieMatrix: (at, groundAt, out) => {
      const pose: RakePose = { ...at, lift: 0, pitch: 0 };
      pose.pitch = restPitch(pose, groundAt);
      return poseMatrix(pose, groundAt, out);
    },
    dispose,
  };
}
