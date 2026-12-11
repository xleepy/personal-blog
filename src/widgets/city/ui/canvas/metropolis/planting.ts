import { Color } from 'three';
import type { MeshBuilder, Point } from './meshBuilder';

const LEAVES = ['#90aa53', '#67966a', '#7eab59', '#a0b754'].map((hue) => new Color(hue));
const BLOOMS = ['#ef7092', '#ffcd54', '#bf8dec', '#fff5dc'].map((hue) => new Color(hue));
const BARK = new Color('#735542');
const SNOW = new Color('#e0ebf3');

// Offset pentagons give each crown a broken silhouette. The snow follows the
// same upper facets so the city's accumulation mask can uncover them gradually.
export function foliage(body: MeshBuilder, snow: MeshBuilder, center: Point, radius: Point, color: Color, turn: number) {
  const [x, y, z] = center;
  const [rx, ry, rz] = radius;
  const ring = (height: number, width: number, twist: number): Point[] =>
    Array.from({ length: 5 }, (_, i) => {
      const angle = turn + twist + i * Math.PI * 2 / 5;
      return [x + Math.cos(angle) * rx * width, y + height * ry, z + Math.sin(angle) * rz * width];
    });
  const lower = ring(-0.34, 1, 0);
  const upper = ring(0.53, 0.86, 0.48);
  const top: Point = [x + rx * 0.14, y + ry, z];
  const bottom: Point = [x, y - ry, z];
  const covered = ([x, y, z]: Point): Point => [x, y + 0.015, z];
  for (let i = 0; i < lower.length; i++) {
    const next = (i + 1) % lower.length;
    const light = 0.88 + 0.3 * Math.cos(turn + i * Math.PI * 2 / 5 - 0.6);
    const shade = color.clone().multiplyScalar(light);
    body.triangle(lower[i], lower[next], bottom, shade.clone().multiplyScalar(0.5));
    body.triangle(lower[next], lower[i], upper[i], shade.clone().multiplyScalar(0.76));
    body.triangle(lower[next], upper[i], upper[next], shade);
    body.triangle(upper[next], upper[i], top, shade.clone().multiplyScalar(1.25));
    snow.triangle(covered(upper[next]), covered(upper[i]), covered(top), SNOW.clone().multiplyScalar(light));
  }
}

export function buildTree(body: MeshBuilder, snow: MeshBuilder, base: Point, height: number, index: number) {
  const [x, y, z] = base;
  const color = LEAVES[index % LEAVES.length];
  const slender = index % 3 === 1;
  const radiusScale = slender ? 0.21 : 0.31;
  const crownScale = slender ? 0.33 : 0.27;
  const radius = height * radiusScale;
  const crown = height * crownScale;
  body.box(x, y, z, 0.075, height * 0.64, 0.074, BARK);
  foliage(body, snow, [x, y + height - crown, z], [radius, crown, radius], color, index);
  for (const side of [-1, 1]) {
    const offset = side * radius * 0.68;
    const rise = height * (0.59 + side * 0.044);
    foliage(body, snow, [x + offset, y + rise, z + side * 0.05],
      [radius * 0.66, crown * 0.76, radius * 0.76], color, index + side);
  }
}

function blossoms(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, color: Color) {
  // Three overlapping petals read as one bloom even in the overview.
  const petals = [[-0.026, 0.008, 0], [0.025, 0, 0.011], [0, 0.033, -0.014]];
  for (const [dx, dy, dz] of petals) {
    const left: Point = [x + dx - 0.034, y + dy, z + dz];
    const right: Point = [x + dx + 0.034, y + dy, z + dz];
    const front: Point = [x + dx, y + dy - 0.022, z + dz + 0.035];
    const top: Point = [x + dx, y + dy + 0.042, z + dz];
    body.triangle(left, front, top, color);
    body.triangle(front, right, top, color.clone().multiplyScalar(0.84));
    body.triangle(left, [x, y - 0.065, z], front, color.clone().multiplyScalar(0.66));
    body.triangle(front, [x, y - 0.065, z], right, color.clone().multiplyScalar(0.74));
  }
  const cap: Point = [x, y + 0.125, z];
  const rim: Point[] = [
    [x - 0.095, y - 0.08, z - 0.085], [x - 0.11, y - 0.08, z + 0.085],
    [x + 0.11, y - 0.08, z + 0.085], [x + 0.095, y - 0.08, z - 0.085],
  ];
  for (let i = 0; i < rim.length; i++) {
    snow.triangle(rim[i], rim[(i + 1) % rim.length], cap, SNOW.clone().multiplyScalar(0.8 + i * 0.09));
  }
}

export function buildFlowerBed(body: MeshBuilder, snow: MeshBuilder, base: Point, index: number) {
  const [x, y, z] = base;
  const flowers = BLOOMS[index % BLOOMS.length];
  for (let i = 0; i < 5; i++) {
    const px = x + (i - 2) * 0.23;
    const pz = z + 0.065 * Math.sin(i * 2 + index);
    const height = 0.15 + 0.068 * Math.cos(i + index);
    const leaves = LEAVES[(i + index) % LEAVES.length];
    foliage(body, snow, [px, y + height * 0.6, pz], [0.22, height, 0.18], leaves, i);
    if (i % 2 === 0) {
      blossoms(body, snow, [px - 0.058, y + height * 1.43, pz + 0.028], flowers);
      blossoms(body, snow, [px + 0.052, y + height * 1.56, pz], flowers);
    }
  }
}
