import type * as THREE from "three";

import type { CarveShape } from "../sand/carve";
import type { HeightField } from "../sand/heightField";
import type { PointerInfo } from "../stage/picker";

/** Something round standing in the sand, such as a tree's mound, that a tool keeps clear of. */
export interface Obstacle {
  x: number;
  z: number;
  radius: number;
}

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
  /** How far the tool's body reaches ahead of the edge; whatever it pushes rides against this. */
  front: number;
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
  /** How far its body reaches ahead of that edge; what it pushes rides against this. */
  readonly front: number;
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
  obstacles?: readonly Obstacle[];
  kick(x: number, z: number, dirX: number, dirZ: number, volume: number, speed: number): number;
}


/**
 * A tool lying in the tray. The toolkit owns which tool is held and animates
 * each one between its tray spot and the hand; the tool owns what it does
 * while held.
 */
export interface Tool {
  readonly id: string;
  /** Positioned by the toolkit through `matrix`, straight under the scene. */
  readonly object: THREE.Object3D;
  /** Worked only by grabbing the tool itself; between strokes it rests where it was let go. */
  readonly grabs: boolean;
  /** Where it lies in the tray, in tray space (origin on the tray's top surface). */
  restMatrix(out: THREE.Matrix4): void;
  /** Where it is while held, in world space. */
  heldMatrix(out: THREE.Matrix4): void;
  /** Box-space `heading` to hold it at; by default it is carried at its own. */
  pickUp(p: PointerInfo, heading?: number): void;
  putDown(): void;
  /** Whether a press at `p` works the tool; otherwise the press puts it down. */
  accepts(p: PointerInfo): boolean;
  press(p: PointerInfo): void;
  move(p: PointerInfo): void;
  release(): void;
  update(dt: number): void;
  dispose(): void;
}
