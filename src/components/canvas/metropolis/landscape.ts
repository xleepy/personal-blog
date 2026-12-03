import { Color } from 'three';
import type { MeshBuilder, Point } from './meshBuilder';
import { PARK_WALKWAY_Y, entrancePathX, gardenPathDepth, parkEntranceDepth, parkPathDepth, parkPlaza } from './parkRoutes';
import { isNearSideStreet } from './sideStreet';
import { STREET_Y, streetDepth } from './street';

const FAR_RIDGE: readonly Point[] = [
  [-100, 1, -48], [-70, 2.0, -49], [-55, 3.7, -47], [-44, 4.2, -46], [-34, 3.6, -45],
  [-26, 4.4, -47], [-16, 5.3, -48], [-7, 4.1, -49], [3, 3.8, -49], [15, 5.0, -51],
  [24, 4.1, -48], [35, 3.0, -47], [46, 3.5, -46], [67, 2.0, -49], [100, 1, -51],
];
const NEAR_RIDGE: readonly Point[] = [
  [-85, 0.6, -29], [-57, 1.5, -29], [-46, 2.7, -28], [-37, 3.05, -27], [-26, 2.25, -25],
  [-15, 2.8, -29], [-6, 3.3, -29], [6, 2.6, -30], [15, 2.15, -29], [25, 2.75, -28],
  [34, 3.15, -27], [42, 2.4, -26], [57, 1.65, -28], [85, 0.6, -29],
];

function ridge(body: MeshBuilder, outline: readonly Point[], foothill: string, summit: string) {
  const foot = new Color(foothill);
  const crest = new Color(summit);
  for (let index = 1; index < outline.length; index++) {
    const left = outline[index - 1];
    const right = outline[index];
    body.quad([left[0], 0.01, left[2] + 8], [right[0], 0.01, right[2] + 8],
      right, left, foot, crest);
  }
}

export function buildHills(body: MeshBuilder) {
  ridge(body, FAR_RIDGE, '#79919f', '#8399aa');
  ridge(body, NEAR_RIDGE, '#6d8392', '#617b89');
}

const PARK_Y = 0.012;
const PATH_Y = PARK_WALKWAY_Y;
const LAWN = new Color('#4b6357');
const PARK_EDGE = new Color('#647a6d');
const PAVING = new Color('#81908b');
const PLAZA = new Color('#8d9b93');
const MULCH = new Color('#42554d');
const TRUNK = new Color('#575b4b');
const FOLIAGE = ['#68836b', '#557760', '#687e5f', '#597967'].map((hue) => new Color(hue));
const METAL = new Color('#556561');
const TIMBER = new Color('#8e816b');
const BULB = new Color('#ffd094');
const SNOW_LAWN = new Color('#c6d6e0');
const SNOW_EDGE = new Color('#dce7ed');
const SNOW_SHADE = new Color('#9eafb9');

function parkStrip(
  body: MeshBuilder,
  near: (x: number) => number,
  far: (x: number) => number,
  height: number,
  nearColor: Color,
  farColor = nearColor,
) {
  for (let left = -70; left < 57; left++) {
    const right = left + 1;
    body.quad([left, height, near(left)], [right, height, near(right)],
      [right, height, far(right)], [left, height, far(left)], nearColor, farColor);
  }
}

function groundOval(body: MeshBuilder, x: number, y: number, z: number, radiusX: number, radiusZ: number, color: Color) {
  const sides = 12;
  const point = (index: number): Point => {
    const angle = index * 2 * Math.PI / sides;
    return [x + Math.cos(angle) * radiusX, y, z + Math.sin(angle) * radiusZ];
  };
  for (let index = 0; index < sides; index++) {
    body.triangle([x, y, z], point(index + 1), point(index), color);
  }
}

function buildTree(body: MeshBuilder, snow: MeshBuilder, x: number, z: number, height: number, index: number) {
  const color = FOLIAGE[index % FOLIAGE.length];
  const radius = height * (0.25 + (index % 3) * 0.035);
  const sides = 6;
  const rotation = index * 0.73;
  const ring = (elevation: number, width: number, twist: number): Point[] =>
    Array.from({ length: sides }, (_, vertex) => {
      const angle = rotation + twist + vertex * 2 * Math.PI / sides;
      return [x + Math.cos(angle) * radius * width, height * elevation, z + Math.sin(angle) * radius * width];
    });

  groundOval(body, x, PARK_Y + 0.004, z, radius * 1.34, radius * 1.08, MULCH);
  body.box(x, PARK_Y, z, 0.067, height * 0.58, 0.065, TRUNK);
  const lower = ring(0.43, 0.59, 0);
  const middle = ring(0.69, 1, 0.06);
  const top = ring(0.89, 0.57, 0.19);
  const tip: Point = [x + radius * 0.12, height, z - radius * 0.12];
  const aboveCrown = ([x, y, z]: Point): Point => [x, y + 0.012, z];

  groundOval(snow, x, PARK_Y + 0.014, z, radius * 1.34, radius * 1.08, SNOW_SHADE);
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    const light = 0.93 + 0.16 * Math.cos(rotation + (side + 0.5) * 2 * Math.PI / sides - 0.4);
    const upper = color.clone().multiplyScalar(light);
    body.quad(lower[next], lower[side], middle[side], middle[next], color.clone().multiplyScalar(light * 0.76), upper);
    body.quad(middle[next], middle[side], top[side], top[next], upper, color.clone().multiplyScalar(light * 1.15));
    body.triangle(top[next], top[side], tip, color.clone().multiplyScalar(light * 1.2));
    snow.triangle(aboveCrown(top[next]), aboveCrown(top[side]), aboveCrown(tip), SNOW_EDGE.clone().multiplyScalar(light));
  }
}

