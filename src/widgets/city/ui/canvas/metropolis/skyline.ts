import { Color } from 'three';
import { TOWERS, buildingDepth, seed, type Tower } from './buildings';
import type { MeshBuilder } from './meshBuilder';
import { isNearSideStreet } from './sideStreet';
import type { WindowLayer } from './windows';

type SkylineLayers = { body: MeshBuilder; lights: MeshBuilder; snow: MeshBuilder; windows: WindowLayer };
type Finish = { wall: Color; glass: Color; trim: Color };
type TowerShaft = {
  x: number; z: number; width: number; depth: number; base: number; top: number; finish: Finish;
};

function finish(wall: string, glass: string, trim: string): Finish {
  return { wall: new Color(wall), glass: new Color(glass), trim: new Color(trim) };
}

const FINISHES = {
  sandstone: finish('#a49583', '#64828f', '#c0ada0'),
  sage: finish('#819787', '#577781', '#b3b99f'),
  clay: finish('#a3796e', '#617b87', '#b7a08a'),
  blueGlass: finish('#7898af', '#547692', '#b9c9cc'),
  tealGlass: finish('#729297', '#55818c', '#aebfba'),
} satisfies Record<Tower[5], Finish>;
const DISTANT_FINISHES = [FINISHES.sandstone, FINISHES.sage, FINISHES.clay, FINISHES.blueGlass, FINISHES.tealGlass];
const HORIZON = new Color('#97acba');
const WINDOW_LIGHT = ['#ffd292', '#a8d7f0', '#f0e2bf'].map((color) => new Color(color));
const NEON = new Color('#6baebf');
const BEACON = new Color('#ec7c68');
const BRIDGE = new Color('#687486');
const ROOF_SNOW = new Color('#e1eaf0');
const SNOW_CAP_HEIGHT = 0.048;

function buildSteppedCrown({ body, snow }: SkylineLayers, shaft: TowerShaft, rise: number) {
  const { x, z, width, depth, top, finish: { wall, glass, trim } } = shaft;
  const terraceX = x - width * 0.08;
  const terraceZ = z - depth * 0.08;
  const terraceHeight = rise * 0.76;
  const terraceRoof = top + terraceHeight;
  const penthouseX = x - width * 0.15;
  const penthouseZ = z - depth * 0.12;
  const roof = top + rise;
  const trimHeight = 0.05;
  body.box(terraceX, top, terraceZ, width * 0.72, terraceHeight - trimHeight, depth * 0.77, wall);
  body.box(terraceX, terraceRoof - trimHeight, terraceZ, width * 0.74, trimHeight, depth * 0.78, trim);
  snow.box(terraceX, terraceRoof, terraceZ, width * 0.71, SNOW_CAP_HEIGHT, depth * 0.76, ROOF_SNOW);
  body.box(penthouseX, terraceRoof, penthouseZ, width * 0.47, roof - terraceRoof, depth * 0.51, wall);
  snow.box(penthouseX, roof, penthouseZ, width * 0.46, SNOW_CAP_HEIGHT, depth * 0.5, ROOF_SNOW);

  const front = terraceZ + depth * 0.385 + 0.005;
  const floors = Math.max(1, Math.floor(terraceHeight / 0.29));
  const pitch = terraceHeight / floors;
  for (let floor = 0; floor < floors; floor++) {
    body.box(terraceX, top + (floor + 0.18) * pitch, front, width * 0.58, pitch * 0.64, 0.015, glass);
  }
  if (rise > 1.15) {
    body.box(penthouseX, roof - 0.29, penthouseZ + depth * 0.255 + 0.004,
      width * 0.39, 0.20, 0.016, glass);
  }
}

function buildSpire({ body, lights, snow }: SkylineLayers, { x, z, width, depth, top, finish: { wall } }: TowerShaft) {
  body.box(x, top, z, width * 0.47, 0.22, depth * 0.5, wall);
  snow.box(x, top + 0.22, z, width * 0.46, SNOW_CAP_HEIGHT, depth * 0.49, ROOF_SNOW);
  body.box(x - width * 0.11, top + 0.22, z, 0.04, 0.67, 0.04, wall);
  lights.box(x - width * 0.11, top + 0.88, z, 0.085, 0.07, 0.085, BEACON);
}

function buildTowerWindows({ body, windows }: SkylineLayers, shaft: TowerShaft, building: number) {
  const { x, z, width, depth, base, top, finish: { glass } } = shaft;
  const front = z + depth / 2 + 0.003;
  const left = x - width / 2 - 0.003;
  const right = x + width / 2 + 0.003;
  const back = z - depth * 0.44;
  const edge = z + depth * 0.44;
  const columns = Math.max(3, Math.round(width / 0.25));
  const floorSpacing = building % 4 === 1 ? 0.48 : 0.37;
  const halfWindow = 0.4 * width / columns;
  const sideGlass = glass.clone().multiplyScalar(0.79);
  const paneTints = [0.82, 0.94, 1.06].map((shade) => glass.clone().multiplyScalar(shade));

  // Keep the room grid and its lighting schedule. The shared glass band shows
  // through between the individually lit panes.
  for (let floor = 0, y = base + 0.22; y < top - 0.25; floor++, y += floorSpacing) {
    const height = Math.min(floorSpacing * 0.64, top - 0.1 - y);
    const upper = y + height;
    const sideUpper = y + height * 0.82;
    body.quad([x - width * 0.47, y - 0.06, front], [x + width * 0.47, y - 0.06, front],
      [x + width * 0.47, upper, front], [x - width * 0.47, upper, front], glass);
    body.quad([left, y, back], [left, y, edge], [left, sideUpper, edge], [left, sideUpper, back], sideGlass);
    body.quad([right, y, edge], [right, y, back], [right, sideUpper, back], [right, sideUpper, edge], sideGlass);
    for (let column = 0; column < columns; column++) {
      const px = x + ((column + 0.5) / columns - 0.5) * width * 0.88;
      windows.add({
        building, floor, column, columns, x: px, y, z: front + 0.004, halfWindow, height,
        glass: paneTints[(floor + column + building) % paneTints.length],
        light: WINDOW_LIGHT[(building + floor) % WINDOW_LIGHT.length],
      });
    }
  }
}

