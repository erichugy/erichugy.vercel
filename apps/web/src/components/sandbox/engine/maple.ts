import * as THREE from "three";

import { leafColour, type MapleState } from "./season";
import type { WorkingEdge } from "./tools/hand";

/** Height of whatever lies under (x, z) in box space. */
type GroundFn = (x: number, z: number) => number;

interface MapleOptions {
  /** How the tree looks today. */
  state: MapleState;
  groundAt: GroundFn;
  /** Half the box's inner width: fallen leaves stay inside it. */
  half: number;
  reducedMotion(): boolean;
}

/** A small Japanese maple growing from a moss mound in the middle of the box. */
export interface Maple {
  /** Box space, its foot at the centre of the box. */
  readonly group: THREE.Object3D;
  /** The mound round the trunk's foot, which a tool keeps out of. */
  readonly obstacle: { x: number; z: number; radius: number };
  /** Box-space points round the top of the crown, to keep in frame. */
  readonly crown: THREE.Vector3[];
  /** Pushes along the fallen leaves a tool's teeth catch; the rest slip between them. */
  sweep(edge: WorkingEdge): void;
  update(dt: number): void;
  dispose(): void;
}

const MOUND_RADIUS = 0.075;
const TRUNK_HEIGHT = 0.19;
const RADIAL = 10;
const LEAF_SIZE = 0.021;
/** How far a fallen leaf spreads round the point it lies at, as a share of its length. */
const LEAF_REACH = 0.4;
// Leaves per unit of a foliage pad's footprint.
const LEAF_DENSITY = 42000;
const SEED = 2207;

interface Pad {
  centre: THREE.Vector3;
  rx: number;
  ry: number;
}

const createRandom = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};


