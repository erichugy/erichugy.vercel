import * as THREE from "three";

import {
  type CarveShape,
  carveStep,
  createStroke,
  type KickFn,
  releaseLoad,
  type Stroke,
} from "../carve";
import type { HeightField } from "../heightField";
import { createSpring, smootherstep, stepSpring } from "../motion";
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

/** The blades of a working edge that touch the sand, each `halfWidth` either side of a centre across the line of travel. */
export interface Teeth {
  readonly centres: readonly number[];
  readonly halfWidth: number;
}

/** A tool's working edge in the sand, travelling along `heading`. */
export interface WorkingEdge {
  x: number;
  z: number;
  heading: number;
  teeth: Teeth;
}

/** What makes a sand tool itself: its shape in the sand and how it looks in the tray and hand. */
export interface Implement {
  readonly object: THREE.Object3D;
  readonly shape: CarveShape;
  /** What of its edge touches the sand; one solid blade the width of `shape` if left out. */
  readonly teeth?: Teeth;
  /** Half extents of the footprint across and along the heading, kept inside the frame. */
  readonly footprint: { across: number; along: number };
  /** How far ahead of the hand, along the heading, the edge that works the sand sits. */
  readonly lead: number;
  /** Grabbed and dragged by its own body rather than following the pointer about. */
  readonly grabbed: boolean;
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
  /** Round things standing in the sand, such as a tree's mound, that the tool keeps clear of. */
  obstacles?: readonly { x: number; z: number; radius: number }[];
  kick(x: number, z: number, dirX: number, dirZ: number, volume: number, speed: number): number;
}

const MAX_CARVE_SPEED = 14;
const MAX_HOVER_SPEED = 16;
const HOVER_OMEGA = 60;
const LIFT_OMEGA = 18;
const LAND_OMEGA = 50;
const ALONG_OMEGA = 45;
// Distance over which the heading comes round to the way the tool travels;
// turning by distance, not time, it can only swing while the tool moves.
const TURN_LENGTH = 0.06;
// How hard the hand brakes as it catches up with the end of the pointer's path.
const BRAKE = 90;
const GROUND_OMEGA = 30;
const SOFT_EDGE = 0.012;
// Below this the tines are already in the sand, so carving can begin.
const LANDED_LIFT = 0.004;
// After landing, the stroke opens up to the pointer over this long, so the
// tool sets off from the press point rather than lurching after the pointer.
const OPEN_TIME = 0.1;
// Clicks this close round a grabbed tool still take hold of it.
const GRAB_MARGIN = 0.012;
// How far in from the wall nearest the tray a grabbed tool is first set down.
const SET_DOWN_INSET = 0.2;

