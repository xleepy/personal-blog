import { Color } from 'three';
import type { Season } from './appearance';
import type { MeshBuilder, Point } from './meshBuilder';

function palette(...colors: string[]) {
  return colors.map((color) => new Color(color));
}

const CROWNS = {
  spring: palette('#a9c962', '#91b958', '#c4d96e', '#f6abc3', '#f8ead2'),
  summer: palette('#93ba41', '#559353', '#367e43', '#6daa3e'),
  autumn: palette('#d76c35', '#c28e37', '#efad30', '#af5439'),
};
const SHRUBS = {
  spring: palette('#82ac51', '#afc857', '#79a959'),
  summer: palette('#658e47', '#91ac53', '#436953'),
  autumn: palette('#a9683e', '#c99751', '#825b40'),
  winter: palette('#42685d', '#688573', '#395d57'),
};
const BLOOMS = {
  spring: palette('#fff4d5', '#ffdb4f'),
  summer: palette('#ef7079', '#ffcd54', '#bf8dec', '#fff5dc'),
};
const BERRIES = new Color('#df4541');
const STRAW = new Color('#deb26b');
const FIR = new Color('#32695e');
const BARK = new Color('#735542');
const DARK_BARK = new Color('#503c34');
const SNOW = new Color('#e0ebf3');

export function planterColor(season: Season, index: number) {
  return SHRUBS[season][index % SHRUBS[season].length];
}

function covered([x, y, z]: Point): Point {
  return [x, y + 0.015, z];
}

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
  for (let i = 0; i < lower.length; i++) {
    const next = (i + 1) % lower.length;
    const light = 0.92 + 0.17 * Math.cos(turn + i * Math.PI * 2 / 5 - 0.6);
    const shade = color.clone().multiplyScalar(light);
    const low = shade.clone().multiplyScalar(0.72);
    const high = shade.clone().multiplyScalar(1.04);
    body.triangle(lower[i], lower[next], bottom, low, low, shade.clone().multiplyScalar(0.51));
    body.triangle(lower[next], lower[i], upper[i], low, low, high);
    body.triangle(lower[next], upper[i], upper[next], low, high, high);
    body.triangle(upper[next], upper[i], top, high, high, shade.clone().multiplyScalar(1.26));
    const drift = SNOW.clone().multiplyScalar(light);
    snow.triangle(covered(upper[next]), covered(upper[i]), covered(top), drift, drift, SNOW);
  }
}

function fir(body: MeshBuilder, snow: MeshBuilder, [x, y, z]: Point, height: number, turn: number) {
  body.box(x, y, z, 0.075, height * 0.55, 0.074, BARK);
  for (let tier = 0; tier < 3; tier++) {
    const radius = height * (0.32 - tier * 0.065);
    const bottom = y + height * (0.22 + tier * 0.19);
    const tip: Point = [x, bottom + height * 0.4, z];
    const rim = (side: number): Point => {
      const angle = turn + tier * 0.4 + side * Math.PI / 3;
      return [x + radius * Math.cos(angle), bottom, z + radius * Math.sin(angle)];
    };
    for (let side = 0; side < 6; side++) {
      const light = 0.92 + 0.18 * Math.cos(turn + side * Math.PI / 3);
      const shade = FIR.clone().multiplyScalar(light * 0.8);
      const drift = SNOW.clone().multiplyScalar(light);
      body.triangle(rim(side + 1), rim(side), tip, shade, shade, FIR.clone().multiplyScalar(light * 1.6));
      snow.triangle(covered(rim(side + 1)), covered(rim(side)), covered(tip), drift, drift, SNOW);
    }
  }
}

// Each tapered bough has a triangular cross section.
function branch(body: MeshBuilder, snow: MeshBuilder, start: Point, end: Point, width: number, tip: number) {
  const section = ([x, y, z]: Point, radius: number): Point[] =>
    [[x - radius, y, z + radius * 0.6], [x + radius, y, z + radius * 0.6], [x, y, z - radius]];
  const lower = section(start, width);
  const upper = section(end, tip);
  body.quad(lower[0], lower[1], upper[1], upper[0], DARK_BARK, BARK);
  body.quad(lower[1], lower[2], upper[2], upper[1], DARK_BARK);
  body.quad(lower[2], lower[0], upper[0], upper[2], BARK);
  const lean = end[0] - start[0];
  if (Math.abs(lean) < (end[1] - start[1]) * 0.25) {
    return;
  }

  // The sloping flanks face away from the park camera. Let snow lap over
  // the upper edge of the front face, leaving the rest of the bark exposed.
  const snowLip = (ring: Point[], thickness: number): [Point, Point] => {
    const [x, y, z] = lean > 0 ? ring[0] : ring[1];
    const left = lean > 0 ? x : x - thickness;
    return [[left, y, z + 0.004], [left + thickness, y, z + 0.004]];
  };
  const [baseLeft, baseRight] = snowLip(lower, width * 0.75);
  const [tipLeft, tipRight] = snowLip(upper, tip * 0.75);
  snow.quad(baseLeft, baseRight, tipRight, tipLeft, SNOW);
}

