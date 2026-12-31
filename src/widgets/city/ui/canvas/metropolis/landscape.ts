import { Color } from 'three';
import type { Season } from './appearance';
import { seed } from './buildings';
import type { CityLights } from './cityLights';
import type { MeshBuilder, Point } from './meshBuilder';
import {
  GARDEN_BENCHES, PARK_BENCHES, PARK_WALKWAY_Y, PATH_SHRUBS, benchDepth, entrancePathX,
  gardenBenchDepth, gardenPathDepth, parkEntranceDepth, parkPathDepth, parkPlaza,
} from './parkRoutes';
import { buildTree, isEvergreen } from './planting';
import type { PlantedSurfaces } from './plantingVisibility';
import { buildGardenBed, type ShrubBed } from './shrubBeds';
import { isNearSideStreet } from './sideStreet';
import { streetDepth } from './street';
import { buildBench, buildLitterBin } from './streetFurniture';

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

const LANDSCAPE = {
  spring: { lawn: '#8eb862', edge: '#a5c96d', foothill: '#74958c', summit: '#63838a' },
  summer: { lawn: '#669450', edge: '#83ae58', foothill: '#66887f', summit: '#557c81' },
  autumn: { lawn: '#999658', edge: '#b3ad68', foothill: '#928479', summit: '#7b8282' },
  winter: { lawn: '#9eae89', edge: '#b4bd91', foothill: '#849baa', summit: '#708999' },
};

export function buildHills(body: MeshBuilder, season: Season) {
  const { foothill, summit } = LANDSCAPE[season];
  ridge(body, FAR_RIDGE, '#79919f', '#8399aa');
  ridge(body, NEAR_RIDGE, foothill, summit);
}

const PARK_Y = 0.012;
const PATH_Y = PARK_WALKWAY_Y;
const PAVING = new Color('#c7b397');
const PLAZA = new Color('#cdbba4');
const SEAT_SHADE = new Color('#887a6b');
const JOINT = new Color('#a69582');
const METAL = new Color('#42545a');
const TIMBER = new Color('#c68750');
const BULB = new Color('#ffcb80');
const SNOW_LAWN = new Color('#c6d6e0');
const SNOW_EDGE = new Color('#dce7ed');
const SNOW_SHADE = new Color('#9eafb9');
const LAWN_END = 87;
const lawnStart = (x: number) => streetDepth(x) + 1.87;
const FALLEN_LEAVES = ['#d68737', '#bc5930', '#efb447', '#a6532a'].map((hue) => new Color(hue));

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

function groundOval(body: MeshBuilder, x: number, y: number, z: number, radiusX: number, radiusZ: number, color: Color, edge = color) {
  const sides = 12;
  const point = (index: number): Point => {
    const angle = index * 2 * Math.PI / sides;
    return [x + Math.cos(angle) * radiusX, y, z + Math.sin(angle) * radiusZ];
  };
  for (let index = 0; index < sides; index++) {
    body.triangle([x, y, z], point(index + 1), point(index), color, edge, edge);
  }
}

function scatterLeaves(body: MeshBuilder, x: number, z: number, index: number) {
  // Keep the leaves beneath the snow surface, even where the lawn is shaded.
  const y = PARK_Y + 0.006;
  for (let i = 0; i < 12; i++) {
    const key = index * 64 + i * 4;
    const px = x + (seed(key) - 0.5) * 1.35;
    const pz = z + (seed(key + 1) - 0.5) * 0.64;
    const width = 0.023 + seed(key + 2) * 0.072;
    const color = FALLEN_LEAVES[i % FALLEN_LEAVES.length];
    body.triangle([px - width, y, pz], [px, y, pz + width], [px + width, y, pz - 0.04], color);
  }
}

function buildPath(body: MeshBuilder, depth: (x: number) => number, halfWidth: number) {
  parkStrip(body, (x) => depth(x) + halfWidth, (x) => depth(x) - halfWidth, PATH_Y, PAVING);
  const y = PATH_Y + 0.001;
  for (let x = -18; x <= 18; x += 0.64) {
    const z = depth(x);
    body.quad([x, y, z + halfWidth], [x + 0.012, y, z + halfWidth],
      [x + 0.012, y, z - halfWidth], [x, y, z - halfWidth], JOINT);
  }
}