function buildBench(body: MeshBuilder, x: number, z: number) {
  body.box(x, 0.105, z, 0.67, 0.045, 0.205, TIMBER);
  body.box(x, 0.168, z - 0.093, 0.67, 0.105, 0.033, TIMBER);
  for (const leg of [-0.245, 0.245]) {
    body.box(x + leg, PARK_Y, z, 0.043, 0.112, 0.17, METAL);
  }
}

function buildPathLight(body: MeshBuilder, lights: MeshBuilder, x: number, z: number) {
  body.box(x, PARK_Y, z, 0.038, 0.56, 0.038, METAL);
  body.box(x, 0.56, z, 0.13, 0.032, 0.13, METAL);
  lights.box(x, 0.533, z, 0.079, 0.026, 0.079, BULB);
}

export function buildPark(body: MeshBuilder, lights: MeshBuilder, snow: MeshBuilder) {
  parkStrip(body, () => 87, (x) => streetDepth(x) + 1.87, PARK_Y, LAWN, PARK_EDGE);
  parkStrip(snow, () => 87, (x) => streetDepth(x) + 1.87, PARK_Y + 0.009, SNOW_LAWN, SNOW_EDGE);
  parkStrip(body, (x) => streetDepth(x) + 2.82, (x) => streetDepth(x) + 1.86, STREET_Y + 0.038, PAVING);
  parkStrip(body, (x) => parkPathDepth(x) + 0.51, (x) => parkPathDepth(x) - 0.51, PATH_Y, PAVING);
  parkStrip(body, (x) => gardenPathDepth(x) + 0.58, (x) => gardenPathDepth(x) - 0.58, PATH_Y, PAVING);
  for (let far = parkEntranceDepth; far < 46; far += 0.45) {
    const near = far + 0.45;
    const backX = entrancePathX(far);
    const frontX = entrancePathX(near);
    body.quad([backX - 0.54, PATH_Y + 0.003, far], [frontX - 0.54, PATH_Y + 0.003, near],
      [frontX + 0.54, PATH_Y + 0.003, near], [backX + 0.54, PATH_Y + 0.003, far], PAVING);
  }

  groundOval(body, parkPlaza.x, PATH_Y + 0.009, parkPlaza.z, 1.72, 1.19, PLAZA);

  const trees: readonly [x: number, z: number, height: number][] = [
    [-34.2, 9.5, 0.96], [-31.9, 10.1, 0.68], [-27.4, 9.45, 0.99], [-21.9, 10.01, 0.88],
    [-19.5, 8.5, 0.84], [-16.5, 10.05, 0.99], [-11.9, 9.45, 0.75], [-7.65, 10, 0.89],
    [-0.11, 9.95, 0.82], [3.8, 10.05, 0.95], [8.8, 10.9, 0.79], [13.1, 10.0, 0.96],
    [18.1, 9.7, 0.86], [22.1, 10.5, 0.97], [-17.2, 14.0, 1.01], [-14.45, 15.6, 0.91],
    [-11.8, 15.2, 1.11], [-10.2, 16.8, 0.83], [-7.1, 16.7, 0.93], [-3.1, 14.05, 0.69],
    [-1.4, 15.45, 0.90], [1.32, 16.15, 1.05], [4.5, 14.5, 0.91], [8.2, 15.0, 0.84],
    [-12.2, 20.7, 0.91], [-8.7, 22.9, 0.84], [4.2, 21.3, 0.93], [7.2, 24.3, 1.05],
    [-9.1, 28.1, 0.91], [-7.2, 29.8, 0.84], [2.8, 28.65, 0.81], [4.85, 30.1, 1.03],
    [-8.05, 37.25, 0.97], [-5.0, 38.8, 0.85], [4.1, 37.75, 0.92], [6.8, 39.05, 0.77],
    [-6.4, 44.25, 0.83], [3.7, 44.7, 0.91],
  ];
  trees.forEach(([x, z, height], index) => {
    if (!isNearSideStreet(x, z, 1.05)) buildTree(body, snow, x, z, height, index);
  });

  for (const x of [-21, -14.9, -8.7, 0.4, 6.8, 12.3]) {
    const z = parkPathDepth(x) + 0.83;
    if (!isNearSideStreet(x, z, 1.00)) buildBench(body, x, z);
  }
  for (const x of [-31, -23.8, -16.7, -11.0, -6.8, -0.5, 4.8, 10.8, 17.8, 23.8]) {
    const z = parkPathDepth(x) - 0.72;
    if (!isNearSideStreet(x, z, 0.95)) buildPathLight(body, lights, x, z);
  }
  for (const x of [-6.1, 2.9]) {
    buildBench(body, x, gardenPathDepth(x) + 0.87);
  }
  for (const x of [-11.4, -5.3, 3.7, 10.6]) {
    buildPathLight(body, lights, x, gardenPathDepth(x) - 0.78);
  }
}
