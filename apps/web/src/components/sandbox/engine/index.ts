import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { createFrame } from "./frame";
import { createHeightField, rakeParallelLines } from "./heightField";
import { createFlyingSand } from "./particles";
import { createRake, HANDLE_REACH, HEAD_REST_REACH, type RakePose } from "./rake";
import {
  carveStep,
  createStroke,
  GROOVE_AMPLITUDE,
  HEAD_HALF_WIDTH,
  releaseLoad,
  type Stroke,
  TINE_SPACING,
} from "./raking";
import { createHeightTexture, createRestingGrains, createSandSurface } from "./sand";

export interface SandboxOptions {
  maxPixelRatio?: number;
}

export interface Sandbox {
  resize(width: number, height: number): void;
  dispose(): void;
}

const GRID = 384;
const INNER = 1;
const SAND_LEVEL = 0.03;
const FRAME = { inner: INNER, boardWidth: 0.08, bottom: -0.02, top: 0.066, bevel: 0.012 };
// A hair off 45° so the near corner reads as slightly turned, not mechanical.
const BOX_YAW = Math.PI / 4 - 0.05;
const CAMERA_ELEVATION = (40 * Math.PI) / 180;
const CAMERA_FOV = 28;
const FILL = 0.74;
const PARALLAX = (3 * Math.PI) / 180;
const LIFT_HEIGHT = 0.075;
const MAX_HEAD_SPEED = 1.6;

