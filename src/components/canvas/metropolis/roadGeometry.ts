import { Color } from 'three';
import { HOMES, doorway } from './buildings';
import type { MeshBuilder, Point } from './meshBuilder';
import {
  JUNCTION_LEFT, JUNCTION_RIGHT, JUNCTION_X, SIDE_STREET_HALF_WIDTH, SIDE_STREET_OUTER_EDGE,
  cityStreet, isNearSideStreet, parkStreet, type SideStreet,
} from './sideStreet';
import {
  CROSSING_X, LANE_OFFSET, PARK_APRON_OUTSIDE, SIDEWALK_OFFSET, SIDEWALK_OUTSIDE, SIDEWALK_Y,
  STREET_HALF_WIDTH, STREET_Y, streetDepth,
} from './street';
import { BUS_STOP } from './transit';
import { buildBench } from './streetFurniture';

const ASPHALT = new Color('#465360');
const ROAD_MARKING = new Color('#acb5bd');
const SIDEWALK = new Color('#76818a');
const PARK_PAVING = new Color('#81908b');
const CURB_HEIGHT = SIDEWALK_Y - STREET_Y;
const LAMP_POST = new Color('#4e616e');
const LAMP_LIGHT = new Color('#ffd292');
const STOP_BLUE = new Color('#387388');
const STOP_SIGN = new Color('#dbeaf2');
const STOP_MARKING = new Color('#bda96a');

type Pavement = { near: number; far: number; height: number; color: Color };

function boulevardSection(body: MeshBuilder, from: number, to: number, { near, far, height, color }: Pavement) {
  const leftDepth = streetDepth(from);
  const rightDepth = streetDepth(to);
  body.quad([from, height, leftDepth + near], [to, height, rightDepth + near],
    [to, height, rightDepth + far], [from, height, leftDepth + far], color);
}

function boulevardStrip(body: MeshBuilder, from: number, to: number, pavement: Pavement) {
  for (let left = from; left < to; left += 0.32) {
    boulevardSection(body, left, Math.min(left + 0.32, to), pavement);
  }
}

function buildStreetLamp(body: MeshBuilder, lights: MeshBuilder, x: number, z: number, ground = STREET_Y) {
  body.box(x, ground, z, 0.045, 0.79, 0.045, LAMP_POST);
  body.box(x, ground + 0.77, z + 0.07, 0.10, 0.044, 0.18, LAMP_POST);
  lights.box(x, ground + 0.765, z + 0.11, 0.078, 0.032, 0.12, LAMP_LIGHT);
}

function buildBoulevard(body: MeshBuilder, lights: MeshBuilder) {
  const asphalt = { near: STREET_HALF_WIDTH, far: -STREET_HALF_WIDTH, height: STREET_Y, color: ASPHALT };
  const walkways = [
    { near: SIDEWALK_OUTSIDE, far: STREET_HALF_WIDTH, height: SIDEWALK_Y, color: SIDEWALK },
    { near: -STREET_HALF_WIDTH, far: -SIDEWALK_OUTSIDE, height: SIDEWALK_Y, color: SIDEWALK },
    { near: PARK_APRON_OUTSIDE, far: SIDEWALK_OUTSIDE, height: SIDEWALK_Y, color: PARK_PAVING },
  ];

  boulevardStrip(body, -68, JUNCTION_LEFT, asphalt);
  // One quad gives both branch mouths the same curb edge as the boulevard.
  boulevardSection(body, JUNCTION_LEFT, JUNCTION_RIGHT, asphalt);
  boulevardStrip(body, JUNCTION_RIGHT, 51, asphalt);
  for (const walkway of walkways) {
    boulevardStrip(body, -68, JUNCTION_LEFT, walkway);
    boulevardStrip(body, JUNCTION_RIGHT, 51, walkway);
  }

  boulevardStrip(body, -12.9, 13.6, { near: -SIDEWALK_OUTSIDE, far: -3.58, height: SIDEWALK_Y, color: SIDEWALK });
  for (const home of HOMES) {
    const { x, z } = doorway(home);
    const length = streetDepth(x) - 2.6 - z;
    body.box(x, 0, z + length / 2, 0.76, SIDEWALK_Y - 0.001, length, SIDEWALK);
  }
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
  for (let x = -25; x < 25; x += 3.8) {
    const z = streetDepth(x) - SIDEWALK_OFFSET - 1.05;
    if (!isNearSideStreet(x, z, 0.13)) {
      buildStreetLamp(body, lights, x, z);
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

function buildSideStreet(body: MeshBuilder, street: SideStreet) {
  sideStreetStrip(body, street,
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

function buildBusStop(body: MeshBuilder) {
  const { x, signOffset } = BUS_STOP;
  const z = streetDepth(x) + signOffset;
  body.box(x, SIDEWALK_Y, z, 0.05, 0.93, 0.05, LAMP_POST);
  body.box(x, SIDEWALK_Y + 0.72, z, 0.29, 0.24, 0.055, STOP_BLUE);
  body.box(x, SIDEWALK_Y + 0.79, z + 0.032, 0.18, 0.094, 0.015, STOP_SIGN);
  body.box(x, SIDEWALK_Y + 0.833, z + 0.041, 0.133, 0.034, 0.009, STOP_BLUE);
  for (const wheel of [-0.059, 0.059]) {
    body.box(x + wheel, SIDEWALK_Y + 0.77, z + 0.032, 0.034, 0.032, 0.015, STOP_SIGN);
  }

  const benchX = x - 2.30;
  const benchZ = streetDepth(benchX) + 2.68;
  buildBench(body, { position: [benchX, SIDEWALK_Y, benchZ], backDirection: 1, seat: STOP_BLUE, supports: LAMP_POST });
  boulevardStrip(body, x - 2.13, x + 0.73, { near: 1.13, far: 1.07, height: SIDEWALK_Y + 0.002, color: STOP_MARKING });
}

export function buildRoadNetwork(body: MeshBuilder, lights: MeshBuilder) {
  buildBoulevard(body, lights);
  buildSideStreet(body, parkStreet);
  buildSideStreet(body, cityStreet);
  buildBusStop(body);
  for (const distance of [2.4, 5.2, 8]) {
    const { x, z, height } = cityStreet.roadPoseAt(distance, SIDE_STREET_OUTER_EDGE + 0.2);
    buildStreetLamp(body, lights, x, z, height);
  }
}
