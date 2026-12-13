import { Color, Float32BufferAttribute, type BufferGeometry } from 'three';
import { STREET_BLOCKS } from './buildings';
import type { CityLights } from './cityLights';
import { MeshBuilder, type Point } from './meshBuilder';
import {
  JUNCTION_LEFT, JUNCTION_RIGHT, JUNCTION_X, SIDE_STREET_HALF_WIDTH, SIDE_STREET_OUTER_EDGE,
  cityDelivery, cityStreet, isNearSideStreet, parkStreet, type SideStreet,
} from './sideStreet';
import {
  CROSSING_X, LANE_OFFSET, PARK_APRON_OUTSIDE, SIDEWALK_OFFSET, SIDEWALK_OUTSIDE, SIDEWALK_Y,
  STREET_HALF_WIDTH, STREET_Y, streetDepth,
} from './street';
import { BUS_STOP, SHELTER_BENCH } from './transit';
import { buildBench } from './streetFurniture';

const ASPHALT = new Color('#465360');
const ROAD_MARKING = new Color('#acb5bd');
const SIDEWALK = new Color('#a69f98');
const PARK_PAVING = new Color('#baa996');
const CURB = new Color('#cac1ae');
const CURB_HEIGHT = SIDEWALK_Y - STREET_Y;

const LAMP_POST = new Color('#4e616e');
export const STREET_LAMP_LIGHT = new Color('#ffdb9c');
const SHELTER_LIGHT = new Color('#c5e1f1');

const STOP_BLUE = new Color('#387388');
const STOP_SIGN = new Color('#dbeaf2');
const STOP_MARKING = new Color('#bda96a');

type Pavement = { near: number; far: number; height: number; color: Color };
type RoadAnchor = { x: number; z: number };
type RoadReflection = RoadAnchor & { acrossX: number; acrossZ: number };
type RoadPuddle = RoadAnchor & { halfWidth: number; halfDepth: number };

function assignRoadAnchors<Anchor extends RoadAnchor>(
  road: BufferGeometry,
  attribute: string,
  anchors: readonly Anchor[],
  measure: (anchor: Anchor) => [number, number],
) {
  const { position } = road.attributes;
  const data = new Float32Array(position.count * 4);

  // All three vertices share an anchor. Puddles and lamp streaks are spaced so
  // their edges reach zero before the triangles assigned to their neighbors.
  for (let vertex = 0; vertex < position.count; vertex += 3) {
    const centerX = (position.getX(vertex) + position.getX(vertex + 1) + position.getX(vertex + 2)) / 3;
    const centerZ = (position.getZ(vertex) + position.getZ(vertex + 1) + position.getZ(vertex + 2)) / 3;

    let nearest = anchors[0];
    let nearestDistanceSquared = Infinity;
    for (const anchor of anchors) {
      const distanceSquared = (centerX - anchor.x) ** 2 + (centerZ - anchor.z) ** 2;
      if (distanceSquared < nearestDistanceSquared) {
        nearest = anchor;
        nearestDistanceSquared = distanceSquared;
      }
    }

    const attributes = [nearest.x, nearest.z, ...measure(nearest)];
    for (let corner = 0; corner < 3; corner++) {
      data.set(attributes, (vertex + corner) * 4);
    }
  }

  road.setAttribute(attribute, new Float32BufferAttribute(data, 4));
}