function buildSeating(body: MeshBuilder, snow: MeshBuilder, x: number, z: number) {
  // Extend the paving under the seat and its two approach aisles.
  body.quad([x - 0.75, PATH_Y, z + 0.54], [x + 0.75, PATH_Y, z + 0.54],
    [x + 0.75, PATH_Y - 0.001, z - 0.46], [x - 0.75, PATH_Y - 0.001, z - 0.46], PAVING);
  groundOval(body, x - 0.04, PATH_Y + 0.002, z + 0.03, 0.43, 0.16, SEAT_SHADE, PAVING);
  buildBench(body, { position: [x, PARK_Y, z], backDirection: -1, seat: TIMBER, supports: METAL, snow });
}

type GardenBed = [x: number, z: number, planting: ShrubBed];

function pathBed(x: number, planting: ShrubBed): GardenBed {
  return [x, parkPathDepth(x) - 0.94, planting];
}

const GARDEN_BEDS: GardenBed[] = [
  pathBed(-12.4, 'juniper'), pathBed(-9.7, 'grasses'), pathBed(-7.5, 'holly'), pathBed(PATH_SHRUBS[0], 'fir'),
  pathBed(PATH_SHRUBS[1], 'dogwood'), pathBed(PATH_SHRUBS[2], 'grasses'), pathBed(8.1, 'juniper'), pathBed(11.2, 'holly'),
  [-11, 13.4, 'fir'], [-9.45, 14.3, 'dogwood'], [-7.7, 14.65, 'juniper'], [-3.6, 15.3, 'holly'],
  [-1.45, 14.4, 'dogwood'], [-0.62, 14.75, 'grasses'], [1.7, 15.2, 'juniper'], [2.45, 14.95, 'fir'],
  [5.5, 15.1, 'holly'], [7.2, 15.95, 'grasses'], [9.3, 14.9, 'dogwood'],
  // Stagger the islands on the lawn, leaving a gap along the entrance path.
  [-10.8, 17.7, 'heather'], [-8.4, 18.45, 'juniper'], [-4.6, 18.25, 'dogwood'], [-0.85, 17.75, 'grasses'],
  [-11.2, 21.55, 'dogwood'], [-5.3, 22.8, 'heather'], [-1.4, 21.25, 'juniper'], [5.2, 22.1, 'thicket'],
  [-9.7, 25.7, 'holly'], [-4.9, 26.4, 'fir'], [-4.1, 26.1, 'juniper'], [1.65, 24.9, 'dogwood'],
  [6.8, 27.1, 'grasses'], [-5.75, 30.15, 'juniper'], [-0.75, 29.5, 'holly'], [4.1, 31.0, 'heather'],
  // Frame the near garden walk without planting in front of its benches.
  [-4.55, 34.6, 'grasses'], [1.35, 36.1, 'juniper'], [-2.9, 38.6, 'dogwood'],
  [-4.95, 41.8, 'thicket'], [-0.45, 41.25, 'heather'], [2.4, 43.1, 'fir'],
  [-3.35, 46.7, 'juniper'], [1.35, 48.8, 'grasses'],
];

function buildPathLight(body: MeshBuilder, lights: CityLights, x: number, z: number) {
  body.box(x, PARK_Y, z, 0.038, 0.56, 0.038, METAL);
  body.box(x, 0.56, z, 0.13, 0.032, 0.13, METAL);
  lights.lamp('park', [x, 0.516, z], [0.092, 0.044, 0.092], BULB);
}

type ParkLayers = PlantedSurfaces & { lights: CityLights; season: Season };

