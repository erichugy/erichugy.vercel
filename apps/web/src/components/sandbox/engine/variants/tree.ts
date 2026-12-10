import type * as THREE from "three";

import { createMaple } from "../maple";
import { mapleOn } from "../season";
import type { Stage } from "./types";
import type { SandTool } from "../tools/hand";

/** The maple in the middle of the box, regrown whenever the season changes. */
export interface GardenTree {
  /** The mound round its foot, which tools keep out of; the same in every season. */
  readonly obstacle: { x: number; z: number; radius: number };
  /** Lets each tool working the sand push fallen leaves along ahead of it. */
  sweep(tools: readonly SandTool[]): void;
  /** Box-space points round the top of the crown, to keep in frame. */
  crown(): THREE.Vector3[];
  setDay(day: number): void;
  update(dt: number): void;
  dispose(): void;
}

export function createGardenTree(stage: Stage): GardenTree {
  const plant = (day: number) => {
    const maple = createMaple({
      state: mapleOn(day),
      groundAt: stage.sand.groundAt,
      half: stage.half,
      reducedMotion: stage.reducedMotion,
    });
    stage.box.add(maple.group);
    return maple;
  };
  let maple = plant(stage.day);

  return {
    obstacle: maple.obstacle,
    sweep: (tools) => {
      for (const tool of tools) {
        const edge = tool.working();
        if (edge) maple.sweep(edge);
      }
    },
    crown: () => maple.crown,
    // A new season grows the tree afresh; the raked sand is left as it is.
    setDay: (day) => {
      stage.box.remove(maple.group);
      maple.dispose();
      maple = plant(day);
    },
    update: (dt) => maple.update(dt),
    dispose: () => {
      stage.box.remove(maple.group);
      maple.dispose();
    },
  };
}
