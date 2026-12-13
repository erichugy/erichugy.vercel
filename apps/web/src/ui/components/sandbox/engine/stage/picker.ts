import * as THREE from "three";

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

interface PickerOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  box: THREE.Object3D;
  /**
   * Height of the sand's mean surface in box space. The pointer is aimed at
   * this flat level rather than at the raked sand itself, whose ripples
   * would make the aim point wobble under a steady hand.
   */
  sandLevel: number;
  /** Half the box's outer width, frame included. */
  outer: number;
  /** The disk under the box: its top's height in box space, and its radius. */
  disk: { level: number; radius: number };
}

/** Turns a pointer position into what lies under it. */
export interface Picker {
  /** Cast from the last `aim`, for picking scene objects directly. */
  readonly raycaster: THREE.Raycaster;
  aim(clientX: number, clientY: number): PointerInfo;
  /** On the disk, beyond the box standing in its middle. */
  onDisk(p: PointerInfo): boolean;
  /**
   * Whether the last `aim` falls on `object` or any of its children, or
   * within a few pixels of it, so thin parts such as a handle are easy to hit.
   */
  hits(object: THREE.Object3D): boolean;
}

// How near, in CSS pixels, the pointer must come to an object to pick it.
const PICK_SLOP = 7;
const SLOP_RAYS = 8;

export function createPicker(opts: PickerOptions): Picker {
  const { canvas, camera, box } = opts;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const near = new THREE.Vector2();
  // Size of a CSS pixel in normalised device coordinates, from the last `aim`.
  const pixel = new THREE.Vector2();
  const inverse = new THREE.Matrix4();
  const ray = new THREE.Ray();

  // Where the ray meets the level `y` in box space.
  const meet = (y: number) => {
    inverse.copy(box.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    if (ray.direction.y > -1e-4) return null;
    const t = (y - ray.origin.y) / ray.direction.y;
    return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
  };
  const inBox = (x: number, z: number) => Math.abs(x) <= opts.outer && Math.abs(z) <= opts.outer;

  return {
    raycaster,
    aim: (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      pixel.set(2 / Math.max(rect.width, 1), 2 / Math.max(rect.height, 1));
      raycaster.setFromCamera(ndc, camera);
      const local = meet(opts.sandLevel);
      return { clientX, width: rect.width, local, inBox: local !== null && inBox(local.x, local.z) };
    },
    onDisk: (p) => {
      if (p.inBox) return false;
      const at = meet(opts.disk.level);
      return at !== null && !inBox(at.x, at.z) && Math.hypot(at.x, at.z) <= opts.disk.radius;
    },
    hits: (object) => {
      if (raycaster.intersectObject(object, true).length > 0) return true;
      let hit = false;
      for (let i = 0; i < SLOP_RAYS && !hit; i++) {
        const a = (i / SLOP_RAYS) * Math.PI * 2;
        near.set(ndc.x + Math.cos(a) * PICK_SLOP * pixel.x, ndc.y + Math.sin(a) * PICK_SLOP * pixel.y);
        raycaster.setFromCamera(near, camera);
        hit = raycaster.intersectObject(object, true).length > 0;
      }
      raycaster.setFromCamera(ndc, camera);
      return hit;
    },
  };
}
