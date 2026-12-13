import type * as THREE from "three";

import type { CreateObject, GardenObject, ObjectContext } from "./types";
import type { Obstacle, WorkingEdge } from "../tools/types";

/** Every object in the box, run together. */
export interface Garden {
  /** Footprints of the objects that have one; fixed once the garden is planted. */
  readonly obstacles: readonly Obstacle[];
  sweep(edge: WorkingEdge): void;
  setDay(day: number): void;
  update(dt: number): void;
  bounds(): THREE.Vector3[];
  dispose(): void;
}

export function createGarden(ctx: ObjectContext, plant: readonly CreateObject[]): Garden {
  const objects: GardenObject[] = plant.map((create) => create(ctx));
  const obstacles = objects.flatMap((object) => (object.obstacle ? [object.obstacle] : []));

  return {
    obstacles,
    sweep: (edge) => {
      for (const object of objects) object.sweep?.(edge);
    },
    setDay: (day) => {
      for (const object of objects) object.setDay?.(day);
    },
    update: (dt) => {
      for (const object of objects) object.update?.(dt);
    },
    bounds: () => objects.flatMap((object) => object.bounds?.() ?? []),
    dispose: () => {
      for (const object of objects) object.dispose();
    },
  };
}
