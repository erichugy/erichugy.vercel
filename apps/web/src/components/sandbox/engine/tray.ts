import * as THREE from "three";

const MAT_THICK = 0.004;
/** Half extents of the linen mat the tools lie on: along the box edge, and away from it. */
export const TRAY_HALF = { length: 0.44, depth: 0.17 };
// Tools stay clear of the turning box's corners, which sweep this radius.
const CLEARANCE = 0.835;
const HINT_SIZE = { w: 0.22, h: 0.055 };
const HINT_SPOT = { x: -0.2, z: TRAY_HALF.depth + 0.06, yaw: 0.05 };

export interface Tray {
  /** Origin on the mat's top surface; tools' rest matrices are in this space. */
  group: THREE.Group;
  /** Lays the tray beside the near-right edge of the box, or in front of it on tall views. */
  layout(portrait: boolean, boxYaw: number): void;
  /** World-space points the camera has to keep in view. */
  bounds(): THREE.Vector3[];
  dismissHint(): void;
  update(dt: number): void;
  dispose(): void;
}

export function createTray(tableY: number): Tray {
  const group = new THREE.Group();

  const weave = createLinenTexture();
  weave.repeat.set(TRAY_HALF.length * 6, TRAY_HALF.depth * 6);
  const mat = new THREE.Mesh(
    new THREE.BoxGeometry(TRAY_HALF.length * 2, MAT_THICK, TRAY_HALF.depth * 2),
    new THREE.MeshStandardMaterial({ map: weave, roughness: 0.96, metalness: 0 }),
  );
  mat.position.y = -MAT_THICK / 2;
  mat.receiveShadow = true;
  mat.castShadow = true;
  group.add(mat);

  const hintTexture = createHintTexture("pick up a tool");
  const hintMaterial = new THREE.MeshStandardMaterial({
    map: hintTexture,
    roughness: 0.95,
    transparent: true,
  });
  const hint = new THREE.Mesh(new THREE.PlaneGeometry(HINT_SIZE.w, HINT_SIZE.h), hintMaterial);
  hint.rotation.set(-Math.PI / 2, 0, HINT_SPOT.yaw, "YXZ");
  hint.position.set(HINT_SPOT.x, 0.0008 - MAT_THICK, HINT_SPOT.z);
  hint.receiveShadow = true;
  group.add(hint);
  let hintFading = false;

  const layout = (portrait: boolean, boxYaw: number) => {
    const yaw = portrait ? 0 : boxYaw;
    const d = CLEARANCE + TRAY_HALF.depth;
    group.rotation.y = yaw;
    group.position.set(Math.sin(yaw) * d, tableY + MAT_THICK, Math.cos(yaw) * d);
    group.updateMatrixWorld(true);
  };

  const bounds = () => {
    const points: THREE.Vector3[] = [];
    const { length: l, depth: d } = TRAY_HALF;
    for (const x of [-l, l]) {
      for (const z of [-d, d + 0.1]) {
        for (const y of [0, 0.1]) points.push(new THREE.Vector3(x, y, z).applyMatrix4(group.matrixWorld));
      }
    }
    return points;
  };

  const update = (dt: number) => {
    if (!hintFading || !hint.visible) return;
    hintMaterial.opacity = Math.max(0, hintMaterial.opacity - dt / 0.9);
    if (hintMaterial.opacity === 0) hint.visible = false;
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
    layout,
    bounds,
    dismissHint: () => {
      hintFading = true;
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
      const v = 80 + thread * 14 + (rand() - 0.5) * 6 + (over ? 3 : -3);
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
