import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { createSpring, smootherstep, stepAngleSpring, stepSpring, type Spring } from "./motion";

const MAT_THICK = 0.0024;
/** Half extents of the linen strip the tools lie on: across it (x) and along it (z, +z the turntable's end). */
export const TRAY_HALF = { width: 0.25, length: 0.7 };
// Tools stay clear of the turning box's corners, which sweep this radius.
const CLEARANCE = 0.835;
const GAP = 0.05;
const HINT_SIZE = { w: 0.22, h: 0.055 };
const HINT_YAW = 0.05;
const HINT_FADE = 0.9;
const LAYOUT_OMEGA = 7;

/**
 * Where the strip lies, in polar terms about the box: `around` is the angle
 * from the viewer's axis to the strip's centre, `offset` slides it along its
 * length, and `lean` turns it off the tangent. The strip runs about tangent
 * to the box, so going from one layout to the other swings it round the box
 * and never across it.
 */
interface Placement {
  around: number;
  offset: number;
  lean: number;
}

// Wide views: standing to the right of the box, top to bottom on screen.
const BESIDE = { around: Math.PI / 2, offset: 0.04 };
// Tall views: lying in front of the box, left to right.
const BELOW = { around: 0, offset: 0 };

export interface Tray {
  /** Origin on the mat's top surface; tools' rest matrices are in this space. */
  group: THREE.Group;
  /** Eases the strip to beside the box, or in front of it on tall views, as seen by a camera `distance` away at `elevation`. */
  layout(portrait: boolean, distance: number, elevation: number): void;
  /** Ends any easing at once. */
  snap(): void;
  /** World-space points the camera has to keep in view, once the strip has settled. */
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

  const around: Spring = createSpring(BESIDE.around);
  const offset: Spring = createSpring(BESIDE.offset);
  const lean: Spring = createSpring();
  let goal: Placement = { ...BESIDE, lean: 0 };

  const pose = (place: Placement, into: THREE.Object3D) => {
    const { around: a, offset: t, lean: l } = place;
    // Far enough out that the strip's inner edge clears the corners' sweep.
    const r = (CLEARANCE + GAP + TRAY_HALF.width + t * Math.sin(l)) / Math.cos(l);
    into.rotation.set(0, a - Math.PI / 2 + l, 0);
    into.position.set(
      r * Math.sin(a) - t * Math.cos(a),
      tableY + MAT_THICK,
      r * Math.cos(a) + t * Math.sin(a),
    );
  };

  const hintSpot = (below: number, out: THREE.Vector3) =>
    out.set(
      below * (TRAY_HALF.width + 0.06),
      0.0008 - MAT_THICK,
      (1 - below) * (TRAY_HALF.length + 0.07) + below * 0.3,
    );

  const settle = () => {
    pose({ around: around.value, offset: offset.value, lean: lean.value }, group);
    // The card sits below the strip's near end beside the box, and below
    // the strip in front of it, and reads upright from the viewer either way.
    hintSpot(1 - around.value / (Math.PI / 2), hint.position);
    hint.rotation.set(-Math.PI / 2, HINT_YAW - group.rotation.y, 0, "YXZ");
    group.updateMatrixWorld(true);
  };

  const layout = (portrait: boolean, distance: number, elevation: number) => {
    const place = portrait ? BELOW : BESIDE;
    // A strip off to the side recedes towards the middle of the view; turned
    // in by the angle that cancels that, it reads as upright on screen.
    // Lines across the view stay level, so the strip in front needs none.
    const x = (CLEARANCE + GAP + TRAY_HALF.width) * Math.sin(place.around);
    goal = { ...place, lean: -Math.atan((x * Math.cos(elevation)) / distance) };
  };

  const snap = () => {
    for (const [spring, value] of [
      [around, goal.around],
      [offset, goal.offset],
      [lean, goal.lean],
    ] as const) {
      spring.value = value;
      spring.velocity = 0;
    }
    settle();
  };

  const settled = new THREE.Object3D();
  const bounds = () => {
    pose(goal, settled);
    settled.updateMatrixWorld(true);
    const points: THREE.Vector3[] = [];
    const { width: w, length: l } = TRAY_HALF;
    for (const x of [-w, w]) {
      for (const z of [-l, l]) {
        for (const y of [0, 0.1]) points.push(new THREE.Vector3(x, y, z).applyMatrix4(settled.matrixWorld));
      }
    }
    const card = hintSpot(1 - goal.around / (Math.PI / 2), new THREE.Vector3()).applyMatrix4(settled.matrixWorld);
    for (const dx of [-HINT_SIZE.w / 2, HINT_SIZE.w / 2]) {
      for (const dz of [-HINT_SIZE.h / 2, HINT_SIZE.h / 2]) points.push(card.clone().add(new THREE.Vector3(dx, 0, dz)));
    }
    return points;
  };

  const update = (dt: number) => {
    stepAngleSpring(around, goal.around, LAYOUT_OMEGA, dt);
    stepSpring(offset, goal.offset, LAYOUT_OMEGA, dt);
    stepSpring(lean, goal.lean, LAYOUT_OMEGA, dt);
    settle();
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

  settle();

  return {
    group,
    layout,
    snap,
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
