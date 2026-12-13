import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { createSpring, stepSpring } from "./lib/motion";
import { dayOfYear, type Season, seasonDay } from "./lib/season";
import { createGarden } from "./objects/garden";
import { createMapleObject } from "./objects/maple";
import { createHeightField, rakePattern } from "./sand/heightField";
import { createFlyingSand } from "./sand/particles";
import { createHeightTexture, createRestingGrains, createSandSurface } from "./sand/surface";
import { createFrame } from "./stage/frame";
import { createPicker } from "./stage/picker";
import { createTurntable } from "./stage/turntable";
import type { Controls, CreateControls, Stage } from "./stage/types";
import { GROOVE_AMPLITUDE, TINE_SPACING } from "./tools/rake";
import type { SandContext } from "./tools/types";
import { createHomeControls } from "./variants/home";
import { createTrayControls } from "./variants/tray";

export { isSeason, type Season } from "./lib/season";

export { type GardenPath, HOME_PATHS } from "./variants/home";

/**
 * What the box is for: `home`, the homepage garden whose objects lead to
 * other pages, or `tray`, the full toolset for raking the sand.
 */
export type SandboxVariant = "home" | "tray";

const VARIANTS: Record<SandboxVariant, CreateControls> = {
  home: createHomeControls,
  tray: createTrayControls,
};

export interface SandboxOptions {
  maxPixelRatio?: number;
  variant?: SandboxVariant;
  /** Shows this season rather than today's. */
  season?: Season;
  /** Takes the visitor to another page, when an object in the garden is pressed. */
  navigate?(href: string): void;
}

export interface Sandbox {
  resize(width: number, height: number): void;
  /** Turns the box into another page's, carrying shared things across and gliding the camera to the new view. */
  setVariant(variant: SandboxVariant): void;
  /** Shows `season`, or today's when null. */
  setSeason(season: Season | null): void;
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
const FILL = 0.86;
const PARALLAX = (3 * Math.PI) / 180;
// Below this aspect the view is a tall phone, where the box can fill more.
const PORTRAIT = 0.85;
const PORTRAIT_FILL = 0.9;
const FRAMING_OMEGA = 6;
// While the page changes, the camera glides to its new view more slowly,
// so the move reads as a journey rather than a cut.
const JOURNEY_OMEGA = 2.6;
const JOURNEY_TIME = 1.8;

const dayFor = (season: Season | null) => (season ? seasonDay(season) : dayOfYear(new Date()));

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

  let variant = opts.variant ?? "tray";
  let day = dayFor(opts.season ?? null);
  const box = new THREE.Group();
  box.rotation.y = BOX_YAW;
  scene.add(box);

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedQuery.matches;
  const onReducedChange = () => {
    reducedMotion = reducedQuery.matches;
  };
  reducedQuery.addEventListener("change", onReducedChange);

  // The box sits on a turning disk, which turns with it; the table is the
  // disk's height below.
  const turntable = createTurntable(FRAME.bottom, { reducedMotion: () => reducedMotion });
  box.add(turntable.disk);
  scene.add(turntable.stand);
  const tableY = FRAME.bottom - turntable.height;

  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.ShadowMaterial({ color: 0x3a2c1e, opacity: 0.2 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = tableY;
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
  rakePattern(field, "rings", SAND_LEVEL, GROOVE_AMPLITUDE, TINE_SPACING);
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

  // --- Garden -------------------------------------------------------------
  // Everything standing in the sand. Every page has the same garden; only
  // the controls round it differ.
  const garden = createGarden(
    { box, groundAt, half: INNER / 2, day, reducedMotion: () => reducedMotion },
    [createMapleObject],
  );

  // --- Controls -----------------------------------------------------------
  const sandContext: SandContext = {
    field,
    box,
    inner: INNER,
    sandLevel: SAND_LEVEL,
    groundAt,
    obstacles: garden.obstacles,
    kick: (x, z, dirX, dirZ, volume, speed) =>
      reducedMotion ? 0 : flying.kick(x, z, dirX, dirZ, volume, speed),
  };
  const picker = createPicker({
    canvas,
    camera,
    box,
    sandLevel: SAND_LEVEL,
    outer: OUTER,
    disk: { level: FRAME.bottom, radius: turntable.radius },
  });
  const stage: Stage = {
    canvas,
    scene,
    box,
    picker,
    turntable,
    sand: sandContext,
    garden,
    tableY,
    half: INNER / 2,
    navigate: (href) => (opts.navigate ? opts.navigate(href) : window.location.assign(href)),
    reducedMotion: () => reducedMotion,
  };
  let controls = VARIANTS[variant](stage, null);
  // Earlier pages' controls, still on their way out.
  let leaving: Controls[] = [];
  let journey = 0;

  // --- Camera framing -----------------------------------------------------
  let viewW = 1;
  let viewH = 1;
  const target = new THREE.Vector3();
  // Framing eases to each new fit rather than cutting, so a resize or a turn
  // of the phone never jumps the scene mid-stroke. Shifts are in view widths
  // and heights, so they stay put while the canvas changes size under them.
  const framing = { distance: createSpring(3), shiftX: createSpring(), shiftY: createSpring() };
  const framingGoal = { distance: 3, shiftX: 0, shiftY: 0 };
  let framed = false;
  const parallax = { x: createSpring(), y: createSpring(), weight: createSpring(reducedMotion ? 0 : 1), tx: 0, ty: 0 };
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
  // The disk's rim, round, so the same whichever way it has turned.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (const y of [tableY, FRAME.bottom]) {
      boxCorners.push(new THREE.Vector3(Math.cos(a) * turntable.radius, y, Math.sin(a) * turntable.radius));
    }
  }

