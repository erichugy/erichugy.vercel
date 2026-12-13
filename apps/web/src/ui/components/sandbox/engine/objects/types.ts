import type * as THREE from "three";

import type { GroundFn, Obstacle, WorkingEdge } from "../tools/types";

/** What an object needs to know about the box it is placed in. */
export interface ObjectContext {
  /** The box's own space: an object adds its model here. */
  box: THREE.Object3D;
  groundAt: GroundFn;
  /** Half the box's inner width. */
  half: number;
  /** Day of the year the garden shows, 0 to 365. */
  day: number;
  reducedMotion(): boolean;
}

/**
 * Anything standing or lying in the sand: a tree, a rock, a lantern. Only
 * `dispose` is required; an object takes part in whatever else it fills in.
 */
export interface GardenObject {
  /** Its footprint, which the tools working the sand keep clear of. */
  readonly obstacle?: Obstacle;
  /** Called with each tool's working edge as it passes through the sand, to push loose bits along. */
  sweep?(edge: WorkingEdge): void;
  /** Shows the object as on another day of the year, 0 to 365. */
  setDay?(day: number): void;
  update?(dt: number): void;
  /** Box-space points the camera has to keep in view. */
  bounds?(): THREE.Vector3[];
  /** Takes its model out of the box and frees what it holds. */
  dispose(): void;
}

export type CreateObject = (ctx: ObjectContext) => GardenObject;