interface PathPoint {
  x: number;
  z: number;
  /** Distance along the path from where the press began. */
  s: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A sand tool, with where its hand is now in box space. */
export interface SandTool extends Tool {
  readonly pose: Readonly<HandPose>;
  /** Where its working edge is in the sand, or null while it is out of the sand. */
  working(): WorkingEdge | null;
}

export function createSandTool(id: string, implement: Implement, ctx: SandContext): SandTool {
  const { field } = ctx;
  const { shape, lead, grabbed } = implement;
  const teeth = implement.teeth ?? { centres: [0], halfWidth: shape.halfWidth };
  const pose: HandPose = { x: 0, z: 0, heading: 0, lift: implement.hoverLift };
  // The heading eases after an aim that eases after the direction of
  // travel, so it swings round without a kick at either end.
  const heading = { value: 0, aim: 0, goal: 0 };
  const vel = { x: 0, z: 0 };
  // The hand chases an aim point that itself eases after the pointer, so
  // even a pointer that jumps (leaving the window and coming back elsewhere)
  // starts the tool moving gently rather than with a kick.
  const aimX = createSpring();
  const aimZ = createSpring();
  // Height off the box floor of whatever holds the tool up, eased so the tool
  // glides over the ripples of raked sand instead of chattering on them.
  const ground = createSpring();
  const scratch = new THREE.Matrix4();
  const groundY = () => {
    implement.handMatrix(pose, ctx.groundAt, ctx.box.rotation.y, scratch);
    return scratch.elements[13] - pose.lift;
  };
  // Lift eases through a second spring too, so the tool sets off downwards
  // or upwards gently instead of with a jolt.
  const liftAim = createSpring(implement.hoverLift);
  const lift = createSpring(implement.hoverLift);
  const raise = (goal: number, omega: number, dt: number) => {
    stepSpring(liftAim, goal, omega, dt);
    stepSpring(lift, liftAim.value, omega, dt);
  };
  let pointer: { x: number; z: number } | null = null;
  // Where on the tool it was grabbed, from the pointer, so a grabbed tool
  // keeps that spot under the pointer instead of jumping its middle to it.
  const grip = { x: 0, z: 0 };
  const isOver = (p: PointerInfo) => {
    if (!p.local) return false;
    const rx = p.local.x - pose.x;
    const rz = p.local.z - pose.z;
    const s = Math.sin(pose.heading);
    const c = Math.cos(pose.heading);
    const { across, along } = implement.footprint;
    return (
      Math.abs(rx * c - rz * s) <= across + GRAB_MARGIN && Math.abs(rx * s + rz * c) <= along + GRAB_MARGIN
    );
  };
  // While pressed, the tool follows the pointer's own path from the press
  // point, so the start of a fast stroke is carved too.
  let path: PathPoint[] | null = null;
  let seg = 0;
  const along = createSpring();
  let pressAt = 0;
  let sinceLanding = 0;
  let stroke: Stroke | null = null;
  // Let go mid-stroke, the hand lifts off but follows through to where the
  // pointer was let go, rather than cutting the corner from where it lags.
  let lifting = false;
  let speed = 0;
  const kick: KickFn = (x, z, dx, dz, volume) => ctx.kick(x, z, dx, dz, volume, speed);

  // Eases into the frame's limit rather than stopping dead on it, so a tool
  // pushed against a wall slides along it without a kink in its path.
  const soften = (v: number, limit: number) => {
    const knee = limit - SOFT_EDGE;
    const a = Math.abs(v);
    if (a <= knee) return v;
    return Math.sign(v) * (knee + SOFT_EDGE * (1 - Math.exp(-(a - knee) / SOFT_EDGE)));
  };

  // The footprint's reach along each wall's normal for the way it faces
  // now, so a tool square to a wall can work the sand right up against it.
  const half = ctx.inner / 2 - 0.001;
  const clamp = (x: number, z: number) => {
    const { across, along } = implement.footprint;
    const s = Math.abs(Math.sin(heading.value));
    const c = Math.abs(Math.cos(heading.value));
    const at = {
      x: soften(x, half - (along * s + across * c)),
      z: soften(z, half - (along * c + across * s)),
    };
    // Kept clear of anything standing in the sand by its widest reach, so it
    // slides round it whichever way it faces.
    for (const o of ctx.obstacles ?? []) {
      const dx = at.x - o.x;
      const dz = at.z - o.z;
      const d = Math.hypot(dx, dz);
      const clear = o.radius + across;
      if (d >= clear) continue;
      at.x = d > 1e-6 ? o.x + (dx / d) * clear : o.x + clear;
      at.z = d > 1e-6 ? o.z + (dz / d) * clear : o.z;
    }
    return at;
  };

  // Slope of the path arriving at point i, per unit of distance along it.
  // Looking only backwards, it never changes as the pointer adds points, so
  // the curve the tool is already on never shifts under it. The press point
  // is the exception: the hand's approach to it says nothing of the stroke,
  // so the stroke sets off along its own first leg.
  const slope = (i: number) => {
    if (!path || path.length < 2) return { x: 0, z: 0 };
    const j = i <= 1 ? Math.min(2, path.length - 1) : i;
    const b = path[j];
    const a = path[j - 1];
    const ds = b.s - a.s;
    return ds > 1e-9 ? { x: (b.x - a.x) / ds, z: (b.z - a.z) / ds } : { x: 0, z: 0 };
  };

  // A smooth curve through the pointer's samples, so the tool's heading
  // turns steadily rather than in a kink at every sample.
  const pointAt = (s: number) => {
    if (!path) return { x: pose.x, z: pose.z };
    while (seg < path.length - 2 && path[seg + 1].s < s) seg++;
    const a = path[seg];
    if (seg + 1 >= path.length) return { x: a.x, z: a.z };
    const b = path[seg + 1];
    const l = b.s - a.s;
    const u = l > 1e-9 ? Math.min(1, Math.max(0, (s - a.s) / l)) : 1;
    const ta = slope(seg);
    const tb = slope(seg + 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    return {
      x: h00 * a.x + h10 * l * ta.x + h01 * b.x + h11 * l * tb.x,
      z: h00 * a.z + h10 * l * ta.z + h01 * b.z + h11 * l * tb.z,
    };
  };

  // Points are eased inside the frame as they come, so the distance along
  // the path is the distance the tool itself travels.
  const extend = (px: number, pz: number) => {
    if (!path || lifting) return;
    const { x, z } = clamp(px, pz);
    const last = path[path.length - 1];
    const d = Math.hypot(x - last.x, z - last.z);
    if (d < 0.002) return;
    path.push({ x, z, s: last.s + d });
    // Points the tool has passed are dropped so a long stroke stays cheap;
    // one stays, as the slope into the current one needs it.
    if (seg > 64) {
      path.splice(0, seg - 1);
      seg = 1;
    }
  };

  const aim = (p: PointerInfo) => {
    if (!p.local) return;
    pointer = { x: p.local.x + grip.x, z: p.local.z + grip.z };
    extend(pointer.x, pointer.z);
  };

  const release = () => {
    const landed = stroke !== null;
    if (stroke) {
      const dx = Math.sin(pose.heading);
      const dz = Math.cos(pose.heading);
      releaseLoad(field, stroke, shape, pose.x + dx * lead, pose.z + dz * lead, dx, dz);
      stroke = null;
    }
    // Let go before landing, the hand is still gliding as it hovers, so it
    // simply goes back to hovering.
    if (path && !lifting && !landed) path = null;
    if (path) lifting = true;
  };

  const drop = () => {
    release();
    path = null;
    lifting = false;
  };

  // The sand is worked at the tool's leading edge rather than under the hand,
  // so a tool pushed up to a wall works the sand right up against it.
  const carve = (fromX: number, fromZ: number, fromHeading: number) => {
    if (!stroke) return;
    const turn = Math.atan2(Math.sin(pose.heading - fromHeading), Math.cos(pose.heading - fromHeading));
    const travel = Math.hypot(pose.x - fromX, pose.z - fromZ);
    const steps = Math.ceil(
      Math.max(travel, Math.abs(turn) * (shape.halfWidth + lead)) / (0.6 * field.cell),
    );
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const h = fromHeading + turn * t;
      const dx = Math.sin(h);
      const dz = Math.cos(h);
      carveStep(
        field,
        stroke,
        shape,
        ctx.sandLevel,
        fromX + (pose.x - fromX) * t + dx * lead,
        fromZ + (pose.z - fromZ) * t + dz * lead,
        dx,
        dz,
        kick,
      );
    }
  };

  // Set down, the whole blade presses flat the sand under it, from its
  // trailing edge up to the leading one.
  const settle = () => {
    if (!stroke || lead <= 0) return;
    const dx = Math.sin(pose.heading);
    const dz = Math.cos(pose.heading);
    const steps = Math.ceil((2 * lead) / (0.6 * field.cell));
    for (let s = 0; s <= steps; s++) {
      const a = -lead + (2 * lead * s) / steps;
      carveStep(field, stroke, shape, ctx.sandLevel, pose.x + dx * a, pose.z + dz * a, dx, dz, kick);
    }
  };

  // The hand's own glide after a point, the same whether it hovers after the
  // pointer or comes down to where it was pressed.
  const glide = (dt: number, goal: { x: number; z: number }) => {
    let ex = goal.x - aimX.value;
    let ez = goal.z - aimZ.value;
    const reach = (2 * MAX_HOVER_SPEED) / HOVER_OMEGA;
    const e = Math.hypot(ex, ez);
    if (e > reach) {
      ex *= reach / e;
      ez *= reach / e;
    }
    stepSpring(aimX, aimX.value + ex, HOVER_OMEGA, dt);
    stepSpring(aimZ, aimZ.value + ez, HOVER_OMEGA, dt);
    const sx = { value: pose.x, velocity: vel.x };
    const sz = { value: pose.z, velocity: vel.z };
    stepSpring(sx, aimX.value, HOVER_OMEGA, dt);
    stepSpring(sz, aimZ.value, HOVER_OMEGA, dt);
    pose.x = sx.value;
    pose.z = sz.value;
  };

  // Comes down on the press point, staying up while still gliding to it so
  // it does not drag through the sand on the way there.
  const land = (dt: number) => {
    if (!path) return;
    const at = path[1];
    glide(dt, at);
    const toGo = Math.hypot(at.x - pose.x, at.z - pose.z);
    raise(implement.hoverLift * Math.min(1, toGo / 0.06), LAND_OMEGA, dt);
    if (lift.value >= LANDED_LIFT || toGo > 0.001) return;
    stroke = createStroke(field, shape, pose.x, pose.z);
    settle();
    sinceLanding = 0;
    along.value = pressAt;
    const leg = slope(1);
    along.velocity = Math.max(0, vel.x * leg.x + vel.z * leg.z);
  };

  const followPath = (dt: number) => {
    if (!path) return;
    if (lifting) raise(implement.hoverLift, LIFT_OMEGA, dt);
    if (stroke) sinceLanding += dt;
    const end = path[path.length - 1].s;
    const open = lifting ? 1 : smootherstep(sinceLanding / OPEN_TIME);
    const goal = pressAt + (end - pressAt) * open;
    // The pull is capped so the tool never outruns what it can carve.
    const reach = (2 * MAX_CARVE_SPEED) / ALONG_OMEGA;
    const from = along.value;
    stepSpring(along, along.value + Math.max(-reach, Math.min(reach, goal - along.value)), ALONG_OMEGA, dt);
    // Braking in time to stop on the pointer, never past it: running past
    // and back would swing the heading round and carve a hook.
    const cap = Math.sqrt(2 * BRAKE * Math.max(0, goal - from));
    // A soft limit, so the hand eases into braking rather than snapping to it.
    along.velocity = cap > 1e-6 ? cap * Math.tanh(Math.max(0, along.velocity) / cap) : 0;
    along.value = Math.min(along.value, from + along.velocity * dt, end);
    const at = pointAt(along.value);
    pose.x = at.x;
    pose.z = at.z;
    if (lifting && end - along.value < 1e-4) drop();
  };

  const update = (dt: number) => {
    if (!pointer || dt <= 0) return;
    const fromX = pose.x;
    const fromZ = pose.z;
    const fromHeading = heading.value;
    if (path && !stroke && !lifting) land(dt);
    else if (path) {
      followPath(dt);
      // Kept just ahead of the hand, where it would have to be to pull the
      // hand along at its current speed, so letting go hands over smoothly.
      const vx = (pose.x - fromX) / dt;
      const vz = (pose.z - fromZ) / dt;
      Object.assign(aimX, { value: pose.x + (2 * vx) / HOVER_OMEGA, velocity: vx });
      Object.assign(aimZ, { value: pose.z + (2 * vz) / HOVER_OMEGA, velocity: vz });
    } else {
      raise(implement.hoverLift, LIFT_OMEGA, dt);
      // A grabbed tool rests where it was let go until it is grabbed again.
      if (!grabbed) glide(dt, clamp(pointer.x, pointer.z));
    }
    const mx = pose.x - fromX;
    const mz = pose.z - fromZ;
    const move = Math.hypot(mx, mz);
    vel.x = mx / dt;
    vel.z = mz / dt;
    speed = move / dt;
    // The heading follows the stroke, and once the stroke ends it settles
    // rather than stopping dead mid-swing.
    if ((stroke || lifting) && move > 1e-5) heading.goal = Math.atan2(mx, mz);
    // Stepped in short lengths, so a long frame turns it the same as many short ones.
    const steps = Math.min(32, Math.ceil(move / (0.1 * TURN_LENGTH)));
    const k = 1 - Math.exp(-move / steps / TURN_LENGTH);
    for (let i = 0; i < steps; i++) {
      heading.aim += wrap(heading.goal - heading.aim) * k;
      heading.value += wrap(heading.aim - heading.value) * k;
    }
    pose.heading = heading.value;
    pose.lift = lift.value;
    carve(fromX, fromZ, fromHeading);
    stepSpring(ground, groundY(), GROUND_OMEGA, dt);
  };

  return {
    id,
    pose,
    working: () => {
      if (!stroke) return null;
      return {
        x: pose.x + Math.sin(pose.heading) * lead,
        z: pose.z + Math.cos(pose.heading) * lead,
        heading: pose.heading,
        teeth,
      };
    },
    object: implement.object,
    grabs: grabbed,
    restMatrix: (out) => implement.restMatrix(out),
    heldMatrix: (out) => {
      implement.handMatrix(pose, ctx.groundAt, ctx.box.rotation.y, out);
      out.elements[13] = ground.value + pose.lift;
      out.premultiply(ctx.box.matrixWorld);
    },
    pickUp: (p, at) => {
      drop();
      const carried = at ?? implement.carryHeading - ctx.box.rotation.y;
      Object.assign(heading, { value: carried, aim: carried, goal: carried });
      for (const spring of [lift, liftAim]) Object.assign(spring, { value: implement.hoverLift, velocity: 0 });
      grip.x = 0;
      grip.z = 0;
      pointer = p.local ? { ...p.local } : { x: 0, z: 0 };
      // Picked up from the tray beside the box, a grabbed tool is set down a
      // little way in from the nearest wall, clear of it to grab.
      const inset = grabbed ? Math.max(0, 1 - SET_DOWN_INSET / Math.max(Math.hypot(pointer.x, pointer.z), 1e-6)) : 1;
      const start = clamp(pointer.x * inset, pointer.z * inset);
      Object.assign(pose, start, { heading: heading.value, lift: lift.value });
      vel.x = 0;
      vel.z = 0;
      Object.assign(aimX, { value: pose.x, velocity: 0 });
      Object.assign(aimZ, { value: pose.z, velocity: 0 });
      Object.assign(ground, { value: groundY(), velocity: 0 });
    },
    putDown: drop,
    accepts: (p) => (grabbed ? isOver(p) : p.inBox),
    press: (p) => {
      drop();
      grip.x = grabbed && p.local ? pose.x - p.local.x : 0;
      grip.z = grabbed && p.local ? pose.z - p.local.z : 0;
      if (p.local) pointer = { x: p.local.x + grip.x, z: p.local.z + grip.z };
      if (!pointer) return;
      const target = clamp(pointer.x, pointer.z);
      const d = Math.hypot(target.x - pose.x, target.z - pose.z);
      path = [
        { x: pose.x, z: pose.z, s: 0 },
        { x: target.x, z: target.z, s: d },
      ];
      seg = 0;
      pressAt = d;
      along.value = 0;
      along.velocity = 0;
    },
    move: aim,
    release,
    update,
    dispose: () => implement.dispose(),
  };
}
