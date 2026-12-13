import * as THREE from "three";

import type { Implement } from "./types";
import type { CarveShape } from "../sand/carve";

const LENGTH = 0.36;
const RADIUS = 0.0062;
const TIP_LENGTH = 0.026;
const NODE_RADIUS = RADIUS * 1.18;
const NODES = [0.1, 0.215, 0.33];
const GROOVE_RADIUS = 0.011;
// Steeper than the sand's angle of repose and the settling pass would slump
// the groove flat within a frame.
const GROOVE_DEPTH = 0.0042;
const FOOTPRINT_HALF_WIDTH = 0.02;
const LEAN = 0.6;
const SINK = 0.003;
// World heading of the lean: top towards the viewer's right hand.
const LEAN_HEADING = 1.1;

// A rounded groove with flat shoulders either side: the shoulders wipe the
// rake lines next to it so the stroke reads as one line. They sit raised by the
// groove's mean depth so the profile averages to `level`, which keeps the
// stroke's running level from sinking into its own groove.
const SHOULDER = (GROOVE_DEPTH * GROOVE_RADIUS) / (2 * FOOTPRINT_HALF_WIDTH);
const SHAPE: CarveShape = {
  halfWidth: FOOTPRINT_HALF_WIDTH,
  edge: 0.006,
  profile: (level, u) => {
    const a = Math.abs(u);
    const groove = a < GROOVE_RADIUS ? GROOVE_DEPTH * (0.5 + 0.5 * Math.cos((a / GROOVE_RADIUS) * Math.PI)) : 0;
    return level + SHOULDER - groove;
  },
  // Heaped right at the point, which is only a few millimetres across.
  bermAhead: 1.2,
  bermShare: 0.12,
  sideShare: 0.35,
  sideSigma: 0.004,
  kickShare: 0.04,
};

/** A dried bamboo stick, whittled to a point at one end. Its origin is the tip. */
export function createStick(rest: { x: number; z: number; heading: number }): Implement {
  const cane = new THREE.MeshStandardMaterial({ color: "#d2bd86", roughness: 0.42 });
  const node = new THREE.MeshStandardMaterial({ color: "#a98d58", roughness: 0.5 });
  const cut = new THREE.MeshStandardMaterial({ color: "#e6d6ab", roughness: 0.7 });

  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const geometries: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const tip = new THREE.CylinderGeometry(RADIUS, 0.0012, TIP_LENGTH, 14);
  add(tip, cut, TIP_LENGTH / 2);
  const shaft = new THREE.CylinderGeometry(RADIUS, RADIUS, LENGTH - TIP_LENGTH, 14);
  add(shaft, cane, TIP_LENGTH + (LENGTH - TIP_LENGTH) / 2);
  const ring = new THREE.CylinderGeometry(NODE_RADIUS, NODE_RADIUS, 0.007, 14);
  for (const y of NODES) add(ring, node, y);

  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const unit = new THREE.Vector3(1, 1, 1);

  // Lying down, the cane rests on its nodes and runs from its tip along `heading`.
  const restEuler = new THREE.Euler(-Math.PI / 2, rest.heading + Math.PI, 0, "YXZ");
  const restQuat = new THREE.Quaternion().setFromEuler(restEuler);

  return {
    object: group,
    shape: SHAPE,
    footprint: { across: FOOTPRINT_HALF_WIDTH + 0.004, along: 0.008 },
    lead: 0,
    front: RADIUS / 2,
    grabbed: false,
    hoverLift: 0.035,
    carryHeading: LEAN_HEADING,
    restMatrix: (out) => out.compose(position.set(rest.x, NODE_RADIUS, rest.z), restQuat, unit),
    handMatrix: (pose, groundAt, yaw, out) => {
      position.set(pose.x, groundAt(pose.x, pose.z) - SINK + pose.lift, pose.z);
      // The lean stays fixed in the world whichever way the groove is drawn,
      // as a hand holding a pen does.
      quaternion.setFromEuler(euler.set(LEAN, LEAN_HEADING - yaw, 0, "YXZ"));
      return out.compose(position, quaternion, unit);
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      cane.dispose();
      node.dispose();
      cut.dispose();
    },
  };
}
