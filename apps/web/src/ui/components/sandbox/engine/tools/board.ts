import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import type { GroundFn, Implement } from "./types";
import { createWoodTexture } from "../lib/wood";
import type { CarveShape } from "../sand/carve";

const BLADE_WIDTH = 0.18;
const BLADE_DEPTH = 0.07;
const BLADE_THICK = 0.012;
const GRIP_LENGTH = 0.11;
const GRIP_HEIGHT = 0.028;
const POST_HEIGHT = 0.016;
const SINK = 0.0015;

const SHAPE: CarveShape = {
  halfWidth: BLADE_WIDTH / 2 - 0.002,
  edge: 0.012,
  profile: (level) => level,
  // Banked up hard against the blade's face, not a finger's width in front of it.
  bermAhead: 1.4,
  bermShare: 0.4,
  sideShare: 0.12,
  sideSigma: 0.006,
  kickShare: 0.03,
};

/** A plasterer's float in pale hinoki: a flat blade with a grip on two posts. */
export function createBoard(rest: { x: number; z: number; heading: number }): Implement {
  const bladeTexture = createWoodTexture(
    {
      early: [226, 206, 170],
      late: [204, 178, 138],
      pore: [168, 140, 104],
      ringsPerUnit: 34,
      ringContrast: 0.35,
      seed: 2207,
    },
    512,
    128,
  );
  const gripTexture = createWoodTexture(
    {
      early: [128, 92, 62],
      late: [100, 70, 46],
      pore: [70, 48, 32],
      ringsPerUnit: 40,
      ringContrast: 0.3,
      seed: 811,
    },
    256,
    64,
  );
  const bladeMaterial = new THREE.MeshStandardMaterial({ map: bladeTexture, roughness: 0.66 });
  const gripMaterial = new THREE.MeshStandardMaterial({ map: gripTexture, roughness: 0.5 });

  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const geometries: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const blade = new RoundedBoxGeometry(BLADE_WIDTH, BLADE_THICK, BLADE_DEPTH, 2, 0.004);
  blade.translate(0, BLADE_THICK / 2, 0);
  add(blade, bladeMaterial);

  const post = new THREE.CylinderGeometry(0.0075, 0.009, POST_HEIGHT, 16);
  post.translate(0, BLADE_THICK + POST_HEIGHT / 2, 0);
  geometries.push(post);
  for (const s of [-1, 1]) {
    const mesh = new THREE.Mesh(post, gripMaterial);
    mesh.castShadow = true;
    mesh.position.x = s * (GRIP_LENGTH / 2 - 0.012);
    group.add(mesh);
  }
  const grip = new RoundedBoxGeometry(GRIP_LENGTH, GRIP_HEIGHT * 0.7, 0.026, 3, 0.009);
  grip.translate(0, BLADE_THICK + POST_HEIGHT + (GRIP_HEIGHT * 0.7) / 2 - 0.002, 0);
  add(grip, gripMaterial);

  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const unit = new THREE.Vector3(1, 1, 1);

  const restQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rest.heading);

  const handMatrix: Implement["handMatrix"] = (pose, groundAt: GroundFn, _yaw, out) => {
    const sx = Math.cos(pose.heading) * (BLADE_WIDTH / 2);
    const sz = -Math.sin(pose.heading) * (BLADE_WIDTH / 2);
    const ground = Math.max(
      groundAt(pose.x, pose.z),
      groundAt(pose.x + sx, pose.z + sz),
      groundAt(pose.x - sx, pose.z - sz),
    );
    position.set(pose.x, ground - SINK + pose.lift, pose.z);
    // Held off the sand, the leading edge tips up a touch, the way a hand
    // carries a float before setting it down.
    const tilt = -Math.min(pose.lift / 0.04, 1) * 0.16;
    quaternion.setFromEuler(euler.set(tilt, pose.heading, 0, "YXZ"));
    return out.compose(position, quaternion, unit);
  };

  return {
    object: group,
    shape: SHAPE,
    footprint: { across: BLADE_WIDTH / 2 + 0.002, along: BLADE_DEPTH / 2 + 0.002 },
    // The blade's face, less the round of its bottom edge.
    lead: BLADE_DEPTH / 2 - 0.001,
    front: 0.001,
    // Held, it follows the pointer like the rake and stick, a little off
    // the sand with its leading edge tipped up, and is pressed down to work.
    grabbed: false,
    hoverLift: 0.03,
    carryHeading: 0.2,
    restMatrix: (out) => out.compose(position.set(rest.x, 0, rest.z), restQuat, unit),
    handMatrix,
    dispose: () => {
      for (const g of geometries) g.dispose();
      bladeMaterial.dispose();
      gripMaterial.dispose();
      bladeTexture.dispose();
      gripTexture.dispose();
    },
  };
}
