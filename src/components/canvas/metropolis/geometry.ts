import { Color } from 'three';
import { HOMES, STREET_BLOCKS, TOWERS, buildingDepth, doorway, seed, type Tower } from './buildings';
import { WindowLayer } from './windows';
import { buildHills, buildPark } from './landscape';
import { MeshBuilder } from './meshBuilder';
import { buildRoadNetwork } from './roadGeometry';
import { isNearSideStreet } from './sideStreet';
import { setSnowCoordinates } from './snowSurface';
import { streetDepth } from './street';
import { buildSnowdrifts } from './winterPark';

const STEEL = ['#657c8e', '#687486', '#51697c', '#858698', '#82949d'].map((color) => new Color(color));
const GLASS = ['#385568', '#486476', '#5c7486'].map((color) => new Color(color));
const WINDOW_LIGHT = ['#ffd292', '#a8d7f0', '#f0e2bf'].map((color) => new Color(color));
const NEON = new Color('#6baebf');
const BEACON = new Color('#ec7c68');
const ROOF_SNOW = new Color('#e1eaf0');
const SNOW_CAP_HEIGHT = 0.048;

type CityLayers = { body: MeshBuilder; lights: MeshBuilder; snow: MeshBuilder; windows: WindowLayer };

function buildTower({ body, lights, snow, windows }: CityLayers, tower: Tower, index: number) {
  const [x, z, width, height, crown] = tower;
  const depth = buildingDepth(width, index);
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
  const windowFraction = banded ? 0.34 : 0.28;
  for (let floor = 0, y = baseHeight + 0.22; y < shaft - 0.25; floor++, y += floorSpacing) {
    if (banded) {
      body.quad([x - width * 0.47, y - 0.06, front], [x + width * 0.47, y - 0.06, front],
        [x + width * 0.47, y + 0.13, front], [x - width * 0.47, y + 0.13, front], GLASS[1]);
    }
    for (let column = 0; column < columns; column++) {
      const position = x - width * 0.44 + (column + 0.5) * (width * 0.88 / columns);
      const halfWindow = windowFraction * width / columns;
      const glass = GLASS[(floor + column + index) % GLASS.length];
      windows.add({
        building: index, floor, column, columns, glass, light: WINDOW_LIGHT[(index + floor) % WINDOW_LIGHT.length],
        x: position, y, z: front + 0.004, halfWindow,
      });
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

export function createMetropolisGeometry() {
  const layers: CityLayers = { body: new MeshBuilder(), lights: new MeshBuilder(), snow: new MeshBuilder(), windows: new WindowLayer() };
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
    if (isNearSideStreet(x, depth, Math.hypot(width, blockDepth) / 2)) {
      continue;
    }
    body.box(x, 0, depth, width, height, blockDepth, STEEL[index % STEEL.length]);
    if (index % 4 === 1) {
      body.box(x - width * 0.14, height, depth, width * 0.54, 0.36, 0.58, STEEL[4]);
    }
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
  for (const home of HOMES) {
    const { x, z } = doorway(home);
    body.box(x, 0, z, 0.58, 0.53, 0.025, GLASS[0]);
    lights.box(x, 0.52, z + 0.02, 0.52, 0.025, 0.035, WINDOW_LIGHT[0]);
  }
  body.box(0.20, 4.88, -3.92, 1.23, 0.32, 0.48, STEEL[1]);
  lights.box(0.20, 5.105, -3.665, 1.15, 0.038, 0.02, NEON);

  const kiosks = [-11.9, -8.2, -4.8, 0.7, 4.8, 8.1, 11.5];
  for (const [index, x] of kiosks.entries()) {
    const z = streetDepth(x) - 2.99;
    const width = 0.68 + seed(index + 25) * 0.7;
    body.box(x, 0, z, width, 0.65, 0.79, STEEL[(index + 2) % STEEL.length]);
    body.box(x, 0.62, z, width + 0.12, 0.06, 0.93, STEEL[1]);
    snow.box(x, 0.68, z, width + 0.10, SNOW_CAP_HEIGHT, 0.91, ROOF_SNOW);
    body.box(x, 0.20, z + 0.399, width * 0.68, 0.31, 0.015, GLASS[0]);
    lights.box(x, 0.40, z + 0.412, width * 0.59, 0.075, 0.021, WINDOW_LIGHT[index % WINDOW_LIGHT.length]);
  }

  buildPark(body, lights, snow);
  buildRoadNetwork(body, lights);
  buildSnowdrifts(snow);
  const snowSurface = snow.build();
  setSnowCoordinates(snowSurface);
  return { body: body.build(), lights: lights.build(), snow: snowSurface, windows: layers.windows.build() };
}