export function createSandbox(canvas: HTMLCanvasElement, opts: SandboxOptions = {}): Sandbox {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  const maxRatio = opts.maxPixelRatio ?? 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTexture = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  scene.environment = envTexture;
  scene.environmentIntensity = 0.22;

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.05, 20);

  const sun = new THREE.DirectionalLight(0xfff3e4, 2.8);
  sun.position.set(-1.7, 1.75, -1.25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -1.3;
  sun.shadow.camera.right = 1.3;
  sun.shadow.camera.top = 1.3;
  sun.shadow.camera.bottom = -1.3;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 5;
  sun.shadow.radius = 7;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.002;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xf6f1e8, 0xd8cdbb, 0.35));

  const box = new THREE.Group();
  box.rotation.y = BOX_YAW;
  scene.add(box);

  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.ShadowMaterial({ color: 0x3a2c1e, opacity: 0.2 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = FRAME.bottom;
  table.receiveShadow = true;
  scene.add(table);

  const contactTexture = createContactShadowTexture();
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({
      map: contactTexture,
      color: 0x2a1f15,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = FRAME.bottom + 0.0005;
  contact.renderOrder = -1;
  box.add(contact);

  const frame = createFrame(FRAME);
  box.add(frame.group);

  const field = createHeightField(GRID, INNER);
  rakeParallelLines(field, SAND_LEVEL, GROOVE_AMPLITUDE, TINE_SPACING);
  const heightTexture = createHeightTexture(field);
  const sand = createSandSurface(field, heightTexture);
  box.add(sand.mesh);
  const grains = createRestingGrains(field, heightTexture, 36000);
  box.add(grains.mesh);
  const flying = createFlyingSand(field, 2500);
  box.add(flying.mesh);

  const rake = createRake();
  box.add(rake.group);
  const groundAt = (x: number, z: number) => {
    const half = INNER / 2;
    if (Math.abs(x) <= half && Math.abs(z) <= half) return field.sample(x, z);
    if (Math.abs(x) <= half + FRAME.boardWidth && Math.abs(z) <= half + FRAME.boardWidth) {
      return FRAME.top;
    }
    return FRAME.bottom;
  };
  const pose: RakePose = { x: -0.2, z: 0.25, heading: 2.13, lift: 0, pitch: 0 };
  pose.pitch = rake.restPitch(pose.x, pose.z, pose.heading, groundAt);

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedQuery.matches;
  const onReducedChange = () => {
    reducedMotion = reducedQuery.matches;
  };
  reducedQuery.addEventListener("change", onReducedChange);

  // --- Camera framing -----------------------------------------------------
  let viewW = 1;
  let viewH = 1;
  const target = new THREE.Vector3();
  let distance = 3;
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  const boundsCorners: THREE.Vector3[] = [];
  const outer = INNER / 2 + FRAME.boardWidth;
  for (const x of [-outer, outer])
    for (const z of [-outer, outer])
      for (const y of [FRAME.bottom, FRAME.top]) boundsCorners.push(new THREE.Vector3(x, y, z));

  const placeCamera = (az: number, el: number) => {
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * distance,
      target.y + Math.sin(el) * distance,
      target.z + Math.cos(az) * Math.cos(el) * distance,
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  const fitCamera = () => {
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();
    box.updateMatrixWorld();
    target.set(0, 0, 0);
    distance = 3;
    const p = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const short = Math.min(viewW, viewH);
    for (let iter = 0; iter < 8; iter++) {
      placeCamera(0, CAMERA_ELEVATION);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of boundsCorners) {
        p.copy(c).applyMatrix4(box.matrixWorld).project(camera);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      const halfH = Math.tan((CAMERA_FOV * Math.PI) / 360) * distance;
      const halfW = halfH * camera.aspect;
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(right, ((minX + maxX) / 2) * halfW);
      target.addScaledVector(up, ((minY + maxY) / 2) * halfH);
      const widthPx = ((maxX - minX) / 2) * viewW;
      const heightPx = ((maxY - minY) / 2) * viewH;
      const scale = Math.max(
        Math.max(widthPx, heightPx) / (FILL * short),
        widthPx / (0.92 * viewW),
        heightPx / (0.88 * viewH),
      );
      distance *= scale;
    }
  };

  // --- Interaction --------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const inverseBox = new THREE.Matrix4();
  const localRay = new THREE.Ray();
  let pointerId: number | null = null;
  let pointerTarget: { x: number; z: number } | null = null;
  let phase: "rest" | "approach" | "raking" | "release" = "rest";
  let stroke: Stroke | null = null;

  const pointerToSand = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    inverseBox.copy(box.matrixWorld).invert();
    localRay.copy(raycaster.ray).applyMatrix4(inverseBox);
    if (localRay.direction.y > -1e-4) return null;
    let y = SAND_LEVEL;
    let x = 0;
    let z = 0;
    for (let i = 0; i < 3; i++) {
      const t = (y - localRay.origin.y) / localRay.direction.y;
      x = localRay.origin.x + localRay.direction.x * t;
      z = localRay.origin.z + localRay.direction.z * t;
      const lim = INNER / 2;
      y = field.sample(Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z)));
    }
    return { x, z };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (pointerId !== null || !e.isPrimary) return;
    const hit = pointerToSand(e.clientX, e.clientY);
    if (!hit) return;
    pointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    pointerTarget = clampHead(hit.x, hit.z, pose.heading);
    phase = "approach";
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    parallax.tx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    parallax.ty = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    if (e.pointerId !== pointerId) return;
    const hit = pointerToSand(e.clientX, e.clientY);
    if (hit) pointerTarget = { x: hit.x, z: hit.z };
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (stroke) {
      releaseLoad(field, stroke, pose.x, pose.z, Math.sin(pose.heading), Math.cos(pose.heading));
      stroke = null;
    }
    phase = "release";
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);

  // Keeps both head ends and the bar inside the frame for the given heading;
  // `reach` is how far the head extends ahead of the tines, which grows once
  // the rake is tipped over towards its handle.
  const clampHead = (x: number, z: number, heading: number, reach = 0.014) => {
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    const margin = INNER / 2 - 0.008;
    const across = HEAD_HALF_WIDTH + 0.01;
    const depth = (reach + 0.014) / 2;
    const shift = (reach - 0.014) / 2;
    const ex = Math.abs(dz) * across + Math.abs(dx) * depth;
    const ez = Math.abs(dx) * across + Math.abs(dz) * depth;
    const cx = dx * shift;
    const cz = dz * shift;
    return {
      x: Math.max(-margin + ex, Math.min(margin - ex, x + cx)) - cx,
      z: Math.max(-margin + ez, Math.min(margin - ez, z + cz)) - cz,
    };
  };

  let headSpeed = 0;
  const kick = (x: number, z: number, dirX: number, dirZ: number, volume: number) =>
    reducedMotion ? 0 : flying.kick(x, z, dirX, dirZ, volume, headSpeed);

  const advanceRake = (dt: number) => {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    if (phase === "approach" && pointerTarget) {
      const goal = clampHead(pointerTarget.x, pointerTarget.z, pose.heading);
      const dist = Math.hypot(goal.x - pose.x, goal.z - pose.z);
      pose.pitch += (0 - pose.pitch) * ease(10);
      const lifted = pose.pitch < 0.3 ? LIFT_HEIGHT : pose.lift;
      const near = dist < 0.012 && pose.pitch < 0.04;
      pose.lift += ((near ? 0 : lifted) - pose.lift) * ease(near ? 16 : 9);
      if (pose.lift > LIFT_HEIGHT * 0.5 || near) {
        const step = Math.min(dist, 2.2 * dt);
        if (dist > 1e-5) {
          pose.x += ((goal.x - pose.x) / dist) * step;
          pose.z += ((goal.z - pose.z) / dist) * step;
        }
      }
      if (near && pose.lift < 0.0015) {
        pose.lift = 0;
        pose.pitch = 0;
        phase = "raking";
        stroke = createStroke(field, pose.x, pose.z);
      }
      return;
    }
    if (phase === "raking" && pointerTarget && stroke) {
      const wantX = pose.x + (pointerTarget.x - pose.x) * ease(14);
      const wantZ = pose.z + (pointerTarget.z - pose.z) * ease(14);
      let mx = wantX - pose.x;
      let mz = wantZ - pose.z;
      let move = Math.hypot(mx, mz);
      const maxMove = MAX_HEAD_SPEED * dt;
      if (move > maxMove) {
        mx *= maxMove / move;
        mz *= maxMove / move;
        move = maxMove;
      }
      headSpeed = move / Math.max(dt, 1e-4);
      let heading = pose.heading;
      if (move > 1e-5) {
        const desired = Math.atan2(mx, mz);
        let delta = desired - heading;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        heading += delta * Math.min(1, ease(9) * Math.min(1, move / (0.6 * field.cell)));
      }
      const turn = Math.atan2(Math.sin(heading - pose.heading), Math.cos(heading - pose.heading));
      const goal = clampHead(pose.x + mx, pose.z + mz, heading);
      const travel = Math.hypot(goal.x - pose.x, goal.z - pose.z);
      const steps = Math.ceil(
        Math.max(travel / (0.6 * field.cell), (Math.abs(turn) * HEAD_HALF_WIDTH) / (0.6 * field.cell)),
      );
      const sx = pose.x;
      const sz = pose.z;
      const sh = pose.heading;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const h = sh + turn * t;
        carveStep(
          field,
          stroke,
          SAND_LEVEL,
          sx + (goal.x - sx) * t,
          sz + (goal.z - sz) * t,
          Math.sin(h),
          Math.cos(h),
          kick,
        );
      }
      pose.x = goal.x;
      pose.z = goal.z;
      pose.heading = sh + turn;
      return;
    }
    if (phase === "release" || phase === "rest") {
      // A lying handle has little height to clear the frame, so swing it
      // towards the far corner, the longest run of open sand.
      let aligned = true;
      const endX = pose.x + Math.sin(pose.heading) * HANDLE_REACH;
      const endZ = pose.z + Math.cos(pose.heading) * HANDLE_REACH;
      const limit = INNER / 2 - 0.02;
      if (Math.abs(endX) > limit || Math.abs(endZ) > limit) {
        const cornerX = (pose.x > 0 ? -1 : 1) * limit;
        const cornerZ = (pose.z > 0 ? -1 : 1) * limit;
        const inward = Math.atan2(cornerX - pose.x, cornerZ - pose.z);
        const delta = Math.atan2(Math.sin(inward - pose.heading), Math.cos(inward - pose.heading));
        aligned = Math.abs(delta) < 0.01;
        pose.heading += delta * ease(4);
      }
      const clamped = clampHead(pose.x, pose.z, pose.heading, HEAD_REST_REACH);
      pose.x += (clamped.x - pose.x) * ease(8);
      pose.z += (clamped.z - pose.z) * ease(8);
      pose.lift += (0 - pose.lift) * ease(10);
      // The rest pitch shrinks at once when the handle swings onto the frame
      // top; follow it immediately rather than easing through the board.
      const rest = rake.restPitch(pose.x, pose.z, pose.heading, groundAt);
      pose.pitch = Math.min(pose.pitch + (rest - pose.pitch) * ease(5), rest);
      if (rest - pose.pitch < 0.002 && aligned) phase = "rest";
    }
  };

  // --- Loop -------------------------------------------------------------
  let raf = 0;
  let last = performance.now();

  const frameTick = (now: number) => {
    raf = requestAnimationFrame(frameTick);
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;

    advanceRake(dt);
    if (reducedMotion) {
      flying.flush();
      field.settle(1, 60);
    } else {
      flying.update(dt);
      field.settle(0.45, 2);
    }
    if (field.consumeChanged()) heightTexture.needsUpdate = true;
    rake.apply(pose, groundAt);

    const follow = reducedMotion ? 0 : 1 - Math.exp(-dt * 3);
    if (reducedMotion) {
      parallax.x = 0;
      parallax.y = 0;
    } else {
      parallax.x += (parallax.tx - parallax.x) * follow;
      parallax.y += (parallax.ty - parallax.y) * follow;
    }
    placeCamera(-parallax.x * PARALLAX, CAMERA_ELEVATION + parallax.y * PARALLAX * 0.6);
    renderer.render(scene, camera);
  };

  const resize = (width: number, height: number) => {
    viewW = Math.max(1, width);
    viewH = Math.max(1, height);
    renderer.setSize(viewW, viewH, false);
    fitCamera();
  };

  resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  raf = requestAnimationFrame(frameTick);

  const dispose = () => {
    cancelAnimationFrame(raf);
    reducedQuery.removeEventListener("change", onReducedChange);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    sand.dispose();
    grains.dispose();
    flying.dispose();
    rake.dispose();
    frame.dispose();
    heightTexture.dispose();
    contactTexture.dispose();
    contact.geometry.dispose();
    (contact.material as THREE.Material).dispose();
    table.geometry.dispose();
    (table.material as THREE.Material).dispose();
    envTexture.dispose();
    pmrem.dispose();
    renderer.dispose();
  };

  return { resize, dispose };
}

function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const image = ctx.createImageData(size, size);
  // Plane spans 1.5 units; the box footprint is ~1.15 units wide.
  const halfBox = (1.15 / 1.5) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = Math.abs(x / (size - 1) - 0.5);
      const v = Math.abs(y / (size - 1) - 0.5);
      const dx = Math.max(u - halfBox + 0.02, 0);
      const dy = Math.max(v - halfBox + 0.02, 0);
      const d = Math.hypot(dx, dy);
      const a = Math.exp(-(d * d) / 0.0012);
      const i = (y * size + x) * 4;
      image.data[i] = 255;
      image.data[i + 1] = 255;
      image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  return texture;
}
