import { Color, type Mesh } from 'three';
import { MeshBuilder, type Point } from './meshBuilder';
import { parkPathDepth, parkPlaza } from './parkRoutes';
import { isNearSideStreet } from './sideStreet';
import { streetDepth } from './street';

type Radius = [x: number, y: number, z: number];

const SNOW = new Color('#e1eaf1');
const PACKED_SNOW = new Color('#cadbe7');
const FIR = new Color('#405f53');
const BARK = new Color('#5f5244');
const GOLD = new Color('#ffd376');
const DECORATIONS = ['#d47067', '#dfb66a', '#8db7ce', '#dcba8c'].map((hue) => new Color(hue));
const COAL = new Color('#45515d');
const SCARF = new Color('#ba675e');
const CARROT = new Color('#d68952');

function ellipsoid(body: MeshBuilder, center: Point, radius: Radius, color: Color, hemisphere = false) {
  const sides = 10;
  const bands = hemisphere ? 3 : 6;
  const arc = hemisphere ? Math.PI / 2 : Math.PI;
  const point = (side: number, band: number): Point => {
    const azimuth = side * Math.PI * 2 / sides;
    const polar = band * arc / bands;
    return [
      center[0] + Math.cos(azimuth) * Math.sin(polar) * radius[0],
      center[1] + Math.cos(polar) * radius[1],
      center[2] + Math.sin(azimuth) * Math.sin(polar) * radius[2],
    ];
  };
  for (let band = 0; band < bands; band++) {
    for (let side = 0; side < sides; side++) {
      const shade = 0.95 + 0.13 * Math.cos((side + 0.5) * Math.PI * 2 / sides - 0.55) - band * 0.026;
      const paint = color.clone().multiplyScalar(shade);
      if (band === 0) {
        body.triangle(point(side + 1, 1), point(side, 1), point(0, 0), paint);
      } else if (!hemisphere && band === bands - 1) {
        body.triangle(point(0, bands), point(side, band), point(side + 1, band), paint);
      } else {
        body.quad(point(side + 1, band + 1), point(side, band + 1), point(side, band), point(side + 1, band), paint);
      }
    }
  }
}

export function buildSnowdrifts(snow: MeshBuilder) {
  for (const [index, x] of [-14.6, -11.9, -8.7, -5.8, -0.5, 3.2, 6.7, 9.5, 13.6, 18.1].entries()) {
    const z = streetDepth(x) + 3.18 + (index % 2) * 0.18;
    const width = 0.63 + (index % 3) * 0.22;
    if (!isNearSideStreet(x, z, width)) {
      ellipsoid(snow, [x, 0.019, z], [width, 0.13 + (index % 4) * 0.034, 0.27], PACKED_SNOW, true);
    }
  }
  // Keep the drifts clear of both approaches to every bench and the snowman.
  for (const [index, x] of [-10.2, -6.65, -1.32, 2.55, 8.53].entries()) {
    const z = parkPathDepth(x) + 1.15;
    ellipsoid(snow, [x, 0.019, z], [0.52 + (index % 3) * 0.15, 0.17 + (index % 2) * 0.054, 0.41], SNOW, true);
  }
}

const FIR_TIERS = [
  { y: 0.20, height: 0.89, radius: 0.69 },
  { y: 0.53, height: 0.88, radius: 0.55 },
  { y: 0.87, height: 0.78, radius: 0.40 },
  { y: 1.15, height: 0.68, radius: 0.27 },
];