/** A palmate five-lobed leaf, a unit long, lying flat with its stem at the origin and its tip along -z. */
const createLeafGeometry = () => {
  // (degrees from the leaf's axis, distance from the stem)
  const outline: [number, number][] = [
    [-135, 0.18],
    [-112, 0.45],
    [-100, 0.58],
    [-90, 0.44],
    [-72, 0.32],
    [-58, 0.72],
    [-48, 0.86],
    [-40, 0.68],
    [-22, 0.4],
    [-8, 0.8],
    [0, 1],
    [8, 0.8],
    [22, 0.4],
    [40, 0.68],
    [48, 0.86],
    [58, 0.72],
    [72, 0.32],
    [90, 0.44],
    [100, 0.58],
    [112, 0.45],
    [135, 0.18],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (const [deg, r] of outline) {
    const a = (deg * Math.PI) / 180;
    shape.lineTo(Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5 + 0.1);
  }
  shape.lineTo(0, 0);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
};

export function createMaple(opts: MapleOptions): Maple {
  const { state } = opts;
  const random = createRandom(SEED);
  const group = new THREE.Group();
  group.position.y = opts.groundAt(0, 0) - 0.003;

  // --- Wood ---------------------------------------------------------------
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  const barkDark = new THREE.Color("#58493c");
  const barkLight = new THREE.Color("#7e7366");
  const snowWhite = new THREE.Color("#f4f3ef");
  const colour = new THREE.Color();

  /** A tapering tube along `curve`, its radius at each point along it given by `radius`. */
  const limb = (curve: THREE.Curve<THREE.Vector3>, radius: (t: number) => number, segments: number) => {
    const frames = curve.computeFrenetFrames(segments, false);
    const start = positions.length / 3;
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      curve.getPointAt(t, point);
      const r = radius(t);
      for (let j = 0; j <= RADIAL; j++) {
        const a = (j / RADIAL) * Math.PI * 2;
        normal
          .copy(frames.normals[i])
          .multiplyScalar(Math.cos(a))
          .addScaledVector(frames.binormals[i], Math.sin(a))
          .normalize();
        positions.push(point.x + normal.x * r, point.y + normal.y * r, point.z + normal.z * r);
        normals.push(normal.x, normal.y, normal.z);
        // Smooth grey-brown bark, mottled, with snow lying on what faces up.
        colour.copy(barkDark).lerp(barkLight, 0.5 + 0.5 * Math.sin(t * 17 + a * 3 + start));
        colour.lerp(snowWhite, state.snow * 0.9 * THREE.MathUtils.smoothstep(normal.y, 0.25, 0.7));
        colours.push(colour.r, colour.g, colour.b);
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const a = start + i * (RADIAL + 1) + j;
        const b = a + RADIAL + 1;
        // Wound so each face looks outward, the way its normal points.
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    // Both ends closed, so no limb is ever seen into.
    for (const [i, facing] of [
      [0, -1],
      [segments, 1],
    ] as const) {
      const centre = positions.length / 3;
      const tangent = frames.tangents[i];
      curve.getPointAt(i / segments, point);
      positions.push(point.x, point.y, point.z);
      normals.push(tangent.x * facing, tangent.y * facing, tangent.z * facing);
      colours.push(barkDark.r, barkDark.g, barkDark.b);
      const ring = start + i * (RADIAL + 1);
      for (let j = 0; j < RADIAL; j++) {
        if (facing > 0) indices.push(centre, ring + j, ring + j + 1);
        else indices.push(centre, ring + j + 1, ring + j);
      }
    }
  };

  // An informal upright trunk: a gentle S-curve, leaning a little, flaring
  // out into its roots at the foot.
  const sway = random() * Math.PI * 2;
  const trunkPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    trunkPoints.push(
      new THREE.Vector3(
        0.024 * Math.sin(u * 4.2 + sway) * u + 0.018 * u,
        u * TRUNK_HEIGHT,
        0.02 * Math.sin(u * 3.4 + sway * 0.7) * u,
      ),
    );
  }
  const trunk = new THREE.CatmullRomCurve3(trunkPoints);
  const trunkRadius = (t: number) => 0.027 * (1 - t) ** 0.85 + 0.008 * t + 0.026 * Math.exp(-t * 16);
  limb(trunk, trunkRadius, 28);

  // Surface roots spreading over the mound.
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + random() * 0.6;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const root = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.014, 0),
      dir.clone().multiplyScalar(0.03).setY(0.01),
      dir.clone().multiplyScalar(0.058).setY(0.0),
    ]);
    limb(root, (t) => 0.013 * (1 - t) + 0.003, 6);
  }

  // Branches set round the trunk at golden-angle steps, lower ones longer
  // and flatter, each ending in a pad of leaves, the way a bonsai is shaped.
  const pads: Pad[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, length: number, r0: number, depth: number) => {
    const bend = new THREE.Vector3((random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3);
    const points = [
      from.clone(),
      from.clone().addScaledVector(dir, length * 0.35).addScaledVector(bend, length * 0.3),
      from.clone().addScaledVector(dir, length * 0.7).addScaledVector(up, length * 0.06),
      from.clone().addScaledVector(dir, length).addScaledVector(up, length * 0.16),
    ];
    const curve = new THREE.CatmullRomCurve3(points);
    const radius = (t: number) => r0 * (1 - t) + 0.0016 * t;
    limb(curve, radius, depth === 2 ? 5 : 10);
    const tip = points[3];
    // Each branch forks into side branches, and those into fine twigs, so
    // the bare tree in winter is as full as a clipped bonsai's.
    if (depth < 2) {
      for (const at of depth === 0 ? [0.5, 0.78] : [0.45, 0.8]) {
        const side = (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.5);
        const subDir = dir.clone().applyAxisAngle(up, side).setY(dir.y + 0.15).normalize();
        // Never thicker than the branch where it leaves it, so it grows out of it rather than through it.
        const r = Math.min(Math.max(r0 * 0.5, 0.0022), radius(at) * 0.85);
        grow(curve.getPointAt(at), subDir, length * (0.42 + random() * 0.15), r, depth + 1);
      }
    }
    if (depth === 2) return;
    const size = depth === 0 ? length * 0.42 : length * 0.75;
    pads.push({ centre: tip.clone().setY(tip.y + 0.012), rx: Math.max(0.038, size), ry: Math.max(0.022, size * 0.5) });
  };
  const branches = 6;
  for (let k = 0; k < branches; k++) {
    const u = k / (branches - 1);
    const t = 0.5 + 0.42 * u;
    const azimuth = k * 2.4 + sway + (random() - 0.5) * 0.4;
    const elevation = 0.12 + 0.42 * u + random() * 0.08;
    const dir = new THREE.Vector3(
      Math.cos(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.sin(azimuth) * Math.cos(elevation),
    );
    grow(trunk.getPointAt(t), dir, 0.17 - 0.08 * u + random() * 0.02, trunkRadius(t) * 0.62, 0);
  }
  const apex = trunk.getPointAt(1);
  pads.push({ centre: apex.clone().setY(apex.y + 0.02), rx: 0.06, ry: 0.035 });

  const woodGeometry = new THREE.BufferGeometry();
  woodGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  woodGeometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  woodGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  woodGeometry.setIndex(indices);
  const woodMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const wood = new THREE.Mesh(woodGeometry, woodMaterial);
  wood.castShadow = true;
  wood.receiveShadow = true;
  group.add(wood);

  // --- Moss -------------------------------------------------------------
  const mossGeometry = new THREE.SphereGeometry(MOUND_RADIUS, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  mossGeometry.scale(1, 0.28, 1);
  const mossColour = new THREE.Color("#5c6d38").lerp(new THREE.Color("#6d6a4c"), 1 - state.leaves);
  mossColour.lerp(snowWhite, state.snow * 0.75);
  const mossMaterial = new THREE.MeshStandardMaterial({ color: mossColour, roughness: 1 });
  const moss = new THREE.Mesh(mossGeometry, mossMaterial);
  moss.receiveShadow = true;
  group.add(moss);

  // --- Leaves -----------------------------------------------------------
  // Every leaf the tree grows, each with the day it falls (`hold`: it stays
  // while the season's share of leaves is above it) and how early it turns.
  interface Leaf {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    scale: number;
    hold: number;
    eagerness: number;
  }
  const leaves: Leaf[] = [];
  const outward = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const yaw = new THREE.Quaternion();
  for (const pad of pads) {
    const count = Math.round(pad.rx * pad.rx * LEAF_DENSITY);
    for (let i = 0; i < count; i++) {
      // Spread over the pad's upper surface, thinning towards its middle.
      const a = random() * Math.PI * 2;
      const tilt = Math.acos(1 - random() * 1.15);
      const depth = 0.7 + 0.3 * Math.sqrt(random());
      outward.set(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a));
      const position = new THREE.Vector3(
        pad.centre.x + outward.x * pad.rx * depth,
        pad.centre.y + outward.y * pad.ry * depth - pad.ry * 0.3,
        pad.centre.z + outward.z * pad.rx * depth,
      );
      facing
        .set(outward.x * 0.7 + (random() - 0.5) * 0.5, 1, outward.z * 0.7 + (random() - 0.5) * 0.5)
        .normalize();
      const quaternion = new THREE.Quaternion().setFromUnitVectors(up, facing);
      quaternion.multiply(yaw.setFromAxisAngle(up, random() * Math.PI * 2));
      // Leaves at the top and outside of the crown turn first.
      const reach = Math.hypot(position.x, position.z) / 0.25 + (position.y - TRUNK_HEIGHT) / 0.15;
      leaves.push({
        position,
        quaternion,
        scale: LEAF_SIZE * (0.8 + random() * 0.4),
        hold: random(),
        eagerness: 0.6 * (random() - 0.5) + 0.12 * reach,
      });
    }
  }

  const leafGeometry = createLeafGeometry();
  const time = { value: 0 };
  const leafMaterial = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
  // Each leaf flutters about its stem in a breeze of its own.
  leafMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float aPhase;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.y += sin(uTime * 2.3 + aPhase) * 0.14 * length(position.xz);",
      );
  };
  leafMaterial.customProgramCacheKey = () => "maple-leaf";

  const unit = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const onTree = leaves.filter((l) => l.hold < state.leaves);
  const crown = new THREE.InstancedMesh(leafGeometry, leafMaterial, Math.max(onTree.length, 1));
  crown.count = onTree.length;
  const phases = new Float32Array(Math.max(onTree.length, 1));
  onTree.forEach((leaf, i) => {
    matrix.compose(leaf.position, leaf.quaternion, unit.setScalar(leaf.scale * state.leafSize));
    crown.setMatrixAt(i, matrix);
    // In autumn each leaf turns at its own pace, so the crown is a mix of colours.
    const turn = state.colour > 0 ? leaf.eagerness * Math.min(1, state.colour * 3) : leaf.eagerness * 0.25;
    crown.setColorAt(i, leafColour(state.colour + turn, colour));
    phases[i] = random() * Math.PI * 2;
  });
  leafGeometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));
  crown.castShadow = true;
  crown.receiveShadow = true;
  group.add(crown);

  // Fallen leaves lie on the sand round the tree, browner than those still on it.
  const fallenLeaves = leaves.filter((l) => l.hold >= state.leaves).slice(0, Math.round(state.fallen * leaves.length));
  const fallenGeometry = createLeafGeometry();
  const fallenMaterial = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  const fallen = new THREE.InstancedMesh(fallenGeometry, fallenMaterial, Math.max(fallenLeaves.length, 1));
  fallen.count = fallenLeaves.length;
  const brown = new THREE.Color("#7a4a2a");
  const lying = fallenLeaves.map((leaf, i) => {
    const a = random() * Math.PI * 2;
    // Most under the crown, a few blown further out.
    const r = MOUND_RADIUS + 0.015 + 0.2 * Math.sqrt(random()) + (random() < 0.15 ? 0.12 * random() : 0);
    fallen.setColorAt(i, leafColour(state.colour + leaf.eagerness, colour).lerp(brown, 0.5));
    return {
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      turn: new THREE.Quaternion().setFromEuler(
        new THREE.Euler((random() - 0.5) * 0.3, random() * Math.PI * 2, (random() - 0.5) * 0.3, "YXZ"),
      ),
      scale: leaf.scale,
    };
  });
  fallen.receiveShadow = true;
  group.add(fallen);

  const obstacle = { x: 0, z: 0, radius: MOUND_RADIUS };
  const keepIn = opts.half - 0.01;
  const seat = new THREE.Vector3();
  const placeFallen = () => {
    lying.forEach((leaf, i) => {
      seat.set(leaf.x, opts.groundAt(leaf.x, leaf.z) - group.position.y + 0.0012, leaf.z);
      matrix.compose(seat, leaf.turn, unit.setScalar(leaf.scale));
      fallen.setMatrixAt(i, matrix);
    });
    fallen.instanceMatrix.needsUpdate = true;
  };
  placeFallen();

  const box = new THREE.Box3().setFromObject(group);
  const spread = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
  const crownPoints: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    crownPoints.push(new THREE.Vector3(Math.cos(a) * spread, box.max.y + group.position.y, Math.sin(a) * spread));
  }

  return {
    group,
    obstacle,
    crown: crownPoints,
    sweep: ({ x, z, heading, teeth }) => {
      const dx = Math.sin(heading);
      const dz = Math.cos(heading);
      for (const leaf of lying) {
        const rx = leaf.x - x;
        const rz = leaf.z - z;
        const along = rx * dx + rz * dz;
        if (along < -0.012 || along > 0.022) continue;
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
          // Caught square on a tooth, it is carried along just ahead of it.
          ahead = 0.024;
        }
        leaf.x = Math.max(-keepIn, Math.min(keepIn, x + dx * ahead + dz * across));
        leaf.z = Math.max(-keepIn, Math.min(keepIn, z + dz * ahead - dx * across));
      }
    },
    update: (dt) => {
      if (!opts.reducedMotion()) time.value += dt;
      // Seated on the sand afresh each frame, as raking moves it under them.
      if (lying.length > 0) placeFallen();
    },
    dispose: () => {
      woodGeometry.dispose();
      woodMaterial.dispose();
      mossGeometry.dispose();
      mossMaterial.dispose();
      leafGeometry.dispose();
      leafMaterial.dispose();
      fallenGeometry.dispose();
      fallenMaterial.dispose();
      crown.dispose();
      fallen.dispose();
    },
  };
}
