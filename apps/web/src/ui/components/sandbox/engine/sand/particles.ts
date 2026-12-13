import * as THREE from "three";

import type { HeightField } from "./heightField";

const GRAVITY = 5.5;
const GRAIN_VOLUME = 0.00035;
const ROLL_SLOPE = 0.55;
const MAX_ROLL_TIME = 0.35;

export interface FlyingSand {
  mesh: THREE.InstancedMesh;
  kick(x: number, z: number, dirX: number, dirZ: number, volume: number, speed: number): number;
  update(dt: number): void;
  /** Returns every airborne grain to the height field so no volume is lost. */
  flush(): void;
  dispose(): void;
}

export function createFlyingSand(field: HeightField, capacity: number): FlyingSand {
  const px = new Float32Array(capacity);
  const py = new Float32Array(capacity);
  const pz = new Float32Array(capacity);
  const vx = new Float32Array(capacity);
  const vy = new Float32Array(capacity);
  const vz = new Float32Array(capacity);
  const roll = new Float32Array(capacity);
  const size = new Float32Array(capacity);
  let count = 0;

  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ece4d4"),
    roughness: 0.8,
    metalness: 0,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;

  const half = field.size / 2 - 0.003;
  const grad = { x: 0, z: 0 };
  const m = new THREE.Matrix4();

  const remove = (i: number) => {
    count--;
    px[i] = px[count];
    py[i] = py[count];
    pz[i] = pz[count];
    vx[i] = vx[count];
    vy[i] = vy[count];
    vz[i] = vz[count];
    roll[i] = roll[count];
    size[i] = size[count];
  };

  const kick: FlyingSand["kick"] = (x, z, dirX, dirZ, volume, speed) => {
    let taken = 0;
    while (taken + GRAIN_VOLUME <= volume && count < capacity) {
      const i = count++;
      px[i] = x + (Math.random() - 0.5) * 0.01;
      pz[i] = z + (Math.random() - 0.5) * 0.01;
      py[i] = field.sample(px[i], pz[i]) + 0.002;
      const along = speed * (0.4 + Math.random() * 0.8) + 0.05;
      const spread = (Math.random() - 0.5) * 0.25;
      vx[i] = dirX * along + dirZ * spread;
      vz[i] = dirZ * along - dirX * spread;
      vy[i] = 0.12 + Math.random() * 0.28;
      roll[i] = 0;
      size[i] = 0.0011 + Math.random() * 0.0009;
      taken += GRAIN_VOLUME;
    }
    return taken;
  };

  const update = (dt: number) => {
    for (let i = count - 1; i >= 0; i--) {
      vy[i] -= GRAVITY * dt;
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
      pz[i] += vz[i] * dt;
      if (px[i] > half || px[i] < -half) {
        px[i] = Math.sign(px[i]) * half;
        vx[i] *= -0.35;
      }
      if (pz[i] > half || pz[i] < -half) {
        pz[i] = Math.sign(pz[i]) * half;
        vz[i] *= -0.35;
      }
      const ground = field.sample(px[i], pz[i]);
      if (py[i] > ground) continue;
      field.gradient(px[i], pz[i], grad);
      const slope = Math.hypot(grad.x, grad.z);
      if (slope > ROLL_SLOPE && roll[i] < MAX_ROLL_TIME) {
        roll[i] += dt;
        py[i] = ground;
        vy[i] = 0;
        const pull = (GRAVITY * 0.5 * dt) / Math.max(slope, 1e-6);
        vx[i] = (vx[i] - grad.x * pull * slope) * 0.9;
        vz[i] = (vz[i] - grad.z * pull * slope) * 0.9;
        continue;
      }
      field.deposit(px[i], pz[i], GRAIN_VOLUME);
      remove(i);
    }
    for (let i = 0; i < count; i++) {
      const s = size[i];
      m.makeScale(s, s, s);
      m.setPosition(px[i], py[i] + s * 0.5, pz[i]);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  };

  const flush = () => {
    for (let i = 0; i < count; i++) field.deposit(px[i], pz[i], GRAIN_VOLUME);
    count = 0;
    mesh.count = 0;
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return { mesh, kick, update, flush, dispose };
}
