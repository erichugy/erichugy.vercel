import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { createFrame } from "./frame";
import { createHeightField, rakeParallelLines } from "./heightField";
import { createFlyingSand } from "./particles";
import { createHeightTexture, createRestingGrains, createSandSurface } from "./sand";
import { createToolkit } from "./toolkit";
import { createBoard } from "./tools/board";
import { createSandTool, type SandContext } from "./tools/hand";
import { createRake, GROOVE_AMPLITUDE, TINE_SPACING } from "./tools/rake";
import { createStick } from "./tools/stick";
import { createTurntable } from "./tools/turntable";
import { createTray } from "./tray";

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
const OUTER = INNER / 2 + FRAME.boardWidth;
// A hair off 45° so the near corner reads as slightly turned, not mechanical.
const BOX_YAW = Math.PI / 4 - 0.05;
const CAMERA_ELEVATION = (40 * Math.PI) / 180;
const CAMERA_FOV = 28;
const FILL = 0.74;
const PARALLAX = (3 * Math.PI) / 180;
// Below this aspect the tray moves from beside the box to in front of it.
const PORTRAIT = 0.85;
const PORTRAIT_FILL = 0.9;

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
  sun.shadow.camera.left = -1.7;
  sun.shadow.camera.right = 1.7;
  sun.shadow.camera.top = 1.7;
  sun.shadow.camera.bottom = -1.7;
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

  const groundAt = (x: number, z: number) => {
    const half = INNER / 2;
    if (Math.abs(x) <= half && Math.abs(z) <= half) return field.sample(x, z);
    if (Math.abs(x) <= OUTER && Math.abs(z) <= OUTER) return FRAME.top;
    return FRAME.bottom;
  };

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedQuery.matches;
  const onReducedChange = () => {
    reducedMotion = reducedQuery.matches;
  };
  reducedQuery.addEventListener("change", onReducedChange);

  // --- Tools --------------------------------------------------------------
  const tray = createTray(FRAME.bottom);
  scene.add(tray.group);
  const sandContext: SandContext = {
    field,
    box,
    inner: INNER,
    sandLevel: SAND_LEVEL,
    groundAt,
    kick: (x, z, dirX, dirZ, volume, speed) =>
      reducedMotion ? 0 : flying.kick(x, z, dirX, dirZ, volume, speed),
  };
  // Inner row, nearest the box: stick, turntable, board; the rake lies along the outer row.
  const turntable = createTurntable({ x: 0.06, z: -0.095 }, {
    tray: tray.group,
    reducedMotion: () => reducedMotion,
  });
  const tools = [
    createSandTool("rake", createRake({ x: -0.39, z: 0.065, heading: Math.PI / 2 }), sandContext),
    createSandTool("stick", createStick({ x: -0.42, z: -0.1, heading: Math.PI / 2 }), sandContext),
    turntable,
    createSandTool("board", createBoard({ x: 0.33, z: -0.095, heading: 0 }), sandContext),
  ];
  for (const tool of tools) scene.add(tool.object);
  const toolkit = createToolkit({
    canvas,
    camera,
    box,
    tray,
    tools,
    surfaceAt: (x, z) => {
      const lim = INNER / 2;
      return field.sample(Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z)));
    },
    outer: OUTER,
    reducedMotion: () => reducedMotion,
  });

  // --- Camera framing -----------------------------------------------------
  let viewW = 1;
  let viewH = 1;
  const target = new THREE.Vector3();
  let distance = 3;
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  const onPointerMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    parallax.tx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    parallax.ty = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  };
  canvas.addEventListener("pointermove", onPointerMove);
  // Framed at the home yaw: a turned box only ever sweeps inside the diamond's
  // left, right, near and far extremes.
  const homeBox = new THREE.Matrix4().makeRotationY(BOX_YAW);
  const boxCorners: THREE.Vector3[] = [];
  for (const x of [-OUTER, OUTER])
    for (const z of [-OUTER, OUTER])
      for (const y of [FRAME.bottom, FRAME.top])
        boxCorners.push(new THREE.Vector3(x, y, z).applyMatrix4(homeBox));

  const placeCamera = (az: number, el: number) => {
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * distance,
      target.y + Math.sin(el) * distance,
      target.z + Math.cos(az) * Math.cos(el) * distance,
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  // The camera always looks at the box from straight in front; the tray is
  // brought into view with a lens shift rather than by moving the camera, which
  // would show the box from an angle and skew its diamond.
  const fitCamera = () => {
    camera.aspect = viewW / viewH;
    camera.clearViewOffset();
    tray.layout(viewW / viewH < PORTRAIT, BOX_YAW);
    const trayCorners = tray.bounds();
    target.set(0, 0, 0);
    distance = 3;
    const p = new THREE.Vector3();
    const short = Math.min(viewW, viewH);
    const extent = (points: THREE.Vector3[], into: number[]) => {
      for (const c of points) {
        p.copy(c).project(camera);
        into[0] = Math.min(into[0], p.x);
        into[1] = Math.max(into[1], p.x);
        into[2] = Math.min(into[2], p.y);
        into[3] = Math.max(into[3], p.y);
      }
      return into;
    };
    let all = [0, 0, 0, 0];
    for (let iter = 0; iter < 10; iter++) {
      placeCamera(0, CAMERA_ELEVATION);
      const boxExt = extent(boxCorners, [Infinity, -Infinity, Infinity, -Infinity]);
      all = extent(trayCorners, [...boxExt]);
      const boxPx = Math.max(((boxExt[1] - boxExt[0]) / 2) * viewW, ((boxExt[3] - boxExt[2]) / 2) * viewH);
      // A tall phone has room below the box for the tray, so the box can take
      // nearly the full width.
      const fill = viewW / viewH < PORTRAIT ? PORTRAIT_FILL : FILL;
      distance *= Math.max(
        boxPx / (fill * short),
        (all[1] - all[0]) / 2 / 0.92,
        (all[3] - all[2]) / 2 / 0.9,
      );
    }
    const shiftX = ((all[0] + all[1]) / 2) * (viewW / 2);
    const shiftY = -((all[2] + all[3]) / 2) * (viewH / 2);
    camera.setViewOffset(viewW, viewH, shiftX, shiftY, viewW, viewH);
  };

  // --- Loop -------------------------------------------------------------
  let raf = 0;
  let last = performance.now();

  const frameTick = (now: number) => {
    raf = requestAnimationFrame(frameTick);
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;

    toolkit.update(dt);
    box.rotation.y = BOX_YAW + turntable.angle();
    box.updateMatrixWorld();
    if (reducedMotion) {
      flying.flush();
      field.settle(1, 60);
    } else {
      flying.update(dt);
      field.settle(0.45, 2);
    }
    if (field.consumeChanged()) heightTexture.needsUpdate = true;
    toolkit.place(dt);

    // Parallax would fight the turn the hand is making, so it rests meanwhile.
    const still = reducedMotion || turntable.isTurning();
    const follow = 1 - Math.exp(-dt * (still ? 6 : 3));
    parallax.x += ((still ? 0 : parallax.tx) - parallax.x) * follow;
    parallax.y += ((still ? 0 : parallax.ty) - parallax.y) * follow;
    if (reducedMotion) {
      parallax.x = 0;
      parallax.y = 0;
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
    canvas.removeEventListener("pointermove", onPointerMove);
    toolkit.dispose();
    for (const tool of tools) tool.dispose();
    tray.dispose();
    sand.dispose();
    grains.dispose();
    flying.dispose();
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