function roadPuddles(): RoadPuddle[] {
  // Keep the shapes along the curbs, clear of the main zebra and the junction mouth.
  const boulevard: [x: number, offset: number, halfWidth: number, halfDepth: number][] = [
    [-24.3, -0.55, 0.63, 0.32],
    [-20.8, 0.58, 0.49, 0.35],
    [-17.8, -0.61, 0.57, 0.31],
    [-12.6, 0.59, 0.60, 0.34],
    [-9.0, -0.60, 0.71, 0.35],
    [-5.7, 0.56, 0.47, 0.31],
    [-0.2, -0.56, 0.56, 0.33],
    [3.7, 0.60, 0.66, 0.34],
    [7.4, -0.57, 0.47, 0.31],
    [10.5, 0.56, 0.59, 0.36],
    [14.2, -0.63, 0.69, 0.29],
    [18.1, 0.56, 0.53, 0.34],
  ];

  const puddles = boulevard.map(([x, offset, halfWidth, halfDepth]) => ({
    x,
    z: streetDepth(x) + offset,
    halfWidth,
    halfDepth,
  }));

  const bends = [
    { street: parkStreet, distance: 5.7, across: 0.36, halfWidth: 0.32, halfDepth: 0.68 },
    { street: parkStreet, distance: 8.3, across: -0.32, halfWidth: 0.32, halfDepth: 0.58 },
    { street: parkStreet, distance: 11.6, across: 0.31, halfWidth: 0.32, halfDepth: 0.62 },
    { street: cityStreet, distance: 3.1, across: 0.32, halfWidth: 0.31, halfDepth: 0.59 },
    { street: cityStreet, distance: 6.7, across: -0.32, halfWidth: 0.30, halfDepth: 0.50 },
  ];
  for (const { street, distance, across, halfWidth, halfDepth } of bends) {
    const { x, z } = street.roadPoseAt(distance, across);
    puddles.push({ x, z, halfWidth, halfDepth });
  }

  return puddles;
}

function boulevardSection(body: MeshBuilder, from: number, to: number, { near, far, height, color }: Pavement) {
  const leftDepth = streetDepth(from);
  const rightDepth = streetDepth(to);
  body.quad(
    [from, height, leftDepth + near],
    [to, height, rightDepth + near],
    [to, height, rightDepth + far],
    [from, height, leftDepth + far],
    color,
  );
}

function boulevardStrip(body: MeshBuilder, from: number, to: number, pavement: Pavement) {
  for (let left = from; left < to; left += 0.32) {
    boulevardSection(body, left, Math.min(left + 0.32, to), pavement);
  }
}

function buildStreetLamp(body: MeshBuilder, lights: CityLights, x: number, z: number, ground = STREET_Y) {
  body.box(x, ground, z, 0.045, 0.79, 0.045, LAMP_POST);
  body.box(x, ground + 0.77, z + 0.07, 0.10, 0.044, 0.18, LAMP_POST);
  lights.lamp('street', [x, ground + 0.73, z + 0.11], [0.09, 0.04, 0.13], STREET_LAMP_LIGHT);
}

function buildBoulevard(body: MeshBuilder, lights: CityLights, road: MeshBuilder, reflections: RoadReflection[]) {
  const asphalt = { near: STREET_HALF_WIDTH, far: -STREET_HALF_WIDTH, height: STREET_Y, color: ASPHALT };
  const walkways = [
    { near: SIDEWALK_OUTSIDE, far: STREET_HALF_WIDTH, height: SIDEWALK_Y, color: SIDEWALK },
    { near: -STREET_HALF_WIDTH, far: -SIDEWALK_OUTSIDE, height: SIDEWALK_Y, color: SIDEWALK },
    { near: PARK_APRON_OUTSIDE, far: SIDEWALK_OUTSIDE, height: SIDEWALK_Y, color: PARK_PAVING },
  ];

  boulevardStrip(road, -68, JUNCTION_LEFT, asphalt);
  // One quad gives both branch mouths the same curb edge as the boulevard.
  boulevardSection(road, JUNCTION_LEFT, JUNCTION_RIGHT, asphalt);
  boulevardStrip(road, JUNCTION_RIGHT, 51, asphalt);
  for (const walkway of walkways) {
    boulevardStrip(body, -68, JUNCTION_LEFT, walkway);
    boulevardStrip(body, JUNCTION_RIGHT, 51, walkway);
  }

  for (const side of [-1, 1]) {
    const edge = side * (STREET_HALF_WIDTH + 0.035);
    const curb = { near: edge + 0.034, far: edge - 0.034, height: SIDEWALK_Y + 0.001, color: CURB };
    boulevardStrip(body, -24, JUNCTION_LEFT, curb);
    boulevardStrip(body, JUNCTION_RIGHT, 24, curb);
  }

  // A continuous apron connects the recessed storefronts to the curved pavement.
  boulevardStrip(body, -13.3, 13.6, { near: -SIDEWALK_OUTSIDE, far: -6.4, height: SIDEWALK_Y, color: SIDEWALK });

  for (let x = -44; x < 42; x += 1.46) {
    const atJunction = x + 0.48 >= JUNCTION_LEFT && x <= JUNCTION_RIGHT;
    const atCrosswalk = Math.abs(x + 0.24 - CROSSING_X) <= 0.90;
    if (atJunction || atCrosswalk) {
      continue;
    }
    boulevardStrip(body, x, x + 0.48, { near: 0.021, far: -0.021, height: STREET_Y + 0.003, color: ROAD_MARKING });
  }

  for (let lane = -3; lane <= 3; lane++) {
    const center = lane * LANE_OFFSET / 2;
    boulevardStrip(body, CROSSING_X - 0.54, CROSSING_X + 0.54,
      { near: center + 0.065, far: center - 0.065, height: STREET_Y + 0.004, color: ROAD_MARKING });
  }

  // Place posts in the gaps between shops, clear of the doorway paths and open umbrellas.
  const gaps = STREET_BLOCKS.slice(1).map(({ x, width }, i) => {
    const previous = STREET_BLOCKS[i];
    return (previous.x + previous.width / 2 + x - width / 2) / 2;
  });
  for (const x of [-25, -21.2, -17.4, ...gaps, 14.5, 18.3, 22.1]) {
    const z = streetDepth(x) - 3.15;
    if (!isNearSideStreet(x, z, 0.13)) {
      buildStreetLamp(body, lights, x, z);
      reflections.push({ x, z: streetDepth(x) - 0.43, acrossX: 0, acrossZ: 1 });
    }
  }
}

