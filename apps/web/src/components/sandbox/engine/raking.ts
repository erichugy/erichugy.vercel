import type { HeightField } from "./heightField";

export const TINE_COUNT = 5;
export const TINE_SPACING = 0.032;
export const GROOVE_AMPLITUDE = 0.0029;
export const HEAD_HALF_WIDTH = (TINE_COUNT / 2) * TINE_SPACING;

const EDGE_BLEND = 0.007;
const BERM_SHARE = 0.32;
const SIDE_SHARE = 0.1;
const KICK_SHARE = 0.05;

let scratch = new Float32Array(0);

export interface Stroke {
  level: number;
  load: number;
}

export type KickFn = (
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  volume: number,
) => number;

export function createStroke(field: HeightField, x: number, z: number): Stroke {
  let sum = 0;
  let count = 0;
  const r = HEAD_HALF_WIDTH;
  for (let dz = -r; dz <= r; dz += field.cell * 2) {
    for (let dx = -r; dx <= r; dx += field.cell * 2) {
      sum += field.sample(x + dx, z + dz);
      count++;
    }
  }
  return { level: sum / count, load: 0 };
}

function tineProfile(level: number, u: number) {
  return level - GROOVE_AMPLITUDE * Math.cos((u / TINE_SPACING) * Math.PI * 2);
}

