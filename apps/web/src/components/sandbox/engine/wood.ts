import * as THREE from "three";

type Rgb = readonly [number, number, number];

export interface WoodStyle {
  early: Rgb;
  late: Rgb;
  pore: Rgb;
  ringsPerUnit: number;
  ringContrast: number;
  seed: number;
}

const LATTICE = 256;

function createNoise(seed: number) {
  const table = new Float32Array(LATTICE * LATTICE);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < table.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    table[i] = (s >>> 0) / 4294967296;
  }
  const m = LATTICE - 1;
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = xi & m;
    const y0 = yi & m;
    const x1 = (xi + 1) & m;
    const y1 = (yi + 1) & m;
    const a = table[y0 * LATTICE + x0];
    const b = table[y0 * LATTICE + x1];
    const c = table[y1 * LATTICE + x0];
    const d = table[y1 * LATTICE + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/**
 * Plain-sawn board in UV space: u runs along the grain, v across it. Each
 * board picks its own v window so neighbouring boards never repeat.
 */
export function createWoodTexture(style: WoodStyle, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const noise = createNoise(style.seed);
  const noiseB = createNoise(style.seed * 7 + 3);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const warp =
        noise(u * 3, v * 18) * 0.9 +
        noise(u * 9 + 40, v * 50) * 0.35 +
        noiseB(u * 1.2, v * 4) * 2.2;
      const ring = v * style.ringsPerUnit + warp;
      const t = ring - Math.floor(ring);
      const late = smooth(0.5, 0.78, t) * (1 - smooth(0.86, 1, t));
      const fibre = noiseB(u * 6 + 11, v * 420) - 0.5;
      const broad = noise(u * 2.5 + 70, v * 6) - 0.5;
      const poreField = noise(u * 160 + 5, v * 700);
      const pore = poreField > 0.8 ? (poreField - 0.8) * 5 * (0.4 + late) : 0;

      const k = style.ringContrast * late;
      const shade = 1 + fibre * 0.07 + broad * 0.1;
      const p = Math.min(pore * 0.55, 0.55);
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const base = style.early[c] + (style.late[c] - style.early[c]) * k;
        const col = base * shade;
        data[idx + c] = col + (style.pore[c] - col) * p;
      }
      data[idx + 3] = 255;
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

function smooth(a: number, b: number, x: number) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