function sideStreetStrip(body: MeshBuilder, street: SideStreet, { from, left, right, rise, color }: {
  from: number;
  left: number;
  right: number;
  rise: number;
  color: Color;
}) {
  const [first, second] = street.direction === 1 ? [left, right] : [right, left];
  function edge(distance: number, across: number): Point {
    const pose = street.roadPoseAt(distance, across);
    return [pose.x, pose.height + rise, pose.z];
  }

  let previousFirst = edge(from, first);
  let previousSecond = edge(from, second);
  for (let distance = from; distance < street.roadLength; distance += 0.20) {
    const end = Math.min(distance + 0.20, street.roadLength);
    const nextFirst = edge(end, first);
    const nextSecond = edge(end, second);
    body.quad(previousFirst, nextFirst, nextSecond, previousSecond, color);
    previousFirst = nextFirst;
    previousSecond = nextSecond;
  }
}

function buildSideStreet(body: MeshBuilder, road: MeshBuilder, street: SideStreet) {
  sideStreetStrip(road, street,
    { from: 0, left: SIDE_STREET_HALF_WIDTH, right: -SIDE_STREET_HALF_WIDTH, rise: 0, color: ASPHALT });
  sideStreetStrip(body, street, {
    from: street.sidewalkStart, left: SIDE_STREET_OUTER_EDGE, right: SIDE_STREET_HALF_WIDTH, rise: CURB_HEIGHT, color: SIDEWALK,
  });
  sideStreetStrip(body, street, {
    from: street.sidewalkStart, left: -SIDE_STREET_HALF_WIDTH, right: -SIDE_STREET_OUTER_EDGE, rise: CURB_HEIGHT, color: SIDEWALK,
  });

  const edges = [SIDEWALK_OFFSET - 0.29, SIDEWALK_OFFSET + 0.29].map((edge) => edge * street.direction);
  const near = Math.max(...edges);
  const far = Math.min(...edges);
  for (const offset of [-0.48, -0.24, 0, 0.24, 0.48]) {
    const x = JUNCTION_X + offset;
    boulevardStrip(body, x - 0.062, x + 0.062, { near, far, height: STREET_Y + 0.004, color: ROAD_MARKING });
  }
}

function buildShelter(body: MeshBuilder, lights: CityLights, snow: MeshBuilder) {
  const { x, z } = SHELTER_BENCH;
  const roof = SIDEWALK_Y + 0.82;
  const timber = new Color('#ba8151');
  const trim = new Color('#82a9af');
  buildBench(body, { position: [x, SIDEWALK_Y, z], backDirection: 1, seat: timber, supports: LAMP_POST });
  for (const side of [-1, 1]) {
    const post = x + side * 0.55;
    body.box(post, SIDEWALK_Y, z + 0.13, 0.035, 0.82, 0.035, LAMP_POST);
    body.box(post, roof - 0.035, z, 0.036, 0.035, 0.45, LAMP_POST);
  }
  body.box(x, roof, z, 1.25, 0.043, 0.49, LAMP_POST);
  body.box(x, roof + 0.009, z + 0.246, 1.21, 0.024, 0.006, trim);
  lights.lamp('shelter', [x, roof - 0.03, z + 0.22], [0.97, 0.03, 0.024], SHELTER_LIGHT);
  snow.box(x, roof + 0.043, z, 1.24, 0.035, 0.48, new Color('#e1eaf0'));

  const timetableX = x - 0.48;
  body.box(timetableX, SIDEWALK_Y + 0.32, z + 0.13, 0.18, 0.35, 0.04, STOP_BLUE);
  for (const rise of [0.38, 0.43, 0.48, 0.56]) {
    body.box(timetableX, SIDEWALK_Y + rise, z + 0.151, 0.115, 0.018, 0.005, STOP_SIGN);
  }
}

