import { CurvePath, LineCurve, MathUtils, QuadraticBezierCurve, Vector2 } from 'three';
import { HOMES, doorway, storefrontSite } from './buildings';
import { PARK_BENCHES, PARK_WALKWAY_Y, benchDepth, entrancePathX, parkEntranceDepth, parkPathDepth, parkPlaza } from './parkRoutes';
import { CROSSING_X, SIDEWALK_Y, STREET_Y, streetDepth } from './street';
import { cafeFurniture } from './streetFurniture';
import { QUEUE_CAPACITY, QUEUE_ENTRY_X, busCurb, curbPose, queuePosition } from './transit';

type Point = { x: number; z: number; height: number };
const pavement = (x: number, offset: number): Point => ({ x, z: streetDepth(x) + offset, height: SIDEWALK_Y });
const fork = pavement(CROSSING_X, 2.46);

function route(points: Point[]) {
  let length = 0;
  const segments = points.slice(1).map((end, index) => {
    const start = points[index];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const size = Math.hypot(dx, dz);
    const from = length;
    length += size;
    return { start, end, size, from, heading: Math.atan2(-dz, dx) };
  });
  return {
    length,
    distanceAt(point: number) {
      return segments[point]?.from ?? length;
    },
    pose(distance: number) {
      const segment = segments.findLast(({ from }) => distance >= from) ?? segments[0];
      const { start, end, size, from, heading } = segment;
      const t = MathUtils.clamp((distance - from) / size, 0, 1);
      return {
        x: MathUtils.lerp(start.x, end.x, t), z: MathUtils.lerp(start.z, end.z, t),
        height: MathUtils.lerp(start.height, end.height, t), heading,
      };
    },
  };
}

export const CROSSING_PACE = 1.22;

function homeRoute(home: (typeof HOMES)[number], returning: boolean) {
  const entrance = doorway(home);
  const lane = returning ? 1 : -1;
  const door = { x: entrance.x + lane * 0.16, z: entrance.z, height: SIDEWALK_Y };
  const x = CROSSING_X + lane * 0.21;
  const sidewalk = returning ? -2.31 : -1.99;
  const cityGate = pavement(x, sidewalk);
  const parkGate = pavement(x, 2.01);
  const approach = [door, pavement(door.x, sidewalk), cityGate];
  const crossing = [
    pavement(x, -1.06), { ...pavement(x, -0.98), height: STREET_Y },
    { ...pavement(x, 0.98), height: STREET_Y }, pavement(x, 1.06), parkGate,
  ];
  const points = [...approach, ...crossing, fork];
  if (returning) {
    points.reverse();
  }
  const path = route(points);
  const gate = path.distanceAt(points.indexOf(returning ? parkGate : cityGate));
  const clear = path.distanceAt(points.indexOf(returning ? cityGate : parkGate));
  return { ...path, gate, clear };
}

export const HOME_ROUTES = HOMES.map((home) => ({
  out: homeRoute(home, false), back: homeRoute(home, true),
}));

export type LocalPlace = 'cafe' | 'market';

const chair = cafeFurniture(storefrontSite(3)).right;
const market = storefrontSite(4);
const localStops = {
  cafe: { ...chair, height: SIDEWALK_Y },
  market: { x: market.shopCenter - market.shopSpan * 0.25, z: market.front + 0.46, height: SIDEWALK_Y },
};

function frontagePath(from: number, to: number, offset: number) {
  const steps = Math.ceil(Math.abs(to - from));
  const approach = Array.from({ length: steps }, (_, step) => pavement(MathUtils.lerp(from, to, step / steps), offset));
  return [...approach, pavement(to, offset)];
}