export function buildPark({ body, lights, snow, season, plantings }: ParkLayers) {
  const lawn = new Color(LANDSCAPE[season].lawn);
  const edge = new Color(LANDSCAPE[season].edge);
  parkStrip(body, () => LAWN_END, lawnStart, PARK_Y, lawn, edge);
  parkStrip(snow, () => LAWN_END, lawnStart, PARK_Y + 0.009, SNOW_LAWN, SNOW_EDGE);

  // Match each contact shadow to the underlying grass or snow gradient.
  function shadeLawn(x: number, z: number, radiusX: number, radiusZ: number) {
    const start = lawnStart(x);
    const amount = (z - start) / (LAWN_END - start);
    const grass = edge.clone().lerp(lawn, amount);
    const shade = grass.clone().multiplyScalar(0.52);
    const snowColor = SNOW_EDGE.clone().lerp(SNOW_LAWN, amount);
    groundOval(body, x, PARK_Y + 0.004, z, radiusX, radiusZ, shade, grass);
    groundOval(snow, x, PARK_Y + 0.014, z, radiusX, radiusZ, SNOW_SHADE, snowColor);
  }

  buildPath(body, parkPathDepth, 0.51);
  buildPath(body, gardenPathDepth, 0.58);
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
    [-1.8, 9.76, 0.82], [3.8, 10.05, 0.95], [8.8, 10.9, 0.79], [13.1, 10.0, 0.96],
    [18.1, 9.7, 0.86], [22.1, 10.5, 0.97], [-17.2, 14.0, 1.01], [-14.45, 15.6, 0.91],
    [-11.8, 15.2, 1.11], [-10.2, 16.8, 0.83], [-5.2, 16.7, 0.93], [-3.1, 14.05, 0.69],
    [-2.65, 16.45, 0.90], [8.7, 17.2, 1.05], [3.3, 14.5, 0.91], [8.2, 15.0, 0.84],
    [-12.2, 20.7, 0.91], [-8.7, 22.9, 0.84], [4.2, 21.3, 0.72], [7.2, 24.3, 1.05],
    [-9.1, 28.1, 0.91], [-7.2, 29.8, 0.84], [2.8, 28.65, 0.81], [4.85, 30.1, 1.03],
    [-8.05, 37.25, 0.97], [-5.0, 38.8, 0.85], [4.1, 37.75, 0.92], [6.8, 39.05, 0.77],
    [-6.4, 44.25, 0.83], [3.7, 44.7, 0.91],
  ];
  trees.forEach(([x, z, height], index) => {
    if (!isNearSideStreet(x, z, height * 0.56)) {
      shadeLawn(x, z, height * 0.34, height * 0.21);
      buildTree(body, snow, [x, PARK_Y, z], height * 1.24, index, season);
      if (season === 'autumn' && !isEvergreen(index)) {
        scatterLeaves(body, x, z, index);
      }
    }
  });

  if (season === 'autumn') {
    for (let z = parkEntranceDepth + 1; z < 44; z += 1.4) {
      const side = seed(z) > 0.5 ? 1 : -1;
      scatterLeaves(body, entrancePathX(z) + side * 0.83, z, z);
    }
  }
  for (const [x, z, planting] of GARDEN_BEDS) {
    plantings.push(() => {
      shadeLawn(x, z, 0.82, 0.31);
      buildGardenBed(body, snow, [x, PARK_Y, z], planting, season);
    });
  }
  for (const x of PARK_BENCHES) {
    // Leave both aisles beside the seats clear for arriving residents.
    shadeLawn(x + 0.94, benchDepth(x), 0.15, 0.12);
    buildLitterBin(body, [x + 0.95, PARK_Y, benchDepth(x)], TIMBER, METAL);
    buildPathLight(body, lights, x - 1.06, benchDepth(x) + 0.38);
  }
  for (const x of [-21, -14.9, ...PARK_BENCHES, 12.3]) {
    const z = benchDepth(x);
    if (!isNearSideStreet(x, z, 0.42)) {
      buildSeating(body, snow, x, z);
    }
  }
  for (const x of [-31, -23.8, -16.7, -11.0, -6.8, -0.5, 4.8, 10.8, 17.8, 23.8]) {
    const z = parkPathDepth(x) - 0.72;
    if (!isNearSideStreet(x, z, 0.11)) {
      buildPathLight(body, lights, x, z);
    }
  }
  for (const x of GARDEN_BENCHES) {
    buildSeating(body, snow, x, gardenBenchDepth(x));
  }
  for (const z of [15.9, 21.3, 26.8, 37, 42]) {
    buildPathLight(body, lights, entrancePathX(z) - 0.78, z);
  }
  for (const x of [-11.4, -5.3, 3.7, 10.6]) {
    buildPathLight(body, lights, x, gardenPathDepth(x) - 0.78);
  }
}
