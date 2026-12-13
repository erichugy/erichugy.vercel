import type * as THREE from "three";

import type { Picker } from "./picker";
import type { Turntable } from "./turntable";
import type { Garden } from "../objects/garden";
import type { SandContext } from "../tools/types";

/** What every variant is built on: the box on its turntable, with the sand and the garden's objects in it. */
export interface Stage {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  box: THREE.Object3D;
  picker: Picker;
  turntable: Turntable;
  sand: SandContext;
  garden: Garden;
  /** Height of the table the turntable stands on. */
  tableY: number;
  /** Half the box's inner width. */
  half: number;
  reducedMotion(): boolean;
  /** Takes the visitor to another page of the site. */
  navigate(href: string): void;
}

/** How a variant lets the visitor play with the box. */
export interface Controls {
  /** Runs the tools' own work, such as carving; before the box turns. */
  update(dt: number): void;
  /**
   * Places what the variant shows, after the box has turned and the camera
   * has moved. `sway` is how far the camera has swayed from its steady pose
   * with the pointer, for anything meant to stay still on screen.
   */
  place(dt: number, sway: THREE.Matrix4): void;
  /** World points beyond the box and its disk that the camera has to keep in view, as they lie at rest. */
  bounds(): THREE.Vector3[];
  /**
   * Hands the box over to another page's controls: stops answering the
   * pointer, starts its way out, and says where the things it shares with
   * the next page are, so they can carry on from there. Until `gone`, it is
   * still placed each frame.
   */
  leave(): Handover;
  gone(): boolean;
  dispose(): void;
}

/** What one page's controls pass to the next: where shared things are, in world space, by name. */
export type Handover = ReadonlyMap<string, THREE.Matrix4>;

/** Builds a page's controls, carrying on from `arrival` when another page handed over to it. */
export type CreateControls = (stage: Stage, arrival: Handover | null) => Controls;