  // How far the camera has swayed from its steady pose with the pointer.
  const sway = new THREE.Matrix4();

  const placeCamera = (distance: number, az: number, el: number) => {
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * distance,
      target.y + Math.sin(el) * distance,
      target.z + Math.cos(az) * Math.cos(el) * distance,
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  const applyCamera = () => {
    const tilt = parallax.weight.value * PARALLAX;
    placeCamera(framing.distance.value, 0, CAMERA_ELEVATION);
    sway.copy(camera.matrixWorld).invert();
    placeCamera(
      framing.distance.value,
      -parallax.x.value * tilt,
      CAMERA_ELEVATION + parallax.y.value * tilt * 0.6,
    );
    sway.premultiply(camera.matrixWorld);
    camera.setViewOffset(viewW, viewH, framing.shiftX.value * viewW, framing.shiftY.value * viewH, viewW, viewH);
  };

  // The camera always looks at the box from straight in front; anything the
  // controls lay beside it is brought into view with a lens shift rather than by moving the camera, which
  // would show the box from an angle and skew its diamond.
  const fitCamera = () => {
    camera.aspect = viewW / viewH;
    camera.clearViewOffset();
    const portrait = viewW / viewH < PORTRAIT;
    target.set(0, 0, 0);
    let distance = 3;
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
    const beside = [...controls.bounds(), ...garden.bounds()];
    for (let iter = 0; iter < 10; iter++) {
      placeCamera(distance, 0, CAMERA_ELEVATION);
      const boxExt = extent(boxCorners, [Infinity, -Infinity, Infinity, -Infinity]);
      all = extent(beside, [...boxExt]);
      const boxPx = Math.max(((boxExt[1] - boxExt[0]) / 2) * viewW, ((boxExt[3] - boxExt[2]) / 2) * viewH);
      // A tall phone has room below the box for anything beside it, so the
      // box can take nearly the full width.
      const fill = portrait ? PORTRAIT_FILL : FILL;
      distance *= Math.max(
        boxPx / (fill * short),
        (all[1] - all[0]) / 2 / 0.92,
        (all[3] - all[2]) / 2 / 0.96,
      );
    }
    framingGoal.distance = distance;
    framingGoal.shiftX = (all[0] + all[1]) / 4;
    framingGoal.shiftY = -(all[2] + all[3]) / 4;
    if (!framed) {
      framing.distance.value = framingGoal.distance;
      framing.shiftX.value = framingGoal.shiftX;
      framing.shiftY.value = framingGoal.shiftY;
      framed = true;
    }
    applyCamera();
  };

  // --- Loop -------------------------------------------------------------
  let raf = 0;
  let last = performance.now();

  const frameTick = (now: number) => {
    raf = requestAnimationFrame(frameTick);
    // Capped so a long frame or a return from a background tab moves
    // everything one short step, never a leap.
    const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 30);
    last = now;

    controls.update(dt);
    garden.update(dt);
    turntable.update(dt);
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

    journey = Math.max(0, journey - dt);
    const framingOmega = journey > 0 && !reducedMotion ? JOURNEY_OMEGA : FRAMING_OMEGA;
    stepSpring(framing.distance, framingGoal.distance, framingOmega, dt);
    stepSpring(framing.shiftX, framingGoal.shiftX, framingOmega, dt);
    stepSpring(framing.shiftY, framingGoal.shiftY, framingOmega, dt);
    // Parallax would fight the turn the hand is making, so it fades out meanwhile.
    stepSpring(parallax.weight, reducedMotion || turntable.isTurning() ? 0 : 1, 5, dt);
    stepSpring(parallax.x, parallax.tx, 3, dt);
    stepSpring(parallax.y, parallax.ty, 3, dt);
    applyCamera();
    controls.place(dt, sway);
    for (const old of leaving) old.place(dt, sway);
    if (leaving.some((old) => old.gone())) {
      for (const old of leaving) if (old.gone()) old.dispose();
      leaving = leaving.filter((old) => !old.gone());
    }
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
    controls.dispose();
    for (const old of leaving) old.dispose();
    garden.dispose();
    turntable.dispose();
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

  const setVariant = (next: SandboxVariant) => {
    if (next === variant) return;
    variant = next;
    const handover = controls.leave();
    leaving.push(controls);
    controls = VARIANTS[next](stage, handover);
    journey = JOURNEY_TIME;
    fitCamera();
  };

  const setSeason = (season: Season | null) => {
    if (dayFor(season) === day) return;
    day = dayFor(season);
    garden.setDay(day);
  };

  return { resize, setVariant, setSeason, dispose };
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
