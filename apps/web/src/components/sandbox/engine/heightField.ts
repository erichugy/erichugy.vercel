const TAN_REPOSE = Math.tan((33 * Math.PI) / 180);

export interface HeightField {
  readonly n: number;
  readonly size: number;
  readonly cell: number;
  readonly h: Float32Array;
  toGrid(x: number): number;
  sample(x: number, z: number): number;
  gradient(x: number, z: number, out: { x: number; z: number }): void;
  deposit(x: number, z: number, volume: number): void;
  markDirty(i0: number, j0: number, i1: number, j1: number): void;
  settle(rate: number, passes: number): boolean;
  consumeChanged(): boolean;
}

export function createHeightField(n: number, size: number): HeightField {
  const h = new Float32Array(n * n);
  const cell = size / (n - 1);
  const half = size / 2;
  const maxAxis = TAN_REPOSE * cell;
  const maxDiag = TAN_REPOSE * cell * Math.SQRT2;

  let dirty = false;
  let di0 = n;
  let dj0 = n;
  let di1 = -1;
  let dj1 = -1;
  let changed = true;
  let scanFlip = false;

  const toGrid = (x: number) => (x + half) / cell;

  const at = (i: number, j: number) => {
    const ci = i < 0 ? 0 : i >= n ? n - 1 : i;
    const cj = j < 0 ? 0 : j >= n ? n - 1 : j;
    return h[cj * n + ci];
  };

  const sample = (x: number, z: number) => {
    const gx = Math.min(Math.max(toGrid(x), 0), n - 1.0001);
    const gz = Math.min(Math.max(toGrid(z), 0), n - 1.0001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const k = j * n + i;
    const a = h[k] + (h[k + 1] - h[k]) * fx;
    const b = h[k + n] + (h[k + n + 1] - h[k + n]) * fx;
    return a + (b - a) * fz;
  };

  const gradient = (x: number, z: number, out: { x: number; z: number }) => {
    const i = Math.round(toGrid(x));
    const j = Math.round(toGrid(z));
    out.x = (at(i + 1, j) - at(i - 1, j)) / (2 * cell);
    out.z = (at(i, j + 1) - at(i, j - 1)) / (2 * cell);
  };

  const markDirty = (i0: number, j0: number, i1: number, j1: number) => {
    dirty = true;
    changed = true;
    di0 = Math.max(0, Math.min(di0, i0));
    dj0 = Math.max(0, Math.min(dj0, j0));
    di1 = Math.min(n - 1, Math.max(di1, i1));
    dj1 = Math.min(n - 1, Math.max(dj1, j1));
  };

  const deposit = (x: number, z: number, volume: number) => {
    const gx = Math.min(Math.max(toGrid(x), 0), n - 1.0001);
    const gz = Math.min(Math.max(toGrid(z), 0), n - 1.0001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const k = j * n + i;
    h[k] += volume * (1 - fx) * (1 - fz);
    h[k + 1] += volume * fx * (1 - fz);
    h[k + n] += volume * (1 - fx) * fz;
    h[k + n + 1] += volume * fx * fz;
    markDirty(i - 1, j - 1, i + 2, j + 2);
  };

  const relax = (a: number, b: number, limit: number, rate: number) => {
    const d = h[a] - h[b];
    const ad = d < 0 ? -d : d;
    if (ad <= limit) return false;
    const t = (ad - limit) * 0.5 * rate * (d < 0 ? -1 : 1);
    h[a] -= t;
    h[b] += t;
    return true;
  };

  // Pairwise transfers keep total volume exact; diagonals stop the 4-neighbour
  // stencil from letting diagonal slopes sit steeper than the axis ones.
  const settle = (rate: number, passes: number) => {
    for (let p = 0; p < passes && dirty; p++) {
      const i0 = Math.max(0, di0 - 1);
      const j0 = Math.max(0, dj0 - 1);
      const i1 = Math.min(n - 1, di1 + 1);
      const j1 = Math.min(n - 1, dj1 + 1);
      let ni0 = n;
      let nj0 = n;
      let ni1 = -1;
      let nj1 = -1;
      scanFlip = !scanFlip;
      for (let jj = j0; jj <= j1; jj++) {
        const j = scanFlip ? jj : j1 - (jj - j0);
        for (let ii = i0; ii <= i1; ii++) {
          const i = scanFlip ? ii : i1 - (ii - i0);
          const k = j * n + i;
          let moved = false;
          if (i + 1 < n) moved = relax(k, k + 1, maxAxis, rate) || moved;
          if (j + 1 < n) {
            moved = relax(k, k + n, maxAxis, rate) || moved;
            if (i + 1 < n) moved = relax(k, k + n + 1, maxDiag, rate) || moved;
            if (i > 0) moved = relax(k, k + n - 1, maxDiag, rate) || moved;
          }
          if (moved) {
            if (i < ni0) ni0 = i;
            if (i > ni1) ni1 = i;
            if (j < nj0) nj0 = j;
            if (j > nj1) nj1 = j;
          }
        }
      }
      if (ni1 < 0) {
        dirty = false;
        di0 = dj0 = n;
        di1 = dj1 = -1;
      } else {
        changed = true;
        di0 = ni0 - 1;
        dj0 = nj0 - 1;
        di1 = ni1 + 2;
        dj1 = nj1 + 2;
      }
    }
    return dirty;
  };

  const consumeChanged = () => {
    const c = changed;
    changed = false;
    return c;
  };

  return {
    n,
    size,
    cell,
    h,
    toGrid,
    sample,
    gradient,
    deposit,
    markDirty,
    settle,
    consumeChanged,
  };
}

function wobble(x: number, z: number) {
  return (
    0.0035 * Math.sin(x * 5.1 + z * 1.7 + 0.4) +
    0.0018 * Math.sin(x * 11.3 - z * 2.9 + 1.9) +
    0.0009 * Math.sin(x * 23.0 + z * 6.1 + 4.2)
  );
}

/** The pattern the sand starts out raked in: straight lines across the box, or rings round its centre. */
export type RakePattern = "lines" | "rings";

// Distance across the grooves at each point, so each groove is a level line of it.
const ACROSS: Record<RakePattern, (x: number, z: number) => number> = {
  lines: (x, z) => z + wobble(x, z),
  rings: (x, z) => Math.hypot(x, z) + 0.5 * wobble(x, z),
};

export function rakePattern(
  field: HeightField,
  pattern: RakePattern,
  level: number,
  amplitude: number,
  spacing: number,
) {
  const { n, cell, h, size } = field;
  const half = size / 2;
  const across = ACROSS[pattern];
  for (let j = 0; j < n; j++) {
    const z = j * cell - half;
    for (let i = 0; i < n; i++) {
      const x = i * cell - half;
      const phase = (across(x, z) / spacing) * Math.PI * 2;
      h[j * n + i] = level - amplitude * Math.cos(phase);
    }
  }
  field.markDirty(0, 0, n - 1, n - 1);
  field.settle(1, 400);
}