function buildTowerTrim({ body, lights }: SkylineLayers, shaft: TowerShaft, index: number) {
  const { x, z, width, depth, base, top, finish: { wall, trim } } = shaft;
  const front = z + depth / 2 + 0.003;
  for (const offset of [-0.46, 0.46]) {
    body.box(x + width * offset, base, front + 0.006, 0.051, top - base - 0.07, 0.026, trim);
  }
  if (top > 7.5) {
    body.box(x + width * 0.12, base, front + 0.007, 0.057, top - base - 0.07, 0.029, trim);
  }
  if (index % 3 === 1) {
    const edge = x + width * 0.37;
    body.box(edge, base, front, 0.046, top - base, 0.025, wall.clone().multiplyScalar(1.35));
    lights.quad([edge - 0.025, top - 0.34, front + 0.024], [edge + 0.025, top - 0.34, front + 0.024],
      [edge + 0.025, top - 0.06, front + 0.024], [edge - 0.025, top - 0.06, front + 0.024], NEON);
  }
}

function buildTower(layers: SkylineLayers, tower: Tower, index: number) {
  const { body, snow } = layers;
  const [x, z, width, height, crown, material] = tower;
  const depth = buildingDepth(width, index);
  const finish = FINISHES[material];
  const rise = crown === 'step' ? height * 0.2 : 0;
  const top = height - rise;
  const base = Math.min(0.57, height * 0.23);
  const shaft = { x, z, width, depth, base, top, finish };
  body.box(x, 0, z, width * 1.13, base, depth * 1.14, finish.wall.clone().multiplyScalar(0.77));
  snow.box(x, base, z, width * 1.12, SNOW_CAP_HEIGHT, depth * 1.13, ROOF_SNOW);
  body.box(x, base * 0.8, z, width, top - base * 0.8, depth, finish.wall);
  body.box(x, top - 0.10, z, width * 1.04, 0.13, depth * 1.04, finish.trim);
  snow.box(x, top + 0.03, z, width * 1.03, SNOW_CAP_HEIGHT, depth * 1.03, ROOF_SNOW);
  if (crown === 'step') {
    buildSteppedCrown(layers, shaft, rise);
  } else if (crown === 'spire') {
    buildSpire(layers, shaft);
  }
  buildTowerWindows(layers, shaft, index);
  buildTowerTrim(layers, shaft, index);
}

function buildDistantBlock({ body, snow }: SkylineLayers, { id, x, z, width, height, depth }: {
  id: number; x: number; z: number; width: number; height: number; depth: number;
}) {
  const material = DISTANT_FINISHES[id % DISTANT_FINISHES.length];
  const wall = material.wall.clone().lerp(HORIZON, 0.48);
  const glass = material.glass.clone().lerp(HORIZON, 0.48);
  const trim = material.trim.clone().lerp(HORIZON, 0.52);
  const front = z + depth / 2 + 0.008;
  body.box(x, 0, z, width, height, depth, wall);
  for (let y = 0.45; y < height - 0.24; y += 0.43) {
    body.box(x, y, front, width * 0.80, 0.19, 0.015, glass);
  }
  body.box(x, height - 0.055, z, width * 1.02, 0.067, depth * 1.02, trim);
  snow.box(x, height + 0.012, z, width * 1.02, 0.03, depth * 1.02, ROOF_SNOW);
  return wall;
}

export function buildSkyline(layers: SkylineLayers) {
  const { body, lights, snow } = layers;
  for (let index = 0; index < 23; index++) {
    const x = (index - 11.6) * 1.50;
    const z = -11.2 - seed(index * 2) * 5.2;
    const width = 0.87 + seed(index * 3) * 1.1;
    const height = 0.78 + (0.85 + (1 - Math.abs(index - 11) / 11) * 2.1) * seed(index + 50);
    const depth = 0.96 + seed(index + 14) * 0.9;
    if (isNearSideStreet(x, z, Math.hypot(width, depth) / 2)) {
      continue;
    }
    const wall = buildDistantBlock(layers, { id: index, x, z, width, height, depth });
    if (index % 4 === 1) {
      const roofX = x - width * 0.14;
      const roofWidth = width * 0.54;
      body.box(roofX, height, z, roofWidth, 0.36, 0.58, wall);
      snow.box(roofX, height + 0.36, z, roofWidth, 0.03, 0.58, ROOF_SNOW);
    }
  }

  for (const [district, center] of [-26, -19, 20, 27].entries()) {
    for (let block = 0; block < 7; block++) {
      const id = district * 7 + block;
      const x = center + (block - 3) * 1.03;
      const z = -13.6 - seed(id + 37) * 3.8;
      const height = 0.85 + seed(id + 83) * 1.48;
      const width = 0.68 + seed(id + 5) * 0.5;
      buildDistantBlock(layers, { id, x, z, width, height, depth: 0.98 });
    }
  }

  TOWERS.forEach((tower, index) => buildTower(layers, tower, index));
  body.box(0.20, 4.88, -7.72, 1.23, 0.32, 0.48, BRIDGE);
  lights.box(0.20, 5.105, -7.465, 1.15, 0.038, 0.02, NEON);
}
