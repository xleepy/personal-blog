import { Color } from 'three';
import type { Season } from './appearance';
import { seed } from './buildings';
import type { MeshBuilder, Point } from './meshBuilder';
import { buildFlowerBed, dryGrass, fir, foliage } from './planting';

const HOLLY = new Color('#3d7162');
const LEAF = new Color('#619364');
const JUNIPER = new Color('#446d73');
const SHOOT = new Color('#69928b');
const BERRY = new Color('#f65740');
const TWIG = new Color('#973e36');
const STRAW = new Color('#d79a4d');
const GRAIN = new Color('#ffdd99');
const STONE = new Color('#968f80');
const HEATHER = new Color('#995954');

// Fold a pointed leaf along its midrib. Both faces point towards the park camera.
function leaf(body: MeshBuilder, [x, y, z]: Point, dx: number, dy: number, color: Color) {
  const base: Point = [x, y, z];
  const tip: Point = [x + dx, y + dy, z + 0.012];
  const midX = x + dx * 0.46;
  const midY = y + dy * 0.46;
  const right: Point = [midX + dy * 0.24, midY - dx * 0.24, z];
  const left: Point = [midX - dy * 0.24, midY + dx * 0.24, z];
  body.triangle(base, right, tip, color.clone().multiplyScalar(0.65), color, color.clone().multiplyScalar(1.25));
  body.triangle(base, tip, left, color.clone().multiplyScalar(0.4), color, color.clone().multiplyScalar(0.7));
}

function berry(body: MeshBuilder, [x, y, z]: Point, radius: number) {
  const front: Point = [x, y, z + radius * 0.6];
  const rim = (angle: number): Point => [x + radius * Math.cos(angle), y + radius * Math.sin(angle), z];
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const shade = BERRY.clone().multiplyScalar(0.83 + 0.46 * Math.sin(angle + 0.5));
    body.triangle(rim(angle), rim(angle + Math.PI / 3), front, shade, shade, BERRY);
  }
}

function holly(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number) {
  const at = (u: number, v: number, depth: number): Point => [x + u * height, y + v * height, z + depth * height];
  const shade = HOLLY.clone().multiplyScalar(0.7);
  const radius = (width: number, rise: number, depth: number): Point => [width * height, rise * height, depth * height];
  foliage(body, snow, at(0, 0.46, -0.08), radius(0.65, 0.54, 0.47), HOLLY, x);
  foliage(body, snow, at(-0.43, 0.31, 0.04), radius(0.5, 0.4, 0.39), shade, x + 1);
  foliage(body, snow, at(0.48, 0.3, 0.08), radius(0.51, 0.36, 0.4), HOLLY, x + 2);
  foliage(body, snow, at(0, 0.24, 0.28), radius(0.54, 0.3, 0.4), shade, x + 3);

  for (const [u, v, depth, dx, dy] of [
    [-0.38, 0.64, 0.28, -0.38, 0.29], [-0.19, 0.75, 0.21, -0.06, 0.32], [0.1, 0.84, 0.18, 0.29, 0.26],
    [0.36, 0.59, 0.33, 0.32, 0.31], [0.54, 0.52, 0.37, 0.39, 0.07], [-0.61, 0.36, 0.34, -0.39, 0.12],
    [-0.44, 0.28, 0.46, -0.12, 0.32], [0.18, 0.36, 0.55, 0.36, 0.15], [-0.08, 0.2, 0.64, -0.25, 0.14],
  ]) {
    leaf(body, at(u, v, depth), dx * height, dy * height, LEAF);
  }

  // Keep the fruit on the front flanks, below the snow-covered crown.
  const fruit = seed(x);
  const clusters = [[-0.06, 0.72, 0.43]];
  if (fruit < 0.75) {
    clusters.push([-0.58, 0.48, 0.56]);
  }
  if (fruit < 0.55) {
    clusters.push([0.3, 0.34, 0.66]);
  }
  for (const [u, v, depth] of clusters) {
    berry(body, at(u, v, depth), height * 0.071);
    berry(body, at(u + 0.15, v + 0.045, depth), height * 0.063);
  }
  berry(body, at(0.025, 0.61, 0.46), height * 0.058);
}

function juniper(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number) {
  const radius = height * 1.17;
  foliage(body, snow, [x, y + height * 0.38, z], [radius, height * 0.52, height * 0.68], JUNIPER, x);
  for (const side of [-1, 1]) {
    const center: Point = [x + side * height * 0.72, y + height * 0.31, z + 0.04];
    foliage(body, snow, center, [height * 0.83, height * 0.36, height * 0.47], JUNIPER, x + side);
    for (let i = 0; i < 6; i++) {
      const offset = side * height * i * 0.18;
      const reach = height * (0.46 + seed(x + side * i) * 0.43);
      const rise = height * (0.81 - i * 0.11);
      leaf(body, [x + offset, y + height * 0.23, z + height * 0.65], side * reach, rise, SHOOT);
    }
  }
}