function buildBusStop(body: MeshBuilder, lights: CityLights, snow: MeshBuilder) {
  const { x, signOffset } = BUS_STOP;
  const z = streetDepth(x) + signOffset;
  body.box(x, SIDEWALK_Y, z, 0.05, 0.93, 0.05, LAMP_POST);
  body.box(x, SIDEWALK_Y + 0.72, z, 0.29, 0.24, 0.055, STOP_BLUE);
  body.box(x, SIDEWALK_Y + 0.79, z + 0.032, 0.18, 0.094, 0.015, STOP_SIGN);
  body.box(x, SIDEWALK_Y + 0.833, z + 0.041, 0.133, 0.034, 0.009, STOP_BLUE);
  for (const wheel of [-0.059, 0.059]) {
    body.box(x + wheel, SIDEWALK_Y + 0.77, z + 0.032, 0.034, 0.032, 0.015, STOP_SIGN);
  }

  buildShelter(body, lights, snow);
  boulevardStrip(body, x - 2.13, x + 0.73, { near: 1.13, far: 1.07, height: SIDEWALK_Y + 0.002, color: STOP_MARKING });
}

function buildLoadingBay(body: MeshBuilder) {
  const { stopDistance, stopPose: { x, z, heading } } = cityDelivery;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  function point(along: number, across: number): Point {
    const rise = cityStreet.poseAt(stopDistance + along).height + 0.004;
    return [x + along * cos + across * sin, rise, z - along * sin + across * cos];
  }
  for (const [from, to] of [[-1.10, -0.83], [0.54, 0.81]]) {
    body.quad(point(from, 0.32), point(to, 0.32), point(to, 0.29), point(from, 0.29), STOP_MARKING);
    body.quad(point(from, -0.29), point(to, -0.29), point(to, -0.32), point(from, -0.32), STOP_MARKING);
  }
  for (const from of [-1.10, 0.78]) {
    const to = from + 0.03;
    body.quad(point(from, 0.32), point(to, 0.32), point(to, -0.32), point(from, -0.32), STOP_MARKING);
  }
}

export function buildRoadNetwork(body: MeshBuilder, lights: CityLights, snow: MeshBuilder) {
  const road = new MeshBuilder();
  const reflections: RoadReflection[] = [];
  buildBoulevard(body, lights, road, reflections);
  buildSideStreet(body, road, parkStreet);
  buildSideStreet(body, road, cityStreet);
  buildBusStop(body, lights, snow);
  buildLoadingBay(body);
  for (const distance of [2.4, 5.2, 8]) {
    const { x, z, height } = cityStreet.roadPoseAt(distance, SIDE_STREET_OUTER_EDGE + 0.2);
    buildStreetLamp(body, lights, x, z, height);
    // Put the reflection on the asphalt by the lamp, beyond the raised pavement.
    const pool = cityStreet.roadPoseAt(distance, SIDE_STREET_HALF_WIDTH * 0.56);
    const acrossLength = Math.hypot(pool.x - x, pool.z - z);
    reflections.push({ x: pool.x, z: pool.z, acrossX: (pool.x - x) / acrossLength, acrossZ: (pool.z - z) / acrossLength });
  }
  const asphalt = road.build();
  assignRoadAnchors(asphalt, 'lampReflection', reflections, ({ acrossX, acrossZ }) => [acrossX, acrossZ]);
  assignRoadAnchors(asphalt, 'puddlePatch', roadPuddles(), ({ halfWidth, halfDepth }) => [halfWidth, halfDepth]);
  return asphalt;
}
