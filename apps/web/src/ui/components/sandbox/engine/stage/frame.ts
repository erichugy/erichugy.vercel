import * as THREE from "three";

import { createWoodTexture } from "../lib/wood";

export interface FrameSpec {
  inner: number;
  boardWidth: number;
  bottom: number;
  top: number;
  bevel: number;
}

const UV_SCALE = 0.82;

function boardGeometry(spec: FrameSpec, vOffset: number) {
  const { inner, boardWidth: bw, bottom, top, bevel } = spec;
  const lip = 0.0025;
  // (w, y): w is the distance outward from the inner face.
  const profile: [number, number][] = [
    [0, bottom],
    [0, top - lip],
    [lip, top],
    [bw - bevel, top],
    [bw, top - bevel],
    [bw, bottom],
  ];
  const arc: number[] = [0];
  for (let i = 1; i < profile.length; i++) {
    const [w0, y0] = profile[i - 1];
    const [w1, y1] = profile[i];
    arc.push(arc[i - 1] + Math.hypot(w1 - w0, y1 - y0));
  }

  const halfIn = inner / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const pt = (sx: number, i: number) => {
    const [w, y] = profile[i];
    return [sx * (halfIn + w), y, halfIn + w] as const;
  };
  const pushVert = (p: readonly [number, number, number], v: number) => {
    positions.push(...p);
    uvs.push(0.5 + p[0] * UV_SCALE, vOffset + v * UV_SCALE);
  };

  for (let i = 0; i < profile.length - 1; i++) {
    const a = pt(-1, i);
    const b = pt(1, i);
    const c = pt(1, i + 1);
    const d = pt(-1, i + 1);
    pushVert(a, arc[i]);
    pushVert(b, arc[i]);
    pushVert(c, arc[i + 1]);
    pushVert(a, arc[i]);
    pushVert(c, arc[i + 1]);
    pushVert(d, arc[i + 1]);
  }
  for (const sx of [-1, 1]) {
    for (let i = 1; i < profile.length - 1; i++) {
      pushVert(pt(sx, 0), arc[0]);
      pushVert(pt(sx, i), arc[i]);
      pushVert(pt(sx, i + 1), arc[i + 1]);
    }
  }

  // Every face of a mitred prism faces away from its centroid, so winding can
  // be fixed per triangle instead of being hand-ordered.
  const cw = bw / 2;
  const cy = (bottom + top) / 2;
  const centroid = new THREE.Vector3(0, cy, halfIn + cw);
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const pc = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  for (let t = 0; t < positions.length; t += 9) {
    pa.fromArray(positions, t);
    pb.fromArray(positions, t + 3);
    pc.fromArray(positions, t + 6);
    nrm.crossVectors(e1.subVectors(pb, pa), pc.clone().sub(pa));
    const mid = pa.clone().add(pb).add(pc).divideScalar(3).sub(centroid);
    if (nrm.dot(mid) < 0) {
      for (let k = 0; k < 3; k++) {
        const tmp = positions[t + 3 + k];
        positions[t + 3 + k] = positions[t + 6 + k];
        positions[t + 6 + k] = tmp;
      }
      const ui = (t / 3) * 2;
      for (let k = 0; k < 2; k++) {
        const tmp = uvs[ui + 2 + k];
        uvs[ui + 2 + k] = uvs[ui + 4 + k];
        uvs[ui + 4 + k] = tmp;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function createFrame(spec: FrameSpec) {
  const group = new THREE.Group();
  const texture = createWoodTexture(
    {
      early: [92, 63, 42],
      late: [68, 46, 31],
      pore: [44, 30, 21],
      ringsPerUnit: 52,
      ringContrast: 0.32,
      seed: 9127,
    },
    2048,
    1024,
  );
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.62,
    metalness: 0,
  });

  const geometries: THREE.BufferGeometry[] = [];
  for (let side = 0; side < 4; side++) {
    const geometry = boardGeometry(spec, side * 0.24 + 0.02);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.y = (side * Math.PI) / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const dispose = () => {
    for (const g of geometries) g.dispose();
    material.dispose();
    texture.dispose();
  };
  return { group, dispose };
}
