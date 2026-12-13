import * as THREE from "three";

import { createLeafGeometry } from "./leaf";
import { leafColour, type MapleState } from "../../lib/season";
import type { GroundFn, WorkingEdge } from "../../tools/types";

/** How far a fallen leaf spreads round the point it lies at, as a share of its length. */
const LEAF_REACH = 0.4;

interface FallenLeavesOptions {
  /** The leaves that have come down: how big each is, and how early it turned. */
  leaves: readonly { scale: number; eagerness: number }[];
  state: MapleState;
  random(): number;
  /** Distance from the trunk the nearest leaves lie at, just clear of the mound. */
  from: number;
  groundAt: GroundFn;
  /** Height of the tree's foot, which the leaves are placed from. */
  footY: number;
  /** How far from the middle, either way, the leaves can be pushed. */
  keepIn: number;
}

/** The leaves lying on the sand round the tree, which a tool pushes along as it rakes. */
interface FallenLeaves {
  readonly mesh: THREE.InstancedMesh;
  /** Seats every leaf on the sand afresh, as raking moves it under them. */
  place(): void;
  /** Pushes along the leaves a tool's teeth catch; the rest slip between them. */
  sweep(edge: WorkingEdge): void;
  dispose(): void;
}

export function createFallenLeaves(opts: FallenLeavesOptions): FallenLeaves {
  const { leaves, state, random } = opts;
  const geometry = createLeafGeometry();
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(leaves.length, 1));
  mesh.count = leaves.length;
  mesh.receiveShadow = true;

  const colour = new THREE.Color();
  const brown = new THREE.Color("#7a4a2a");
  const lying = leaves.map((leaf, i) => {
    const a = random() * Math.PI * 2;
    // Most under the crown, a few blown further out.
    const r = opts.from + 0.2 * Math.sqrt(random()) + (random() < 0.15 ? 0.12 * random() : 0);
    mesh.setColorAt(i, leafColour(state.colour + leaf.eagerness, colour).lerp(brown, 0.5));
    return {
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      turn: new THREE.Quaternion().setFromEuler(
        new THREE.Euler((random() - 0.5) * 0.3, random() * Math.PI * 2, (random() - 0.5) * 0.3, "YXZ"),
      ),
      scale: leaf.scale,
    };
  });

  const seat = new THREE.Vector3();
  const unit = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const place = () => {
    if (lying.length === 0) return;
    lying.forEach((leaf, i) => {
      seat.set(leaf.x, opts.groundAt(leaf.x, leaf.z) - opts.footY + 0.0012, leaf.z);
      matrix.compose(seat, leaf.turn, unit.setScalar(leaf.scale));
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  place();

  return {
    mesh,
    place,
    sweep: ({ x, z, heading, teeth, front }) => {
      const dx = Math.sin(heading);
      const dz = Math.cos(heading);
      for (const leaf of lying) {
        const rx = leaf.x - x;
        const rz = leaf.z - z;
        const along = rx * dx + rz * dz;
        // Pushed, a leaf rides with its near edge against the tool's front.
        const pushed = front + leaf.scale * LEAF_REACH;
        if (along < -0.012 || along > pushed - 0.002) continue;
        let across = rx * dz - rz * dx;
        let offset = Infinity;
        for (const centre of teeth.centres) {
          if (Math.abs(across - centre) < Math.abs(offset)) offset = across - centre;
        }
        const overlap = teeth.halfWidth + leaf.scale * LEAF_REACH - Math.abs(offset);
        if (overlap <= 0) continue;
        let ahead = along;
        if (Math.abs(offset) > teeth.halfWidth) {
          // Clipped by a tooth's side, it is brushed off into the gap beside it.
          across += Math.sign(offset) * overlap;
        } else {
          // Caught square on a tooth, it is carried along against it.
          ahead = pushed;
        }
        leaf.x = Math.max(-opts.keepIn, Math.min(opts.keepIn, x + dx * ahead + dz * across));
        leaf.z = Math.max(-opts.keepIn, Math.min(opts.keepIn, z + dz * ahead - dx * across));
      }
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
