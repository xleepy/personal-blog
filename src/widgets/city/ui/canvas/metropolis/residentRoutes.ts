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

const chairs = cafeFurniture(storefrontSite(3));
export const CAFE_TABLE = chairs.table;
export const MARKET_BLOCK = 4;
export const market = storefrontSite(MARKET_BLOCK);
export const LOCAL_EXIT_CLEARANCE = 0.46;
const marketStop = { x: market.shopCenter - market.shopSpan * 0.25, z: market.front + 0.46, height: SIDEWALK_Y };

export function frontagePath(from: number, to: number, offset: number) {
  const steps = Math.ceil(Math.abs(to - from));
  const approach = Array.from({ length: steps }, (_, step) => pavement(MathUtils.lerp(from, to, step / steps), offset));
  return [...approach, pavement(to, offset)];
}

export function roundedPavementRoute(points: Point[]) {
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

  // Movement and spacing sample the same distance. Keep the curve sample private
  // so a sidestep can only change the caller's pose.
  const point = new Vector2();
  const tangent = new Vector2();
  let lastDistance: number | undefined;
  let heading = 0;
  return {
    length,
    distanceAt(index: number) {
      return distances[index];
    },
    pose(distance: number) {
      if (distance !== lastDistance) {
        const progress = MathUtils.clamp(distance / length, 0, 1);
        path.getPoint(progress, point);
        path.getTangent(progress, tangent);
        heading = Math.atan2(-tangent.y, tangent.x);
        lastDistance = distance;
      }
      return { x: point.x, z: point.y, height: SIDEWALK_Y, heading };
    },
  };
}

export function shortestTurn(from: number, to: number) {
  return MathUtils.euclideanModulo(to - from + Math.PI, 2 * Math.PI) - Math.PI;
}

function localRoute(entrance: { x: number; z: number }, place: LocalPlace, seat = 1) {
  const door = { ...entrance, height: SIDEWALK_Y };
  const cafe = place === 'cafe';
  const chair = seat === 0 ? chairs.left : chairs.right;
  const stop = cafe ? { ...chair, height: SIDEWALK_Y } : marketStop;
  // Enter from the pavement between the table and the chair, then back onto the seat.
  const facing = Math.sign(chairs.table.x - chair.x);
  const chairFront = { ...stop, x: stop.x + facing * 0.17 };
  const entranceX = cafe ? chairFront.x : stop.x;
  const approach = [door, ...frontagePath(door.x, entranceX, -2.04)];
  const exit = [...frontagePath(entranceX, door.x, -2.22), door];
  const outward = roundedPavementRoute(cafe ? [...approach, chairFront, stop] : [...approach, stop]);
  const inward = roundedPavementRoute(cafe ? [stop, chairFront, ...exit] : [stop, ...exit]);
  const stopAt = outward.length;
  const chairHeading = facing === 1 ? 0 : Math.PI;
  const arrivalHeading = cafe ? chairHeading : outward.pose(stopAt).heading;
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

export const LOCAL_ROUTES = HOMES.map((home) => {
  const entrance = doorway(home);
  return {
    cafe: [localRoute(entrance, 'cafe', 0), localRoute(entrance, 'cafe', 1)],
    market: localRoute(entrance, 'market'),
  };
});

// Colleagues reach the café from the same office entrance, then return to it.
const office = storefrontSite(1);
const officeDoor = { x: office.door, z: office.front };
export const LUNCH_ROUTES = [localRoute(officeDoor, 'cafe', 0), localRoute(officeDoor, 'cafe', 1)];

const BENCH_TURN_DISTANCE = 0.56;
const BENCH_PACE_FACTOR = 0.42;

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
  const entranceOut = entrance(-0.18);
  const entranceBack = entrance(0.18).reverse();
  const trailOut = trail(-0.18);
  const trailBack = trail(0.18).reverse();
  const outward = [fork, ...entranceOut, ...trailOut, aisle, front];
  const inward = [front, aisle, ...trailBack, ...entranceBack, fork];
  const points = [...outward, seat, ...inward];
  const path = route(points);
  const seatAt = path.distanceAt(outward.length);
  const approach = path.distanceAt(outward.length - 1);
  const leave = path.distanceAt(outward.length + 1);
  // Equal progress on a common path means two companions are abreast, even when
  // their benches are far apart. Measure the return leg from its shared end.
  const startOf = (section: Point[]) => path.distanceAt(points.indexOf(section[0]));
  const endOf = (section: Point[]) => path.distanceAt(points.indexOf(section[section.length - 1]));
  const plazaOut = endOf(entranceOut);
  const plazaBack = startOf(entranceBack);
  const trailStart = startOf(trailOut);
  const trailEnd = endOf(trailOut);
  const returnStart = startOf(trailBack);
  const returnEnd = endOf(trailBack);
  return {
    ...path, bench, seat: seatAt, approach, leave,
    paceAt(distance: number, pace: number) {
      const turning = Math.abs(distance - seatAt) < BENCH_TURN_DISTANCE;
      return turning ? pace * BENCH_PACE_FACTOR : pace;
    },
    secondsToSeat(pace: number, delta: number) {
      // The resident slows down on the first tick that starts inside the turn.
      const step = pace * delta;
      const stepsToTurn = Math.floor((seatAt - BENCH_TURN_DISTANCE) / step) + 1;
      const remaining = seatAt - stepsToTurn * step;
      const turningSteps = Math.ceil(remaining / (step * BENCH_PACE_FACTOR));
      return (stepsToTurn + turningSteps) * delta;
    },
    sharedPath(distance: number) {
      if (distance < plazaOut) {
        return { branch: 0, progress: distance, remaining: plazaOut - distance };
      }
      if (distance >= trailStart && distance < trailEnd) {
        return { branch: side, progress: distance, remaining: trailEnd - distance };
      }
      const progress = distance - path.length;
      if (distance >= returnStart && distance < returnEnd) {
        return { branch: side, progress, remaining: returnEnd - distance };
      }
      if (distance >= plazaBack) {
        return { branch: 0, progress, remaining: path.length - 1.5 - distance };
      }
    },
    pose(distance: number, alongside = 0) {
      const pose = path.pose(distance);
      if (alongside) {
        // Keep the offset perpendicular to the trail, including its diagonal approach.
        pose.x += Math.sin(pose.heading) * alongside;
        pose.z += Math.cos(pose.heading) * alongside;
      }
      const gap = Math.abs(distance - seatAt);
      const sit = 1 - MathUtils.smoothstep(gap, 0, 0.24);
      const turn = MathUtils.smoothstep(gap, 0.36, BENCH_TURN_DISTANCE);
      const along = distance < seatAt ? -seatSide : seatSide;
      if (gap < BENCH_TURN_DISTANCE) {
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
