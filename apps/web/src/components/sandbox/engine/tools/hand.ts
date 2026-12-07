import type * as THREE from "three";

import {
  type CarveShape,
  carveStep,
  createStroke,
  type KickFn,
  releaseLoad,
  type Stroke,
} from "../carve";
import type { HeightField } from "../heightField";
import type { PointerInfo, Tool } from "./types";

/** Height of whatever would hold a tool up at (x, z): sand, the frame top, or the table. */
export type GroundFn = (x: number, z: number) => number;

/** A held sand tool in box space; `heading` is the direction it last worked the sand in. */
export interface HandPose {
  x: number;
  z: number;
  heading: number;
  lift: number;
}

/** What makes a sand tool itself: its shape in the sand and how it looks in the tray and hand. */
export interface Implement {
  readonly object: THREE.Object3D;
  readonly shape: CarveShape;
  /** Half extents of the footprint across and along the heading, kept inside the frame. */
  readonly footprint: { across: number; along: number };
  readonly hoverLift: number;
  /** World heading the tool is carried at when first picked up. */
  readonly carryHeading: number;
  restMatrix(out: THREE.Matrix4): void;
  /** Box-space transform for `pose`; `yaw` is the box's world yaw. */
  handMatrix(pose: HandPose, groundAt: GroundFn, yaw: number, out: THREE.Matrix4): void;
  dispose(): void;
}

export interface SandContext {
  field: HeightField;
  box: THREE.Object3D;
  inner: number;
  sandLevel: number;
  groundAt: GroundFn;
  kick(x: number, z: number, dirX: number, dirZ: number, volume: number, speed: number): number;
}

const MAX_CARVE_SPEED = 1.6;
const MAX_HOVER_SPEED = 3.2;
const MAX_LOWER_SPEED = 2.4;

export function createSandTool(id: string, implement: Implement, ctx: SandContext): Tool {
  const { field } = ctx;
  const { shape } = implement;
  const pose: HandPose = { x: 0, z: 0, heading: 0, lift: implement.hoverLift };
  let target: { x: number; z: number } | null = null;
  let phase: "hover" | "lowering" | "carving" = "hover";
  let stroke: Stroke | null = null;
  let settling = false;
  let speed = 0;
  const kick: KickFn = (x, z, dx, dz, volume) => ctx.kick(x, z, dx, dz, volume, speed);

  const clamp = (x: number, z: number, heading: number) => {
    const dx = Math.abs(Math.sin(heading));
    const dz = Math.abs(Math.cos(heading));
    const { across, along } = implement.footprint;
    const margin = ctx.inner / 2 - 0.008;
    const ex = margin - (dz * across + dx * along);
    const ez = margin - (dx * across + dz * along);
    return { x: Math.max(-ex, Math.min(ex, x)), z: Math.max(-ez, Math.min(ez, z)) };
  };

  const aim = (p: PointerInfo) => {
    if (p.local) target = { x: p.local.x, z: p.local.z };
  };

  const release = () => {
    if (stroke) {
      releaseLoad(field, stroke, shape, pose.x, pose.z, Math.sin(pose.heading), Math.cos(pose.heading));
      stroke = null;
    }
    phase = "hover";
  };

  const carve = (dt: number, ease: (rate: number) => number) => {
    if (!target || !stroke) return;
    const wantX = pose.x + (target.x - pose.x) * ease(14);
    const wantZ = pose.z + (target.z - pose.z) * ease(14);
    let mx = wantX - pose.x;
    let mz = wantZ - pose.z;
    let move = Math.hypot(mx, mz);
    const maxMove = MAX_CARVE_SPEED * dt;
    if (move > maxMove) {
      mx *= maxMove / move;
      mz *= maxMove / move;
      move = maxMove;
    }
    speed = move / Math.max(dt, 1e-4);
    let heading = pose.heading;
    if (move > 1e-5) {
      const desired = Math.atan2(mx, mz);
      const delta = Math.atan2(Math.sin(desired - heading), Math.cos(desired - heading));
      heading += delta * Math.min(1, ease(9) * Math.min(1, move / (0.6 * field.cell)));
    }
    const turn = Math.atan2(Math.sin(heading - pose.heading), Math.cos(heading - pose.heading));
    const goal = clamp(pose.x + mx, pose.z + mz, heading);
    const travel = Math.hypot(goal.x - pose.x, goal.z - pose.z);
    const steps = Math.ceil(
      Math.max(travel / (0.6 * field.cell), (Math.abs(turn) * shape.halfWidth) / (0.6 * field.cell)),
    );
    const sx = pose.x;
    const sz = pose.z;
    const sh = pose.heading;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const h = sh + turn * t;
      carveStep(
        field,
        stroke,
        shape,
        ctx.sandLevel,
        sx + (goal.x - sx) * t,
        sz + (goal.z - sz) * t,
        Math.sin(h),
        Math.cos(h),
        kick,
      );
    }
    pose.x = goal.x;
    pose.z = goal.z;
    pose.heading = sh + turn;
  };

  const update = (dt: number) => {
    if (!target) return;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    if (phase === "carving") {
      carve(dt, ease);
      return;
    }
    const goal = clamp(target.x, target.z, pose.heading);
    const dist = Math.hypot(goal.x - pose.x, goal.z - pose.z);
    let step: number;
    if (phase === "hover") {
      pose.lift += (implement.hoverLift - pose.lift) * ease(10);
      step = Math.min(dist * ease(18), MAX_HOVER_SPEED * dt);
    } else {
      // Lowering: glide to the press point first, then set down, so a touch
      // that lands away from the tool does not drag a furrow to it. Once over
      // it, keep settling even if the pointer has already moved on.
      if (dist < 0.03) settling = true;
      pose.lift += ((settling ? 0 : implement.hoverLift) - pose.lift) * ease(settling ? 18 : 9);
      step = Math.min(dist, MAX_LOWER_SPEED * dt);
      if (settling && pose.lift < 0.0015) {
        pose.lift = 0;
        phase = "carving";
        stroke = createStroke(field, shape, pose.x, pose.z);
      }
    }
    if (dist > 1e-5) {
      pose.x += ((goal.x - pose.x) / dist) * step;
      pose.z += ((goal.z - pose.z) / dist) * step;
    }
  };

  return {
    id,
    object: implement.object,
    dragsView: false,
    restMatrix: (out) => implement.restMatrix(out),
    heldMatrix: (out) => {
      implement.handMatrix(pose, ctx.groundAt, ctx.box.rotation.y, out);
      out.premultiply(ctx.box.matrixWorld);
    },
    pickUp: (p) => {
      release();
      pose.heading = implement.carryHeading - ctx.box.rotation.y;
      pose.lift = implement.hoverLift;
      target = p.local ? { ...p.local } : { x: 0, z: 0 };
      const start = clamp(target.x, target.z, pose.heading);
      pose.x = start.x;
      pose.z = start.z;
    },
    putDown: release,
    accepts: (p) => p.inBox,
    press: (p) => {
      aim(p);
      phase = "lowering";
      settling = false;
    },
    move: aim,
    release,
    update,
    dispose: () => implement.dispose(),
  };
}