function stone(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number) {
  const radius: Point = [height * 1.31, height * 0.85, height * 0.88];
  foliage(body, snow, [x, y + height * 0.15, z], radius, STONE, x);
}

function heather(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number) {
  for (const side of [-1, 0, 1]) {
    const rise = height * (0.32 + seed(x + side) * 0.25);
    const center: Point = [x + side * height * 0.75, y + rise * 0.8, z + 0.04 * side];
    foliage(body, snow, center, [height * 0.81, rise, height * 0.62], HEATHER, x + side);
    for (const lean of [-0.5, 0.1, 0.6]) {
      const base: Point = [center[0], y + rise, center[2] + height * 0.45];
      leaf(body, base, lean * height, rise * (0.9 + lean * side * 0.55), HEATHER);
    }
  }
}

function reeds(body: MeshBuilder, snow: MeshBuilder, base: Point, height: number) {
  const [x, y, z] = base;
  dryGrass(body, base, height * 0.48);
  for (let i = -2; i <= 2; i++) {
    const dx = (i * 0.17 + 0.06) * height;
    const dy = (0.76 - Math.abs(i) * 0.09 + 0.13 * seed(x + i)) * height;
    const tip = x + dx;
    body.quad([x - 0.008, y, z], [x + 0.008, y, z],
      [tip + 0.004, y + dy, z], [tip - 0.004, y + dy, z], STRAW);
    leaf(body, [tip, y + dy, z], dx * 0.3 + 0.018, height * 0.23, GRAIN);
  }
}

function dogwood(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number) {
  for (let i = -3; i <= 3; i++) {
    const root = x + i * 0.014;
    const top = y + height * (0.8 - Math.abs(i) * 0.09 + seed(i + z) * 0.2);
    const tip = x + i * height * 0.19;
    body.triangle([root - 0.012, y, z], [root + 0.012, y, z], [tip, top, z], TWIG);
    const fork = (tip + root) / 2;
    const mid = (top + y) / 2;
    const lean = i < 0 ? 0.07 : -0.07;
    body.triangle([fork - 0.007, mid, z], [fork + 0.007, mid, z], [fork + lean, top, z], TWIG);
  }
}

// Each bed has a dominant plant and lower neighbours. Offsets are relative to the bed centre.
const SHRUB_BEDS = {
  holly: [
    [holly, -0.135, -0.025, 0.375], [reeds, 0.22, -0.09, 0.38], [juniper, 0.32, 0.11, 0.195],
    [reeds, -0.52, -0.05, 0.19], [stone, -0.52, 0.11, 0.11], [stone, -0.66, 0.12, 0.06], [stone, 0.59, 0.1, 0.07],
  ],
  juniper: [[juniper, -0.1, 0, 0.24], [reeds, 0.23, -0.08, 0.29], [stone, 0.35, 0.06, 0.12]],
  dogwood: [[dogwood, 0.05, -0.07, 0.36], [juniper, 0.12, 0.09, 0.15], [stone, -0.23, 0.08, 0.10]],
  grasses: [[reeds, -0.14, 0, 0.31], [stone, 0.05, 0.1, 0.12], [juniper, 0.22, 0.03, 0.14]],
  heather: [[heather, 0.1, 0.04, 0.21], [reeds, -0.23, -0.06, 0.39], [stone, -0.36, 0.11, 0.13]],
  thicket: [[dogwood, -0.25, -0.1, 0.44], [holly, 0.08, 0.03, 0.32], [heather, 0.41, 0.09, 0.16]],
  fir: [[fir, 0.05, 0, 0.43], [stone, 0.27, 0.1, 0.16], [juniper, -0.17, 0.07, 0.12]],
} as const;

export type ShrubBed = keyof typeof SHRUB_BEDS;

export function buildGardenBed(body: MeshBuilder, snow: MeshBuilder, base: Point, planting: ShrubBed, season: Season) {
  const evergreen = planting === 'fir' || planting === 'juniper';
  if (season !== 'winter' && !evergreen) {
    buildFlowerBed(body, snow, base, season);
    return;
  }

  const [x, y, z] = base;
  const scale = 0.78 + seed(x) * 0.25;
  const direction = seed(x + 1) < 0.5 ? -1 : 1;
  for (const [plant, offset, depth, height] of SHRUB_BEDS[planting]) {
    plant(body, snow, [x + direction * offset * scale, y, z + depth * scale], height * scale);
  }
}
