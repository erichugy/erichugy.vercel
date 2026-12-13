import * as THREE from "three";

/** A palmate five-lobed leaf, a unit long, lying flat with its stem at the origin and its tip along -z. */
export const createLeafGeometry = () => {
  // (degrees from the leaf's axis, distance from the stem)
  const outline: [number, number][] = [
    [-135, 0.18],
    [-112, 0.45],
    [-100, 0.58],
    [-90, 0.44],
    [-72, 0.32],
    [-58, 0.72],
    [-48, 0.86],
    [-40, 0.68],
    [-22, 0.4],
    [-8, 0.8],
    [0, 1],
    [8, 0.8],
    [22, 0.4],
    [40, 0.68],
    [48, 0.86],
    [58, 0.72],
    [72, 0.32],
    [90, 0.44],
    [100, 0.58],
    [112, 0.45],
    [135, 0.18],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (const [deg, r] of outline) {
    const a = (deg * Math.PI) / 180;
    shape.lineTo(Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5 + 0.1);
  }
  shape.lineTo(0, 0);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
};
