import { Color } from 'three';
import { buildHills, buildPark } from './landscape';
import { MeshBuilder } from './meshBuilder';
import { SIDE_STREET_HALF_WIDTH, cityStreet, isNearSideStreet, parkStreet, type SideStreet } from './sideStreet';
import {
  CROSSING_X, LANE_OFFSET, SIDEWALK_OFFSET, SIDEWALK_OUTSIDE, STREET_HALF_WIDTH, STREET_Y, streetDepth,
} from './street';
import { buildSnowdrifts } from './winterPark';

const STEEL = ['#657c8e', '#687486', '#51697c', '#858698', '#82949d'].map((color) => new Color(color));
const GLASS = ['#385568', '#486476', '#5c7486'].map((color) => new Color(color));
const WINDOW_LIGHT = ['#ffd292', '#a8d7f0', '#f0e2bf'].map((color) => new Color(color));
const NEON = new Color('#6baebf');
const BEACON = new Color('#ec7c68');
const ROOF_SNOW = new Color('#e1eaf0');
const SNOW_CAP_HEIGHT = 0.048;
const ASPHALT = new Color('#465360');
const ROAD_MARKING = new Color('#9caaaf');
const CURB = new Color('#687784');
const LAMP_POST = new Color('#4e616e');

type Tower = [x: number, z: number, width: number, height: number, crown: 'flat' | 'step' | 'spire'];
type CityLayers = { body: MeshBuilder; lights: MeshBuilder; snow: MeshBuilder };

const TOWERS: readonly Tower[] = [
  [-17.2, -5.5, 1.44, 2.8, 'flat'],
  [-18.55, -3.85, 1.9, 3.5, 'step'],
  [-13.55, -5.8, 1.4, 4.3, 'step'],
  [-12.5, -1.2, 1.45, 2.4, 'flat'],
  [-10.8, -1.9, 1.24, 4.2, 'step'],
  [-9.1, -2.4, 1.32, 3.2, 'flat'],
  [-7.8, -5.1, 1.85, 6.35, 'step'],
  [-5.9, -1.2, 1.28, 4.28, 'flat'],
  [-4.45, -4.48, 1.34, 7.1, 'spire'],
  [-2.9, -2.9, 1.53, 5.1, 'step'],
  [-0.88, -3.6, 1.94, 9.6, 'step'],
  [1.35, -4.5, 1.60, 8.18, 'spire'],
  [2.78, -2.15, 1.30, 4.55, 'flat'],
  [4.57, -5.3, 1.55, 6.85, 'step'],
  [6.45, -1.9, 1.71, 3.8, 'flat'],
  [8.40, -2.65, 1.42, 4.95, 'step'],
  [10.25, -2.3, 1.46, 3.78, 'spire'],
  [12.13, -1.55, 1.47, 2.76, 'flat'],
  [13.5, -1.2, 1.18, 1.8, 'flat'],
  [15.3, -4.1, 1.43, 3.45, 'step'],
  [17.12, -5.6, 1.60, 3.0, 'flat'],
];

const STREET_BLOCKS: readonly Tower[] = [
  [-12.0, 0.62, 2.08, 1.88, 'step'],
  [-8.7, 0.6, 2.28, 2.45, 'flat'],
  [-5.6, 0.52, 1.88, 2.06, 'flat'],
  [-2.0, 0.58, 2.2, 2.77, 'step'],
  [1.95, 0.37, 2.10, 2.95, 'step'],
  [5.2, 0.83, 2.36, 2.27, 'flat'],
  [8.9, 1.15, 2.03, 1.94, 'step'],
  [12.2, 0.58, 2.2, 1.76, 'flat'],
];

function seed(index: number) {
  const value = Math.sin(index * 92.681 + 33.71) * 43758.545;
  return value - Math.floor(value);
}