function weightFor(absU: number) {
  const inner = HEAD_HALF_WIDTH - EDGE_BLEND * 0.4;
  if (absU <= inner) return 1;
  const t = (absU - inner) / EDGE_BLEND;
  if (t >= 1) return 0;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * One rake sub-step. The footprint is overwritten with the tine profile rather
 * than offset by it, so whatever was there before (including old grooves at an
 * angle) is wiped; offsetting is what produced the cross-hatched "waffle".
 */
export function carveStep(
  field: HeightField,
  stroke: Stroke,
  baseLevel: number,
  px: number,
  pz: number,
  dx: number,
  dz: number,
  kick: KickFn | null,
) {
  const { n, cell, h } = field;
  const half = field.size / 2;
  const nx = dz;
  const nz = -dx;
  const reach = HEAD_HALF_WIDTH + 0.022;
  const behind = -1.8 * cell;
  const front = 5.5 * cell;

  const corners = [
    [behind, -reach],
    [behind, reach],
    [front, -reach],
    [front, reach],
  ];
  let gi0 = n;
  let gj0 = n;
  let gi1 = -1;
  let gj1 = -1;
  for (const [a, u] of corners) {
    const gx = field.toGrid(px + dx * a + nx * u);
    const gz = field.toGrid(pz + dz * a + nz * u);
    gi0 = Math.min(gi0, Math.floor(gx));
    gi1 = Math.max(gi1, Math.ceil(gx));
    gj0 = Math.min(gj0, Math.floor(gz));
    gj1 = Math.max(gj1, Math.ceil(gz));
  }
  gi0 = Math.max(0, gi0);
  gj0 = Math.max(0, gj0);
  gi1 = Math.min(n - 1, gi1);
  gj1 = Math.min(n - 1, gj1);
  if (gi1 < gi0 || gj1 < gj0) return;

  const stampBack = -1.6 * cell;
  const stampFront = 0.6 * cell;

  let meanSum = 0;
  let meanW = 0;
  for (let j = gj0; j <= gj1; j++) {
    const rz = j * cell - half - pz;
    for (let i = gi0; i <= gi1; i++) {
      const rx = i * cell - half - px;
      const a = rx * dx + rz * dz;
      if (a < stampBack || a > stampFront) continue;
      const w = weightFor(Math.abs(rx * nx + rz * nz));
      if (w <= 0) continue;
      meanSum += h[j * n + i] * w;
      meanW += w;
    }
  }
  if (meanW > 0) {
    // Averaging over several groove periods keeps the cut level steady when
    // the head crosses old lines, so no ghost of them is printed back in.
    stroke.level += (meanSum / meanW - stroke.level) * 0.035;
    stroke.level += (baseLevel - stroke.level) * 0.01;
  }

  let excess = 0;
  for (let j = gj0; j <= gj1; j++) {
    const rz = j * cell - half - pz;
    for (let i = gi0; i <= gi1; i++) {
      const rx = i * cell - half - px;
      const a = rx * dx + rz * dz;
      if (a < stampBack || a > stampFront) continue;
      const u = rx * nx + rz * nz;
      const w = weightFor(Math.abs(u));
      if (w <= 0) continue;
      const k = j * n + i;
      const next = h[k] + (tineProfile(stroke.level, u) - h[k]) * w;
      excess += h[k] - next;
      h[k] = next;
    }
  }
  stroke.load += excess;

  if (kick && stroke.load > 0) {
    const wanted = stroke.load * KICK_SHARE;
    const u = (Math.random() * 2 - 1) * HEAD_HALF_WIDTH;
    stroke.load -= kick(px + nx * u + dx * cell, pz + nz * u + dz * cell, dx, dz, wanted);
  }

  spreadLoad(field, stroke, px, pz, dx, dz, gi0, gj0, gi1, gj1, BERM_SHARE, SIDE_SHARE);
  field.markDirty(gi0, gj0, gi1, gj1);
}

function spreadLoad(
  field: HeightField,
  stroke: Stroke,
  px: number,
  pz: number,
  dx: number,
  dz: number,
  gi0: number,
  gj0: number,
  gi1: number,
  gj1: number,
  bermShare: number,
  sideShare: number,
) {
  const { n, cell, h } = field;
  const half = field.size / 2;
  const nx = dz;
  const nz = -dx;
  const bermCenter = 2.6 * cell;
  const bermSigma = 1.4 * cell;
  const sideCenter = HEAD_HALF_WIDTH + 0.008;
  const sideSigma = 0.005;

  let bermW = 0;
  let sideW = 0;
  const needed = (gi1 - gi0 + 1) * (gj1 - gj0 + 1) * 2;
  if (scratch.length < needed) scratch = new Float32Array(needed * 2);
  const weights = scratch;
  let idx = 0;
  for (let j = gj0; j <= gj1; j++) {
    const rz = j * cell - half - pz;
    for (let i = gi0; i <= gi1; i++) {
      const rx = i * cell - half - px;
      const a = rx * dx + rz * dz;
      const u = Math.abs(rx * nx + rz * nz);
      let bw = 0;
      if (a > 0.6 * cell && u < HEAD_HALF_WIDTH) {
        const t = (a - bermCenter) / bermSigma;
        bw = Math.exp(-t * t) * weightFor(u);
      }
      let sw = 0;
      if (a > -2 * cell && a < 1.5 * cell) {
        const t = (u - sideCenter) / sideSigma;
        sw = Math.exp(-t * t);
      }
      weights[idx++] = bw;
      weights[idx++] = sw;
      bermW += bw;
      sideW += sw;
    }
  }

  const bermVol = bermW > 0 ? stroke.load * bermShare : 0;
  const sideVol = sideW > 0 ? stroke.load * sideShare : 0;
  stroke.load -= bermVol + sideVol;
  idx = 0;
  for (let j = gj0; j <= gj1; j++) {
    for (let i = gi0; i <= gi1; i++) {
      const bw = weights[idx++];
      const sw = weights[idx++];
      if (bw > 0) h[j * n + i] += (bermVol * bw) / bermW;
      if (sw > 0) h[j * n + i] += (sideVol * sw) / sideW;
    }
  }
}

/** Drops whatever the head is still carrying as a berm in front of it. */
export function releaseLoad(
  field: HeightField,
  stroke: Stroke,
  px: number,
  pz: number,
  dx: number,
  dz: number,
) {
  const { n, cell } = field;
  const reach = HEAD_HALF_WIDTH + 0.022;
  const r = reach + 6 * cell;
  const gi0 = Math.max(0, Math.floor(field.toGrid(px - r)));
  const gi1 = Math.min(n - 1, Math.ceil(field.toGrid(px + r)));
  const gj0 = Math.max(0, Math.floor(field.toGrid(pz - r)));
  const gj1 = Math.min(n - 1, Math.ceil(field.toGrid(pz + r)));
  spreadLoad(field, stroke, px, pz, dx, dz, gi0, gj0, gi1, gj1, 0.8, 0.2);
  if (stroke.load !== 0) {
    field.deposit(px, pz, stroke.load);
    stroke.load = 0;
  }
  field.markDirty(gi0, gj0, gi1, gj1);
}