function roundedPavementRoute(points: Point[]) {
  const vertices = points.map(({ x, z }) => new Vector2(x, z));
  const path = new CurvePath<Vector2>();
  const distances = [0];
  let distance = 0;
  let start = vertices[0];
  for (let index = 1; index < vertices.length - 1; index++) {
    const vertex = vertices[index];
    const previous = vertices[index - 1];
    const next = vertices[index + 1];
    const incoming = vertex.distanceTo(previous);
    const outgoing = vertex.distanceTo(next);
    // Keep room for a bend at either end of a shared segment.
    const inset = Math.min(0.52, incoming / 2, outgoing / 2);
    const enter = vertex.clone().lerp(previous, inset / incoming);
    const leave = vertex.clone().lerp(next, inset / outgoing);
    if (!start.equals(enter)) {
      path.add(new LineCurve(start, enter));
      distance += start.distanceTo(enter);
    }
    const bend = new QuadraticBezierCurve(enter, vertex, leave);
    const length = bend.getLength();
    path.add(bend);
    distances.push(distance + length / 2);
    distance += length;
    start = leave;
  }
  path.add(new LineCurve(start, vertices[vertices.length - 1]));
  const length = path.getLength();
  distances.push(length);
  return {
    length,
    distanceAt(index: number) {
      return distances[index];
    },
    pose(distance: number) {
      const progress = MathUtils.clamp(distance / length, 0, 1);
      const point = path.getPoint(progress);
      const tangent = path.getTangent(progress);
      return { x: point.x, z: point.y, height: SIDEWALK_Y, heading: Math.atan2(-tangent.y, tangent.x) };
    },
  };
}

export function shortestTurn(from: number, to: number) {
  return MathUtils.euclideanModulo(to - from + Math.PI, 2 * Math.PI) - Math.PI;
}

function localRoute(home: (typeof HOMES)[number], place: LocalPlace) {
  const door = { ...doorway(home), height: SIDEWALK_Y };
  const stop = localStops[place];
  const cafe = place === 'cafe';
  // Enter from the pavement between the table and the chair, then back onto the seat.
  const chairFront = { ...stop, x: stop.x - 0.17 };
  const entranceX = cafe ? chairFront.x : stop.x;
  const approach = [door, ...frontagePath(door.x, entranceX, -2.04)];
  const exit = [...frontagePath(entranceX, door.x, -2.22), door];
  const outward = roundedPavementRoute(cafe ? [...approach, chairFront, stop] : [...approach, stop]);
  const inward = roundedPavementRoute(cafe ? [stop, chairFront, ...exit] : [stop, ...exit]);
  const stopAt = outward.length;
  const arrivalHeading = cafe ? Math.PI : outward.pose(stopAt).heading;
  const departureHeading = inward.pose(0).heading;
  const turn = shortestTurn(arrivalHeading, departureHeading);
  const chairTurnEnd = stopAt - 0.29;
  const chairTurnStart = chairTurnEnd - 0.4;
  const approachHeading = outward.pose(chairTurnStart).heading;
  const turnToTable = shortestTurn(approachHeading, arrivalHeading);
  const chairExitTurnEnd = 0.46;
  const turnFromTable = shortestTurn(arrivalHeading, inward.pose(chairExitTurnEnd).heading);
  const exitFrontage = cafe ? 2 : 1;
  const frontage = [
    [outward.distanceAt(1), outward.distanceAt(approach.length - 1)],
    [stopAt + inward.distanceAt(exitFrontage), stopAt + inward.distanceAt(exitFrontage + exit.length - 2)],
  ];
  function walkingPose(distance: number) {
    const leaving = distance - stopAt;
    if (leaving <= 0) {
      const pose = outward.pose(distance);
      if (!cafe || distance <= chairTurnStart) {
        return pose;
      }
      const progress = MathUtils.smoothstep(distance, chairTurnStart, chairTurnEnd);
      return { ...pose, heading: approachHeading + turnToTable * progress };
    }
    const pose = inward.pose(leaving);
    if (cafe && leaving <= chairExitTurnEnd) {
      const progress = MathUtils.smoothstep(leaving, 0.07, chairExitTurnEnd);
      return { ...pose, heading: arrivalHeading + turnFromTable * progress };
    }
    // At the market, turn away from the stall across the first steps.
    const progress = MathUtils.smoothstep(leaving, 0, 0.40);
    return { ...pose, heading: pose.heading - turn * (1 - progress) };
  }
  return {
    length: stopAt + inward.length,
    stopAt,
    canStopToTalk(distance: number) {
      const onFrontage = frontage.some(([from, to]) => distance > from + 0.55 && distance < to - 0.55);
      return onFrontage && Math.abs(walkingPose(distance).x - CROSSING_X) > 0.75;
    },
    pose(distance: number) {
      const pose = walkingPose(distance);
      if (!cafe) {
        return { ...pose, sit: 0, umbrella: 1 };
      }
      const gap = Math.abs(distance - stopAt);
      const sit = 1 - MathUtils.smoothstep(gap, 0, 0.18);
      return { ...pose, sit, umbrella: MathUtils.smoothstep(gap, 0.1, 0.53) };
    },
  };
}