function buildTower({ body, lights, snow }: CityLayers, tower: Tower, index: number) {
  const [x, z, width, height, crown] = tower;
  const depth = width * (0.75 + seed(index + 11) * 0.48);
  const wall = STEEL[index % STEEL.length];
  const step = crown === 'step' ? height * 0.2 : 0;
  const shaft = height - step;
  const baseHeight = Math.min(0.57, height * 0.23);
  body.box(x, 0, z, width * 1.13, baseHeight, depth * 1.14, wall.clone().multiplyScalar(0.77));
  snow.box(x, baseHeight, z, width * 1.12, SNOW_CAP_HEIGHT, depth * 1.13, ROOF_SNOW);
  body.box(x, baseHeight * 0.8, z, width, shaft - baseHeight * 0.8, depth, wall);
  body.box(x, shaft - 0.10, z, width * 1.04, 0.13, depth * 1.04, wall.clone().multiplyScalar(1.28));
  snow.box(x, shaft + 0.03, z, width * 1.03, SNOW_CAP_HEIGHT, depth * 1.03, ROOF_SNOW);
  if (step) {
    const terraceHeight = shaft + step * 0.76;
    const terraceX = x - width * 0.08;
    const terraceZ = z - depth * 0.08;
    const rooftopX = x - width * 0.15;
    const rooftopZ = z - depth * 0.12;
    body.box(terraceX, shaft, terraceZ, width * 0.72, step * 0.76, depth * 0.77, wall);
    snow.box(terraceX, terraceHeight, terraceZ, width * 0.71, SNOW_CAP_HEIGHT, depth * 0.76, ROOF_SNOW);
    body.box(rooftopX, terraceHeight, rooftopZ, width * 0.47, step * 0.24, depth * 0.51, wall);
    snow.box(rooftopX, height, rooftopZ, width * 0.46, SNOW_CAP_HEIGHT, depth * 0.5, ROOF_SNOW);
  }
  if (crown === 'spire') {
    body.box(x, height, z, width * 0.47, 0.22, depth * 0.5, wall);
    snow.box(x, height + 0.22, z, width * 0.46, SNOW_CAP_HEIGHT, depth * 0.49, ROOF_SNOW);
    body.box(x - width * 0.11, height + 0.22, z, 0.04, 0.67, 0.04, wall);
    lights.box(x - width * 0.11, height + 0.88, z, 0.085, 0.07, 0.085, BEACON);
  }

  const front = z + depth / 2 + 0.003;
  const columns = Math.max(3, Math.round(width / 0.25));
  const floorSpacing = index % 4 === 1 ? 0.48 : 0.37;
  const banded = index % 4 === 0;
  for (let floor = 0, y = baseHeight + 0.22; y < shaft - 0.25; floor++, y += floorSpacing) {
    if (banded) {
      body.quad([x - width * 0.47, y - 0.06, front], [x + width * 0.47, y - 0.06, front],
        [x + width * 0.47, y + 0.13, front], [x - width * 0.47, y + 0.13, front], GLASS[1]);
    }
    for (let column = 0; column < columns; column++) {
      const position = x - width * 0.44 + (column + 0.5) * (width * 0.88 / columns);
      const halfWindow = (banded ? 0.34 : 0.28) * width / columns;
      const glass = GLASS[(floor + column + index) % GLASS.length];
      const windowFace = (mesh: MeshBuilder, faceZ: number, color: Color) => mesh.quad(
        [position - halfWindow, y, faceZ], [position + halfWindow, y, faceZ],
        [position + halfWindow, y + 0.13, faceZ], [position - halfWindow, y + 0.13, faceZ], color,
      );
      windowFace(body, front + 0.004, glass);
      if (seed(index * 149 + floor * 11 + column) > 0.65) {
        windowFace(lights, front + 0.009, WINDOW_LIGHT[(index + floor) % WINDOW_LIGHT.length]);
      }
    }
    if (!banded) {
      const left = x - width / 2 - 0.003;
      const right = x + width / 2 + 0.003;
      const back = z - depth * 0.35;
      const edge = z + depth * 0.35;
      body.quad([left, y, back], [left, y, edge], [left, y + 0.105, edge], [left, y + 0.105, back], GLASS[0]);
      body.quad([right, y, edge], [right, y, back], [right, y + 0.105, back], [right, y + 0.105, edge], GLASS[0]);
    }
  }
  if (index % 3 === 1) {
    const edge = x + width * 0.37;
    body.box(edge, baseHeight, front, 0.046, shaft - baseHeight, 0.025, wall.clone().multiplyScalar(1.35));
    lights.quad([edge - 0.025, shaft - 0.34, front + 0.024], [edge + 0.025, shaft - 0.34, front + 0.024],
      [edge + 0.025, shaft - 0.06, front + 0.024], [edge - 0.025, shaft - 0.06, front + 0.024], NEON);
  }
}

