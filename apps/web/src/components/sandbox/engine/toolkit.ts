import * as THREE from "three";

import type { PointerInfo, Tool } from "./tools/types";
import { type Tray, TRAY_HALF } from "./tray";

interface ToolkitOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  box: THREE.Object3D;
  tray: Tray;
  tools: Tool[];
  /** Height of the sand at box-space (x, z), for aiming the pointer at the surface. */
  surfaceAt(x: number, z: number): number;
  /** Half the box's outer width, frame included. */
  outer: number;
  reducedMotion(): boolean;
}

export interface Toolkit {
  /** Runs each tool's own work: carving, the box's spin. */
  update(dt: number): void;
  /** Places every tool between its tray spot and the hand; run after the box has moved. */
  place(dt: number): void;
  dispose(): void;
}

interface Slot {
  tool: Tool;
  rest: THREE.Matrix4;
  hit: THREE.Box3;
  held: number;
  hover: number;
}

const HOVER_RISE = 0.016;
const DOUBLE_TAP_MS = 380;
const TAP_SLOP = 6;

export function createToolkit(opts: ToolkitOptions): Toolkit {
  const { canvas, camera, box, tray } = opts;

  const slots: Slot[] = opts.tools.map((tool) => {
    const rest = new THREE.Matrix4();
    tool.restMatrix(rest);
    tool.object.matrixAutoUpdate = false;
    tool.object.matrix.copy(rest);
    tool.object.updateMatrixWorld(true);
    const hit = new THREE.Box3().setFromObject(tool.object).expandByScalar(0.016);
    return { tool, rest, hit, held: 0, hover: 0 };
  });

  let active: Slot | null = null;
  let hovered: Slot | null = null;
  let press: { id: number; x: number; y: number; inBox: boolean; moved: boolean } | null = null;
  let lastTap: { slot: Slot | null; time: number } = { slot: null, time: -Infinity };
  let overBox = false;

  // --- Picking ------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const inverse = new THREE.Matrix4();
  const ray = new THREE.Ray();

  const aimRay = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
  };

  // Picks by where the ray meets the tray top, not by ray-box tests: tools lie
  // flat, and a box around the rake's raised head would shadow the cane
  // lying behind it. Among overlapping spots, the smallest wins.
  const trayHit = (): { slot: Slot | null; onMat: boolean } => {
    inverse.copy(tray.group.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    if (ray.direction.y > -1e-4) return { slot: null, onMat: false };
    const t = -ray.origin.y / ray.direction.y;
    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;
    let best: Slot | null = null;
    let bestArea = Infinity;
    for (const slot of slots) {
      const { min, max } = slot.hit;
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
      const area = (max.x - min.x) * (max.z - min.z);
      if (area < bestArea) {
        bestArea = area;
        best = slot;
      }
    }
    const onMat = Math.abs(x) <= TRAY_HALF.length + 0.02 && Math.abs(z) <= TRAY_HALF.depth + 0.02;
    return { slot: best, onMat };
  };

  const pointerInfo = (clientX: number): PointerInfo => {
    inverse.copy(box.matrixWorld).invert();
    ray.copy(raycaster.ray).applyMatrix4(inverse);
    const width = canvas.getBoundingClientRect().width;
    if (ray.direction.y > -1e-4) return { clientX, width, local: null, inBox: false };
    let y = opts.surfaceAt(0, 0);
    let x = 0;
    let z = 0;
    for (let i = 0; i < 3; i++) {
      const t = (y - ray.origin.y) / ray.direction.y;
      x = ray.origin.x + ray.direction.x * t;
      z = ray.origin.z + ray.direction.z * t;
      y = opts.surfaceAt(x, z);
    }
    const inBox = Math.abs(x) <= opts.outer && Math.abs(z) <= opts.outer;
    return { clientX, width, local: { x, z }, inBox };
  };

  // --- Holding ------------------------------------------------------------
  const setActive = (slot: Slot | null, p: PointerInfo | null) => {
    if (slot === active) return;
    if (active) {
      if (press) active.tool.release();
      active.tool.putDown();
    }
    press = null;
    active = slot;
    if (slot && p) {
      slot.tool.pickUp(p);
      tray.dismissHint();
    }
  };

  const updateCursor = () => {
    let cursor = "default";
    const drags = active?.tool.dragsView ?? false;
    if (press) cursor = drags ? "grabbing" : "none";
    else if (hovered || drags) cursor = "grab";
    else if (active && overBox) cursor = "none";
    canvas.style.cursor = cursor;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (press || !e.isPrimary) return;
    aimRay(e.clientX, e.clientY);
    const p = pointerInfo(e.clientX);
    const { slot, onMat } = trayHit();
    if (slot) {
      const now = performance.now();
      const { tool } = slot;
      const double: boolean = slot === lastTap.slot && now - lastTap.time < DOUBLE_TAP_MS;
      lastTap = { slot, time: double ? -Infinity : now };
      if (double && tool.doubleTap) {
        setActive(slot, p);
        tool.doubleTap();
      } else if (slot === active) {
        setActive(null, null);
      } else {
        setActive(slot, p);
      }
      hovered = e.pointerType === "touch" ? null : slot;
      e.preventDefault();
      updateCursor();
      return;
    }
    if (onMat || !active) {
      setActive(null, null);
      updateCursor();
      return;
    }
    if (!active.tool.accepts(p)) {
      setActive(null, null);
      updateCursor();
      return;
    }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, inBox: p.inBox, moved: false };
    canvas.setPointerCapture(e.pointerId);
    active.tool.press(p);
    e.preventDefault();
    updateCursor();
  };

  const onPointerMove = (e: PointerEvent) => {
    aimRay(e.clientX, e.clientY);
    const p = pointerInfo(e.clientX);
    overBox = p.inBox;
    if (press && e.pointerId === press.id) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) press.moved = true;
      active?.tool.move(p);
    } else if (!press && e.pointerType !== "touch") {
      const { slot } = trayHit();
      hovered = slot;
      if (active && !slot) active.tool.move(p);
    }
    updateCursor();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const tap = !press.moved && !press.inBox;
    press = null;
    active?.tool.release();
    // A tap on the bare table, away from the box, sets the tool back down.
    if (tap) setActive(null, null);
    updateCursor();
  };

  const onPointerLeave = () => {
    hovered = null;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && active) {
      setActive(null, null);
      updateCursor();
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("keydown", onKeyDown);

  // --- Placement ----------------------------------------------------------
  const lying = new THREE.Matrix4();
  const holding = new THREE.Matrix4();
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const scale = new THREE.Vector3();

  const place = (dt: number) => {
    const reduced = opts.reducedMotion();
    for (const slot of slots) {
      const goal = slot === active ? 1 : 0;
      const duration = reduced ? 0.12 : goal ? 0.42 : 0.5;
      slot.held = goal
        ? Math.min(1, slot.held + dt / duration)
        : Math.max(0, slot.held - dt / duration);
      const hoverGoal = slot === hovered && slot !== active ? 1 : 0;
      slot.hover += (hoverGoal - slot.hover) * (1 - Math.exp(-dt * (reduced ? 60 : 12)));

      const { object } = slot.tool;
      lying.copy(slot.rest);
      lying.elements[13] += slot.hover * HOVER_RISE;
      lying.premultiply(tray.group.matrixWorld);
      if (slot.held <= 0) {
        object.matrix.copy(lying);
      } else {
        slot.tool.heldMatrix(holding);
        if (slot.held >= 1) {
          object.matrix.copy(holding);
        } else {
          const t = slot.held;
          const s = t * t * (3 - 2 * t);
          lying.decompose(pa, qa, scale);
          holding.decompose(pb, qb, scale);
          // Lifted in an arc rather than slid, so a tool never cuts through
          // the frame on its way between the tray and the sand.
          const arc = reduced ? 0 : Math.min(0.12, pa.distanceTo(pb) * 0.3) * Math.sin(Math.PI * s);
          pa.lerp(pb, s);
          pa.y += arc;
          qa.slerp(qb, s);
          object.matrix.compose(pa, qa, scale.set(1, 1, 1));
        }
      }
      object.matrixWorldNeedsUpdate = true;
    }
    tray.update(dt);
  };

  const dispose = () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("keydown", onKeyDown);
  };

  return {
    update: (dt) => {
      for (const slot of slots) slot.tool.update(dt);
    },
    place,
    dispose,
  };
}
