import type * as THREE from "three";

/** Where the pointer is, as each tool needs it. */
export interface PointerInfo {
  clientX: number;
  /** Canvas width in CSS pixels, so drags can be measured as a share of the view. */
  width: number;
  /** The pointer ray's hit on the sand plane, in box space; null when it misses the plane. */
  local: { x: number; z: number } | null;
  /** Whether the pointer is over the box (sand or frame) rather than the table. */
  inBox: boolean;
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