function buildHolidayTree(body: MeshBuilder, lights: MeshBuilder) {
  const x = parkPlaza.x + 1.65;
  const z = parkPlaza.z - 1.49;
  body.box(x, 0.018, z, 0.15, 0.51, 0.15, BARK);
  for (const [index, tier] of FIR_TIERS.entries()) {
    const crown: Point = [x, tier.y + tier.height, z];
    for (let side = 0; side < 9; side++) {
      const angle = side * Math.PI * 2 / 9;
      const next = (side + 1) * Math.PI * 2 / 9;
      const paint = FIR.clone().multiplyScalar(1.02 + 0.18 * Math.cos(angle - 0.3) + index * 0.035);
      body.triangle(
        [x + Math.cos(next) * tier.radius, tier.y, z + Math.sin(next) * tier.radius],
        [x + Math.cos(angle) * tier.radius, tier.y, z + Math.sin(angle) * tier.radius],
        crown, paint,
      );
    }
    for (let ornament = 0; ornament < 8; ornament++) {
      const angle = (ornament + 0.28 * index) * Math.PI / 4;
      const radius = tier.radius * 0.74 + 0.023;
      const y = tier.y + tier.height * 0.23 + (ornament % 3 - 1) * 0.044;
      const px = x + Math.cos(angle) * radius;
      const pz = z + Math.sin(angle) * radius;
      const paint = DECORATIONS[(ornament + index) % DECORATIONS.length];
      body.box(px, y, pz, 0.049, 0.051, 0.049, paint);
      lights.box(px, y + 0.001, pz, 0.052, 0.053, 0.052, paint);
    }
  }
  ellipsoid(body, [x, 1.86, z], [0.088, 0.105, 0.058], GOLD);
  ellipsoid(lights, [x, 1.861, z], [0.090, 0.106, 0.06], GOLD);
}

export const SNOWMAN = { x: parkPlaza.x + 2.55, z: parkPlaza.z + 1.52 };

function buildSnowman() {
  const body = new MeshBuilder();
  const { x, z } = SNOWMAN;
  ellipsoid(body, [x, 0.22, z], [0.31, 0.23, 0.28], SNOW);
  const base = body.vertexCount;
  ellipsoid(body, [x, 0.51, z], [0.232, 0.202, 0.211], SNOW);
  const middle = body.vertexCount;
  ellipsoid(body, [x, 0.77, z], [0.165, 0.157, 0.16], SNOW);
  ellipsoid(body, [x, 0.661, z], [0.174, 0.042, 0.166], SCARF);
  body.box(x + 0.085, 0.504, z + 0.161, 0.077, 0.152, 0.031, SCARF);
  body.box(x - 0.01, 0.886, z, 0.36, 0.026, 0.32, COAL);
  body.box(x - 0.01, 0.912, z, 0.212, 0.097, 0.191, COAL);
  body.box(x - 0.01, 0.913, z, 0.217, 0.021, 0.195, SCARF);
  for (const side of [-1, 1]) {
    body.box(x + side * 0.058, 0.806, z + 0.144, 0.026, 0.027, 0.022, COAL);
  }
  for (const y of [0.43, 0.525]) {
    body.box(x, y, z + 0.206, 0.027, 0.028, 0.016, COAL);
  }
  body.box(x, 0.755, z + 0.177, 0.043, 0.038, 0.102, CARROT);
  body.box(x, 0.759, z + 0.235, 0.025, 0.025, 0.035, CARROT);
  const geometry = body.build();
  // Three complete snowballs, drawn with a single material and draw range.
  geometry.addGroup(0, base);
  geometry.addGroup(base, middle - base);
  geometry.addGroup(middle, body.vertexCount - middle);
  // Keep the top ball within reach of a standing park visitor.
  geometry.translate(-x, 0, -z).scale(0.61, 0.61, 0.61).translate(x, 0.015, z);
  return geometry;
}

export function updateSnowman(mesh: Mesh, stage: number) {
  mesh.visible = stage > 0;
  if (mesh.visible) {
    const section = mesh.geometry.groups[stage - 1];
    mesh.geometry.setDrawRange(0, section.start + section.count);
  }
}

export function createWinterPark() {
  const tree = new MeshBuilder();
  const lights = new MeshBuilder();
  buildHolidayTree(tree, lights);
  return { tree: tree.build(), lights: lights.build(), snowman: buildSnowman() };
}