function streetStrip(body: MeshBuilder, from: number, to: number, near: number, far: number, y: number, color: Color) {
  for (let left = from; left < to; left += 0.32) {
    const right = Math.min(left + 0.32, to);
    const leftDepth = streetDepth(left);
    const rightDepth = streetDepth(right);
    body.quad([left, y, leftDepth + near], [right, y, rightDepth + near],
      [right, y, rightDepth + far], [left, y, leftDepth + far], color);
  }
}

function buildStreetLamp(body: MeshBuilder, lights: MeshBuilder, x: number, z: number) {
  body.box(x, STREET_Y, z, 0.045, 0.79, 0.045, LAMP_POST);
  body.box(x, 0.80, z + 0.07, 0.10, 0.044, 0.18, LAMP_POST);
  lights.box(x, 0.795, z + 0.11, 0.078, 0.032, 0.12, WINDOW_LIGHT[0]);
}

function buildStreet(body: MeshBuilder, lights: MeshBuilder) {
  const sidewalk = new Color('#76818a');
  streetStrip(body, -68, 51, STREET_HALF_WIDTH, -STREET_HALF_WIDTH, STREET_Y, ASPHALT);
  streetStrip(body, -68, 51, SIDEWALK_OUTSIDE, STREET_HALF_WIDTH, STREET_Y + 0.034, sidewalk);
  streetStrip(body, -68, 51, -STREET_HALF_WIDTH, -SIDEWALK_OUTSIDE, STREET_Y + 0.034, sidewalk);
  for (let x = -44; x < 42; x += 1.46) {
    const acrossJunction = x + 0.48 >= parkStreet.startX && x <= cityStreet.startX;
    if (!acrossJunction && Math.abs(x + 0.24 - CROSSING_X) > 0.90) {
      streetStrip(body, x, x + 0.48, 0.021, -0.021, STREET_Y + 0.003, ROAD_MARKING);
    }
  }
  for (let lane = -3; lane <= 3; lane++) {
    const center = lane * LANE_OFFSET / 2;
    streetStrip(body, CROSSING_X - 0.54, CROSSING_X + 0.54,
      center + 0.065, center - 0.065, STREET_Y + 0.004, ROAD_MARKING);
  }
  for (let x = -25; x < 25; x += 3.8) {
    const z = streetDepth(x) - SIDEWALK_OFFSET - 0.56;
    if (!isNearSideStreet(x, z, 0.94)) buildStreetLamp(body, lights, x, z);
  }
}

function paveSideStreet(body: MeshBuilder, street: SideStreet, { from, to, halfWidth, offset, color }: {
  from: number; to: number; halfWidth: number; offset: number; color: Color;
}) {
  const edge = (pose: ReturnType<SideStreet['poseAt']>, width: number): [number, number, number] =>
    [pose.x + Math.sin(pose.heading) * width, pose.height + offset, pose.z + Math.cos(pose.heading) * width];
  let previous = street.poseAt(from);
  for (let distance = from; distance < to; distance += 0.20) {
    const next = street.poseAt(Math.min(distance + 0.20, to));
    body.quad(edge(previous, halfWidth), edge(next, halfWidth), edge(next, -halfWidth), edge(previous, -halfWidth), color);
    previous = next;
  }
}

function buildSideStreet(body: MeshBuilder, street: SideStreet) {
  paveSideStreet(body, street, { from: 0.50, to: street.length, halfWidth: SIDE_STREET_HALF_WIDTH + 0.11, offset: -0.005, color: CURB });
  paveSideStreet(body, street, { from: 0, to: street.length, halfWidth: SIDE_STREET_HALF_WIDTH, offset: 0, color: ASPHALT });
  for (const stripe of [-0.31, -0.105, 0.10, 0.305]) {
    const from = street.crossing.distance + stripe;
    paveSideStreet(body, street, { from, to: from + 0.093, halfWidth: 0.54, offset: 0.006, color: ROAD_MARKING });
  }
}

