import * as THREE from "three";

/** The four seasons, for previewing one without waiting for it. */
export type Season = "spring" | "summer" | "autumn" | "winter";

/** A day well into each season (northern hemisphere), for previewing it. */
const SEASON_DAY: Record<Season, number> = {
  spring: 108,
  summer: 196,
  autumn: 303,
  winter: 20,
};

/** How a Japanese maple looks on a given day of the year. */
export interface MapleState {
  /** Share of its leaves still on the tree, 0 bare to 1 full. */
  leaves: number;
  /** How far grown the leaves on the tree are, 0.35 to 1. */
  leafSize: number;
  /**
   * Where the leaves are in their colour: -1 the red of new spring growth,
   * 0 summer green, 1 the deep crimson of late autumn.
   */
  colour: number;
  /** Share of all its leaves lying fallen on the sand. */
  fallen: number;
  /** How much snow lies on the branches, 0 to 1. */
  snow: number;
}

/** Points [day of year, value], in order, spanning 0 to 365. */
type Track = readonly (readonly [number, number])[];

const LEAVES: Track = [[0, 0], [75, 0], [125, 1], [295, 1], [340, 0], [365, 0]];
const LEAF_SIZE: Track = [[0, 0.35], [80, 0.35], [130, 1], [365, 1]];
const COLOUR: Track = [[0, -1], [75, -1], [100, -0.3], [140, 0], [245, 0], [275, 0.35], [300, 0.75], [325, 1], [365, 1]];
// Fallen leaves gather through autumn, then are swept away before the snow.
const FALLEN: Track = [[0, 0], [285, 0], [305, 0.06], [330, 0.13], [350, 0.11], [362, 0], [365, 0]];
const SNOW: Track = [[0, 1], [55, 1], [75, 0], [345, 0], [358, 1], [365, 1]];

const along = (track: Track, day: number) => {
  for (let i = 1; i < track.length; i++) {
    const [d1, v1] = track[i];
    if (day <= d1) {
      const [d0, v0] = track[i - 1];
      return v0 + ((v1 - v0) * (day - d0)) / Math.max(d1 - d0, 1e-6);
    }
  }
  return track[track.length - 1][1];
};

export const dayOfYear = (date: Date) => {
  const start = new Date(date.getFullYear(), 0, 1);
  return Math.min(365, Math.floor((date.getTime() - start.getTime()) / 86_400_000));
};

export const seasonDay = (season: Season) => SEASON_DAY[season];

export const isSeason = (value: string | null): value is Season => value !== null && Object.hasOwn(SEASON_DAY, value);

export const mapleOn = (day: number): MapleState => ({
  leaves: along(LEAVES, day),
  leafSize: along(LEAF_SIZE, day),
  colour: along(COLOUR, day),
  fallen: along(FALLEN, day),
  snow: along(SNOW, day),
});

// Leaf colours along `colour`, from new red spring growth through summer
// green to autumn's yellows, oranges and crimson.
const PALETTE: readonly (readonly [number, THREE.Color])[] = [
  [-1, new THREE.Color("#b63b36")],
  [-0.6, new THREE.Color("#c25a3c")],
  [-0.3, new THREE.Color("#8fb33f")],
  [0, new THREE.Color("#4e7a2f")],
  [0.2, new THREE.Color("#8a9a35")],
  [0.4, new THREE.Color("#d4a12e")],
  [0.6, new THREE.Color("#dc6f26")],
  [0.8, new THREE.Color("#c2392a")],
  [1, new THREE.Color("#8a2228")],
];

export const leafColour = (colour: number, out: THREE.Color) => {
  const c = Math.min(1, Math.max(-1, colour));
  for (let i = 1; i < PALETTE.length; i++) {
    const [c1, col1] = PALETTE[i];
    if (c <= c1) {
      const [c0, col0] = PALETTE[i - 1];
      return out.copy(col0).lerp(col1, (c - c0) / (c1 - c0));
    }
  }
  return out.copy(PALETTE[PALETTE.length - 1][1]);
};
