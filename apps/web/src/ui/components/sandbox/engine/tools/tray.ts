import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { smootherstep } from "../lib/motion";
import { TURNTABLE_RADIUS } from "../stage/turntable";

const MAT_THICK = 0.0024;
/** Half extents of the linen strip the tools lie on: across it (x) and along it (z, +z the board's end). */
export const TRAY_HALF = { width: 0.25, length: 0.7 };
// The strip lies clear of the turning disk under the box.
const CLEARANCE = TURNTABLE_RADIUS;
const GAP = 0.07;
const HINT_SIZE = { w: 0.22, h: 0.055 };
const HINT_YAW = 0.05;
const HINT_FADE = 0.9;

export interface Tray {
  /** Origin on the mat's top surface; tools' rest matrices are in this space. */
  group: THREE.Group;
  /** World-space points the camera has to keep in view. */
  bounds(): THREE.Vector3[];
  dismissHint(): void;
  update(dt: number): void;
  dispose(): void;
}

export function createTray(tableY: number): Tray {
  const group = new THREE.Group();

  const weave = createLinenTexture();
  weave.repeat.set(TRAY_HALF.width * 6, TRAY_HALF.length * 6);
  const mat = new THREE.Mesh(
    new RoundedBoxGeometry(TRAY_HALF.width * 2, MAT_THICK, TRAY_HALF.length * 2, 2, MAT_THICK / 2),
    new THREE.MeshStandardMaterial({ map: weave, roughness: 0.97, metalness: 0 }),
  );
  mat.position.y = -MAT_THICK / 2;
  // A cloth this thin casts no shadow worth the hard dark line it would draw.
  mat.receiveShadow = true;
  group.add(mat);

  const hintTexture = createHintTexture("pick up a tool");
  const hintMaterial = new THREE.MeshStandardMaterial({
    map: hintTexture,
    roughness: 0.95,
    transparent: true,
  });
  const hint = new THREE.Mesh(new THREE.PlaneGeometry(HINT_SIZE.w, HINT_SIZE.h), hintMaterial);
  hint.receiveShadow = true;
  group.add(hint);
  let hintAge = -1;

  // The strip lies in front of the box, across the view, so its edges run
  // level on screen and its tools point back at the viewer.
  group.rotation.y = -Math.PI / 2;
  group.position.set(0, tableY + MAT_THICK, CLEARANCE + GAP + TRAY_HALF.width);
  // The card lies on the strip by its near edge, in the gap between the
  // board and the stick, upright to the viewer.
  hint.position.set(TRAY_HALF.width - 0.07, 0.0008, 0.235);
  hint.rotation.set(-Math.PI / 2, HINT_YAW - group.rotation.y, 0, "YXZ");
  group.updateMatrixWorld(true);

  const bounds = () => {
    const points: THREE.Vector3[] = [];
    const { width: w, length: l } = TRAY_HALF;
    for (const x of [-w, w]) {
      for (const z of [-l, l]) {
        for (const y of [0, 0.1]) points.push(new THREE.Vector3(x, y, z).applyMatrix4(group.matrixWorld));
      }
    }
    for (const dx of [-HINT_SIZE.w / 2, HINT_SIZE.w / 2]) {
      for (const dz of [-HINT_SIZE.h / 2, HINT_SIZE.h / 2]) {
        points.push(hint.position.clone().add(new THREE.Vector3(dz, 0, -dx)).applyMatrix4(group.matrixWorld));
      }
    }
    return points;
  };

  const update = (dt: number) => {
    if (hintAge < 0 || !hint.visible) return;
    hintAge += dt;
    hintMaterial.opacity = 1 - smootherstep(hintAge / HINT_FADE);
    if (hintAge >= HINT_FADE) hint.visible = false;
  };

  const dispose = () => {
    mat.geometry.dispose();
    (mat.material as THREE.Material).dispose();
    weave.dispose();
    hint.geometry.dispose();
    hintMaterial.dispose();
    hintTexture.dispose();
  };

  return {
    group,
    bounds,
    dismissHint: () => {
      if (hintAge < 0) hintAge = 0;
    },
    update,
    dispose,
  };
}

function createLinenTexture() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const image = ctx.createImageData(size, size);
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const warp = Array.from({ length: size }, () => rand() - 0.5);
  const weft = Array.from({ length: size }, () => rand() - 0.5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const over = (x + y) % 2 === 0;
      const thread = over ? warp[x] : weft[y];
      const v = 98 + thread * 12 + (rand() - 0.5) * 6 + (over ? 3 : -3);
      const i = (y * size + x) * 4;
      image.data[i] = v + 2;
      image.data[i + 1] = v;
      image.data[i + 2] = v - 3;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function createHintTexture(text: string) {
  const w = 880;
  const h = Math.round((w * HINT_SIZE.h) / HINT_SIZE.w);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.fillStyle = "#f3eee3";
  ctx.fillRect(0, 0, w, h);
  let seed = 3;
  for (let i = 0; i < 900; i++) {
    seed = (seed * 16807) % 2147483647;
    const x = (seed / 2147483647) * w;
    seed = (seed * 16807) % 2147483647;
    const y = (seed / 2147483647) * h;
    ctx.fillStyle = `rgba(120, 100, 70, ${0.04 + (i % 5) * 0.012})`;
    ctx.fillRect(x, y, 2 + (i % 7), 1);
  }
  ctx.fillStyle = "#3b3631";
  ctx.font = `italic ${Math.round(h * 0.5)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h * 0.54);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