export function createMetropolisGeometry() {
  const layers: CityLayers = { body: new MeshBuilder(), lights: new MeshBuilder(), snow: new MeshBuilder() };
  const { body, lights, snow } = layers;
  const terrain = [
    { depth: 125, color: new Color('#3c4c59'), snow: new Color('#96aabb') },
    { depth: 20, color: new Color('#384856'), snow: new Color('#a3bac7') },
    { depth: 7, color: new Color('#546773'), snow: new Color('#b6c8d3') },
    { depth: -8, color: new Color('#6e8596'), snow: new Color('#c7d7e2') },
    { depth: -105, color: new Color('#95afc0'), snow: new Color('#b0c6d3') },
  ];
  for (let index = 1; index < terrain.length; index++) {
    const near = terrain[index - 1];
    const far = terrain[index];
    body.quad([-215, 0, near.depth], [215, 0, near.depth], [215, 0, far.depth], [-215, 0, far.depth],
      near.color, far.color);
    snow.quad([-215, 0.006, near.depth], [215, 0.006, near.depth], [215, 0.006, far.depth], [-215, 0.006, far.depth],
      near.snow, far.snow);
  }

  buildHills(body);
  for (let index = 0; index < 23; index++) {
    const x = (index - 11.6) * 1.50;
    const depth = -8.7 - seed(index * 2) * 5.2;
    const width = 0.87 + seed(index * 3) * 1.1;
    const height = 0.78 + (0.85 + (1 - Math.abs(index - 11) / 11) * 2.1) * seed(index + 50);
    const blockDepth = 0.96 + seed(index + 14) * 0.9;
    if (isNearSideStreet(x, depth, SIDE_STREET_HALF_WIDTH + Math.hypot(width, blockDepth) / 2)) continue;
    body.box(x, 0, depth, width, height, blockDepth, STEEL[index % STEEL.length]);
    if (index % 4 === 1) body.box(x - width * 0.14, height, depth, width * 0.54, 0.36, 0.58, STEEL[4]);
  }

  for (const [district, center] of [-26, -19, 20, 27].entries()) {
    for (let block = 0; block < 7; block++) {
      const id = district * 7 + block;
      const x = center + (block - 3) * 1.03;
      const z = -13.6 - seed(id + 37) * 3.8;
      const height = 0.85 + seed(id + 83) * 1.48;
      body.box(x, 0, z, 0.68 + seed(id + 5) * 0.5, height, 0.98, STEEL[id % STEEL.length]);
    }
  }

  TOWERS.forEach((tower, index) => buildTower(layers, tower, index));
  STREET_BLOCKS.forEach((block, index) => buildTower(layers, block, TOWERS.length + index));
  body.box(0.20, 4.88, -3.92, 1.23, 0.32, 0.48, STEEL[1]);
  lights.box(0.20, 5.105, -3.665, 1.15, 0.038, 0.02, NEON);

  const kiosks = [-11.9, -8.2, -4.8, 0.7, 4.8, 8.1, 11.5];
  for (const [index, x] of kiosks.entries()) {
    const z = streetDepth(x) - 2.55;
    const width = 0.68 + seed(index + 25) * 0.7;
    body.box(x, 0, z, width, 0.65, 0.79, STEEL[(index + 2) % STEEL.length]);
    body.box(x, 0.62, z, width + 0.12, 0.06, 0.93, STEEL[1]);
    snow.box(x, 0.68, z, width + 0.10, SNOW_CAP_HEIGHT, 0.91, ROOF_SNOW);
    body.box(x, 0.20, z + 0.399, width * 0.68, 0.31, 0.015, GLASS[0]);
    lights.box(x, 0.40, z + 0.412, width * 0.59, 0.075, 0.021, WINDOW_LIGHT[index % WINDOW_LIGHT.length]);
  }

  buildStreet(body, lights);
  buildPark(body, lights, snow);
  buildSideStreet(body, parkStreet);
  buildSideStreet(body, cityStreet);
  for (const distance of [3.8, 6.5, 9.2]) {
    const { x, z, heading } = cityStreet.poseAt(distance);
    buildStreetLamp(body, lights, x - Math.sin(heading) * 0.94, z - Math.cos(heading) * 0.94);
  }
  buildSnowdrifts(snow);
  return { body: body.build(), lights: lights.build(), snow: snow.build() };
}
