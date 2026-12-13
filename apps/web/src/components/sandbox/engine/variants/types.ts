import type * as THREE from "three";

import type { Picker } from "../picker";
import type { SandContext } from "../tools/hand";
import type { Turntable } from "../turntable";

/** What every variant is built on: the box on its turntable, with the sand in it. */
export interface Stage {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  box: THREE.Object3D;
  picker: Picker;
  turntable: Turntable;
  sand: SandContext;
  /** Height of the table the turntable stands on. */
  tableY: number;
  /** Half the box's inner width. */
  half: number;
  /** Day of the year the garden shows, 0 to 365. */
  day: number;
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
  /** Shows the garden as on another day of the year, 0 to 365. */
  setDay?(day: number): void;
  /** World points beyond the box and its disk that the camera has to keep in view, as they lie at rest. */
  bounds(): THREE.Vector3[];
  dispose(): void;
}