export const LOCAL_ROUTES = HOMES.map((home) => ({
  cafe: localRoute(home, 'cafe'), market: localRoute(home, 'market'),
}));

function parkRoute(bench: number, seatSide: -1 | 1) {
  const benchX = PARK_BENCHES[bench];
  const side = Math.sign(benchX - parkPlaza.x);
  const aisleX = benchX + seatSide * 0.56;
  const entrance = (lane: number) => Array.from({ length: 17 }, (_, i) => {
    const z = MathUtils.lerp(parkEntranceDepth, parkPlaza.z, i / 16);
    return { x: entrancePathX(z) + lane, z, height: PARK_WALKWAY_Y };
  });
  const trail = (lane: number) => Array.from({ length: 21 }, (_, i) => {
    const x = MathUtils.lerp(parkPlaza.x + side * 0.52, aisleX, i / 20);
    return { x, z: parkPathDepth(x) + lane, height: PARK_WALKWAY_Y };
  });
  const seat = { x: benchX + seatSide * 0.17, z: benchDepth(benchX), height: PARK_WALKWAY_Y };
  // Approach the open front from the aisle beside the armrest. The last
  // short segment is walked backwards, facing away from the backrest.
  const front = { ...seat, z: seat.z + 0.36 };
  const aisle = { ...front, x: aisleX };
  const outward = [fork, ...entrance(-0.18), ...trail(-0.18), aisle, front];
  const inward = [front, aisle, ...trail(0.18).reverse(), ...entrance(0.18).reverse(), fork];
  const path = route([...outward, seat, ...inward]);
  const seatAt = path.distanceAt(outward.length);
  const approach = path.distanceAt(outward.length - 1);
  const leave = path.distanceAt(outward.length + 1);
  return {
    ...path, bench, seat: seatAt, approach, leave,
    pose(distance: number) {
      const pose = path.pose(distance);
      const gap = Math.abs(distance - seatAt);
      const sit = 1 - MathUtils.smoothstep(gap, 0, 0.24);
      const turn = MathUtils.smoothstep(gap, 0.36, 0.56);
      const along = distance < seatAt ? -seatSide : seatSide;
      if (gap < 0.56) {
        pose.heading = -Math.PI / 2 + along * turn * Math.PI / 2;
      }
      return { ...pose, sit };
    },
  };
}

export const PARK_ROUTES = PARK_BENCHES.flatMap((_, bench) => [parkRoute(bench, -1), parkRoute(bench, 1)]);

const approach = route([fork, pavement(QUEUE_ENTRY_X, 2.47), curbPose(QUEUE_ENTRY_X)]);

// Continue along the curved kerb. Distance here shares the boarding animation's x coordinate.
export const STOP_ROUTE = {
  sidewalkEntry: approach.distanceAt(1),
  curb: approach.length,
  queueDistance(place: number) {
    return approach.length + queuePosition(place) - QUEUE_ENTRY_X;
  },
  pose(distance: number) {
    if (distance < approach.length) {
      return approach.pose(distance);
    }
    return curbPose(QUEUE_ENTRY_X + distance - approach.length);
  },
};

export const EXIT_ROUTES = Array.from({ length: QUEUE_CAPACITY }, (_, place) => {
  const x = queuePosition(place);
  return route([curbPose(x), pavement(x, 2.06), pavement(CROSSING_X + 0.48, 2.07), fork]);
});

export const RETURN_ROUTE = route([
  { ...busCurb, height: SIDEWALK_Y }, pavement(busCurb.x + 0.32, 2.06),
  pavement(CROSSING_X + 0.48, 2.07), fork,
]);
