import * as THREE from "three";

import { HEAD_HALF_WIDTH, TINE_COUNT, TINE_SPACING } from "./raking";
import { createWoodTexture } from "./wood";

const HEAD_LENGTH = HEAD_HALF_WIDTH * 2 + 0.016;
const HEAD_THICK = 0.024;
const HEAD_HEIGHT = 0.03;
const TINE_LENGTH = 0.026;
const TINE_RADIUS = 0.0048;
const HANDLE_RADIUS = 0.0088;
const HANDLE_LENGTH = 0.72;
const WORK_PITCH = (32 * Math.PI) / 180;
export const TINE_SINK = 0.0055;

export interface RakePose {
  x: number;
  z: number;
  heading: number;
  lift: number;
  lay: number;
}

export interface Rake {
  group: THREE.Group;
  /** Places the rake; `sandAt` samples the surface, `wallTop` is the frame's top height. */
  apply(pose: RakePose, sandAt: (x: number, z: number) => number, inner: number, wallTop: number): void;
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
  const head = new THREE.Group();
  const handlePivot = new THREE.Group();
  group.add(head, handlePivot);

  const geometries: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, parent: THREE.Object3D) => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const bar = new THREE.BoxGeometry(HEAD_LENGTH, HEAD_HEIGHT, HEAD_THICK);
  add(bar, head);
  const tine = new THREE.CylinderGeometry(TINE_RADIUS, TINE_RADIUS * 0.7, TINE_LENGTH, 10);
  for (let i = 0; i < TINE_COUNT; i++) {
    const mesh = add(tine, head);
    mesh.position.set((i - (TINE_COUNT - 1) / 2) * TINE_SPACING, -(HEAD_HEIGHT + TINE_LENGTH) / 2, 0);
  }
  const handle = new THREE.CylinderGeometry(HANDLE_RADIUS * 0.9, HANDLE_RADIUS, HANDLE_LENGTH, 14);
  handle.rotateX(Math.PI / 2);
  handle.translate(0, 0, HANDLE_LENGTH / 2);
  add(handle, handlePivot);

  const tmp = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);

  const apply: Rake["apply"] = (pose, sandAt, inner, wallTop) => {
    const dirX = Math.sin(pose.heading);
    const dirZ = Math.cos(pose.heading);
    const sideX = dirZ;
    const sideZ = -dirX;
    const lay = pose.lay * pose.lay * (3 - 2 * pose.lay);
    const alpha = lay * (Math.PI / 2);

    let ground = sandAt(pose.x, pose.z);
    for (const s of [-1, 1]) {
      ground = Math.max(
        ground,
        sandAt(pose.x + sideX * s * HEAD_HALF_WIDTH, pose.z + sideZ * s * HEAD_HALF_WIDTH),
      );
    }
    const workCenter = ground - TINE_SINK + TINE_LENGTH + HEAD_HEIGHT / 2;
    const restCenter = ground + HEAD_THICK / 2;
    const centerY = workCenter + (restCenter - workCenter) * lay + pose.lift;

    group.position.set(pose.x, 0, pose.z);
    group.rotation.set(0, pose.heading, 0);
    head.position.set(0, centerY, 0);
    head.rotation.set(alpha, 0, 0);

    tmp.set(0, HEAD_HEIGHT / 2, 0).applyAxisAngle(xAxis, alpha);
    const attachY = centerY + tmp.y;
    const attachFwd = tmp.z;
    handlePivot.position.set(0, attachY, attachFwd);

    const ax = pose.x + dirX * attachFwd;
    const az = pose.z + dirZ * attachFwd;
    const half = inner / 2;
    const tx = dirX > 1e-4 ? (half - ax) / dirX : dirX < -1e-4 ? (-half - ax) / dirX : Infinity;
    const tz = dirZ > 1e-4 ? (half - az) / dirZ : dirZ < -1e-4 ? (-half - az) / dirZ : Infinity;
    const toWall = Math.max(Math.min(tx, tz), 0.002);

    const clearY = wallTop + HANDLE_RADIUS + 0.002 - attachY;
    const clearPitch = toWall < HANDLE_LENGTH ? Math.atan2(clearY, toWall) : -Infinity;
    const endX = ax + dirX * HANDLE_LENGTH;
    const endZ = az + dirZ * HANDLE_LENGTH;
    const endGround =
      Math.abs(endX) < half && Math.abs(endZ) < half ? sandAt(endX, endZ) : wallTop;
    const restPitch = Math.asin(
      Math.min(Math.max((endGround + HANDLE_RADIUS - attachY) / HANDLE_LENGTH, -0.2), 0.9),
    );
    const basePitch = WORK_PITCH + (restPitch - WORK_PITCH) * lay;
    const pitch = Math.min(Math.max(basePitch, clearPitch), 1.25);
    handlePivot.rotation.set(-pitch, 0, 0);
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    material.dispose();
    texture.dispose();
  };

  return { group, apply, dispose };
}