export function isEvergreen(index: number) {
  return index % 7 === 2;
}

export function buildTree(body: MeshBuilder, snow: MeshBuilder, base: Point, height: number, index: number, season: Season) {
  if (isEvergreen(index)) {
    fir(body, snow, base, height, index);
    return;
  }

  const [x, y, z] = base;
  const slender = index % 3 === 1;
  const radiusScale = slender ? 0.21 : 0.31;
  const crownScale = slender ? 0.33 : 0.27;
  const spread = height * radiusScale;
  const lean = 0.16 * Math.sin(index * 2.4);
  const limb = (offset: number, rise: number, depth = 0): Point =>
    [x + offset * spread, y + height * rise, z + depth * spread];
  const fork = limb(0, 0.34);
  const leader = limb(lean, 0.68, -0.18);
  const trunk = Math.min(0.049, height * 0.048);
  branch(body, snow, base, fork, trunk, trunk * 0.8);
  branch(body, snow, fork, leader, trunk * 0.75, trunk * 0.46);
  for (const side of [-1, 1]) {
    const rise = side * lean * 0.24;
    const elbow = limb(side * 0.63, 0.55 + rise, side * 0.22);
    branch(body, snow, fork, elbow, trunk * 0.7, trunk * 0.39);
    if (season === 'winter') {
      branch(body, snow, elbow, limb(side * 1.23, 0.71 + rise, side * 0.3), trunk * 0.39, 0.005);
      branch(body, snow, elbow, limb(side * 0.83, 0.83 + rise), trunk * 0.36, 0.006);
      branch(body, snow, leader, limb(side * 0.52, 0.91 - rise, 0.25), trunk * 0.33, 0.005);
    }
  }
  if (season === 'winter') {
    branch(body, snow, leader, limb(-lean, 1, -0.26), trunk * 0.43, 0.006);
    return;
  }

  const colors = CROWNS[season];
  const color = colors[index % colors.length];
  const fullness = season === 'spring' ? 0.82 : 1;
  const radius = spread * fullness;
  const crown = height * crownScale * fullness;
  foliage(body, snow, [x, y + height - crown, z], [radius, crown, radius], color, index);
  for (const side of [-1, 1]) {
    const offset = side * spread * 0.68;
    const rise = height * (0.59 + side * 0.044 + (1 - fullness) * crownScale);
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

function dryGrass(body: MeshBuilder, [x, y, z]: Point, height: number) {
  for (let blade = -3; blade <= 3; blade++) {
    const root = x + blade * 0.017;
    const reach = height * (1.2 - Math.abs(blade) * 0.16);
    body.triangle([root - 0.02, y, z], [root + 0.02, y, z], [x + blade * 0.044, y + reach, z + 0.03],
      BARK, STRAW, STRAW);
  }
}

export function buildFlowerBed(body: MeshBuilder, snow: MeshBuilder, base: Point, index: number, season: Season) {
  const [x, y, z] = base;
  for (let i = 0; i < 5; i++) {
    const px = x + (i - 2) * 0.23;
    const pz = z + 0.065 * Math.sin(i * 2 + index);
    const height = 0.15 + 0.068 * Math.cos(i + index);
    const leaves = planterColor(season, i + index);
    if (season === 'winter') {
      if ((i + index) % 2 === 0) {
        dryGrass(body, [px, y, pz], height);
      } else {
        foliage(body, snow, [px, y + 0.06, pz], [0.17, 0.09, 0.15], leaves, i);
        blossoms(body, snow, [px, y + 0.13, pz + 0.066], BERRIES);
      }
      continue;
    }

    const growth = season === 'summer' ? height : height * 0.7;
    foliage(body, snow, [px, y + growth * 0.6, pz], [0.22, growth, 0.18], leaves, i);
    if (season === 'autumn') {
      if (i % 2 === 1) {
        dryGrass(body, [px, y + growth, pz], height);
      }
      continue;
    }
    if (i % 2 === 0) {
      const flowers = BLOOMS[season];
      const color = flowers[(index + i / 2) % flowers.length];
      blossoms(body, snow, [px - 0.058, y + growth * 1.43, pz + 0.028], color);
      blossoms(body, snow, [px + 0.052, y + growth * 1.56, pz], color);
    }
  }
}
