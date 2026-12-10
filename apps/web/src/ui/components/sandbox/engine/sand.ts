import * as THREE from "three";

import type { HeightField } from "./heightField";

const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uHeight;
uniform float uGridN;
uniform float uSize;
float sandTexel(ivec2 p) {
  int last = int(uGridN) - 1;
  p = clamp(p, ivec2(0), ivec2(last));
  return texelFetch(uHeight, p, 0).r;
}
float sandHeight(vec2 xz) {
  vec2 g = clamp((xz / uSize + 0.5) * (uGridN - 1.0), vec2(0.0), vec2(uGridN - 1.001));
  vec2 i = floor(g);
  vec2 f = g - i;
  ivec2 p = ivec2(i);
  float a = sandTexel(p);
  float b = sandTexel(p + ivec2(1, 0));
  float c = sandTexel(p + ivec2(0, 1));
  float d = sandTexel(p + ivec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

const GRAIN_GLSL = /* glsl */ `
float sandHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 sandHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
vec2 sandGradTexel(ivec2 p) {
  return vec2(
    sandTexel(p + ivec2(1, 0)) - sandTexel(p - ivec2(1, 0)),
    sandTexel(p + ivec2(0, 1)) - sandTexel(p - ivec2(0, 1))
  );
}
vec2 sandGradient(vec2 xz) {
  vec2 g = clamp((xz / uSize + 0.5) * (uGridN - 1.0), vec2(0.0), vec2(uGridN - 1.001));
  vec2 i = floor(g);
  vec2 f = g - i;
  ivec2 p = ivec2(i);
  vec2 a = sandGradTexel(p);
  vec2 b = sandGradTexel(p + ivec2(1, 0));
  vec2 c = sandGradTexel(p + ivec2(0, 1));
  vec2 d = sandGradTexel(p + ivec2(1, 1));
  float cell = uSize / (uGridN - 1.0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) / (2.0 * cell);
}

struct Grain { vec3 tint; vec2 bump; float gap; float glint; vec2 facet; };

Grain sandGrain(vec2 xz, float scale, float seed) {
  vec2 gp = xz * scale;
  vec2 id = floor(gp);
  vec2 jitter = (sandHash2(id + seed) - 0.5) * 0.4;
  vec2 d = fract(gp) - 0.5 - jitter;
  float r = length(d);
  float footprint = length(fwidth(gp));
  float detail = 1.0 - smoothstep(0.45, 1.3, footprint);

  float v = sandHash(id + seed * 1.7);
  float hue = sandHash(id + seed * 3.1 + 7.0);
  vec3 tint = vec3(1.0) + (v - 0.5) * 0.09 + vec3(0.02, 0.0, -0.025) * (hue - 0.5) * 2.0;
  float mineral = sandHash(id + seed * 5.3 + 13.0);
  if (mineral < 0.01) tint *= vec3(0.6, 0.57, 0.54);
  else if (mineral < 0.04) tint *= vec3(0.82, 0.76, 0.7);

  Grain g;
  g.tint = mix(vec3(1.0), tint, max(detail, 0.35));
  g.bump = d * 1.6 * detail;
  g.gap = smoothstep(0.3, 0.5, r) * detail;
  float sparkle = sandHash(id + seed * 9.7 + 21.0);
  g.glint = step(0.955, sparkle) * (1.0 - smoothstep(0.25, 0.45, r));
  g.facet = sandHash2(id + seed * 11.0 + 3.0) - 0.5;
  return g;
}
`;

export function createHeightTexture(field: HeightField) {
  const texture = new THREE.DataTexture(
    field.h,
    field.n,
    field.n,
    THREE.RedFormat,
    THREE.FloatType,
  );
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function heightUniforms(texture: THREE.DataTexture, field: HeightField) {
  return {
    uHeight: { value: texture },
    uGridN: { value: field.n },
    uSize: { value: field.size },
  };
}

export function createSandSurface(field: HeightField, texture: THREE.DataTexture) {
  const { n, size } = field;
  const positions = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const normals = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      positions[k * 3] = (i / (n - 1) - 0.5) * size;
      positions[k * 3 + 2] = (j / (n - 1) - 0.5) * size;
      uvs[k * 2] = i / (n - 1);
      uvs[k * 2 + 1] = j / (n - 1);
      normals[k * 3 + 1] = 1;
    }
  }
  const indices = new Uint32Array((n - 1) * (n - 1) * 6);
  let t = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      indices[t++] = a;
      indices[t++] = a + n;
      indices[t++] = a + 1;
      indices[t++] = a + 1;
      indices[t++] = a + n;
      indices[t++] = a + n + 1;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#efe8da"),
    roughness: 0.93,
    metalness: 0,
  });
  const uniforms = heightUniforms(texture, field);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${HEIGHT_GLSL}\nvarying vec2 vSandXZ;`)
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
         transformed.y += sandHeight(position.xz);
         vSandXZ = position.xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform mat3 normalMatrix;\n${HEIGHT_GLSL}\n${GRAIN_GLSL}\nvarying vec2 vSandXZ;\nGrain gA; Grain gB;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         gA = sandGrain(vSandXZ, 520.0, 0.0);
         gB = sandGrain(vSandXZ, 1150.0, 31.0);
         diffuseColor.rgb *= gA.tint * mix(vec3(1.0), gB.tint, 0.6);
         diffuseColor.rgb *= 1.0 - 0.16 * gA.gap - 0.08 * gB.gap;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         float glint = max(gA.glint, gB.glint * 0.8);
         roughnessFactor = mix(roughnessFactor, 0.16, glint);`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
         {
           vec2 grad = sandGradient(vSandXZ);
           vec2 micro = gA.bump * 0.22 + gB.bump * 0.12;
           vec3 local = normalize(vec3(-grad.x - micro.x, 1.0, -grad.y - micro.y));
           vec2 facet = mix(gA.facet * gA.glint, gB.facet * gB.glint, step(gA.glint, 0.5));
           local = normalize(local + vec3(facet.x, 0.0, facet.y) * 1.4 * glint);
           normal = normalize(normalMatrix * local);
           nonPerturbedNormal = normal;
         }`,
      );
  };
  material.customProgramCacheKey = () => "zen-sand-surface";

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };
  return { mesh, dispose };
}

/**
 * Loose grains resting on top. Heights come from the same texture in the
 * vertex shader so they ride every groove without CPU work.
 */
export function createRestingGrains(
  field: HeightField,
  texture: THREE.DataTexture,
  count: number,
) {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.75,
    metalness: 0,
  });
  const uniforms = heightUniforms(texture, field);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${HEIGHT_GLSL}`)
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
         vec2 grainXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
         transformed.y += sandHeight(grainXZ) / instanceMatrix[1][1];`,
      );
  };
  material.customProgramCacheKey = () => "zen-sand-grains";

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const half = field.size / 2 - 0.004;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = 0.0009 + Math.random() * Math.random() * 0.0012;
    p.set((Math.random() * 2 - 1) * half, r * 0.25, (Math.random() * 2 - 1) * half);
    s.set(r, r, r);
    // Spin about Y only, so instanceMatrix[1][1] stays the grain's scale.
    q.setFromAxisAngle(up, Math.random() * Math.PI * 2);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    const tone = 0.9 + Math.random() * 0.12;
    const pick = Math.random();
    if (pick < 0.008) color.setRGB(0.5, 0.47, 0.44);
    else if (pick < 0.05) color.setRGB(0.86, 0.8, 0.72);
    else color.setRGB(0.97 * tone, 0.94 * tone, 0.88 * tone);
    mesh.setColorAt(i, color);
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };
  return { mesh, dispose };
}
