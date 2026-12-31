import { MathUtils } from 'three';
import { preference } from './choices';
import {
  GARDEN_BENCHES, GARDEN_ENTRY, gardenBenchDepth, gardenPathDepth, PARK_WALKWAY_Y, parkPlaza,
} from './parkRoutes';
import { roundedPavementRoute, shortestTurn } from './residentRoutes';
import { WALK_RAMP, walkSegment, type Direction } from './street';
import { walkingPhase } from './walkingGait';

type Visit = { start: number; end: number; interruptedAt?: number };
type Show = Visit & { kind: 'music' | 'catch' };
export type Garden = {
  reading?: Visit;
  chess?: Visit;
  show?: Show;
};

type Conditions = {
  seed: number;
  time: number;
  localHour: number;
  weekend: boolean;
  daylight: number;
  raining: boolean;
  benchesWet: boolean;
  snowing?: boolean;
  snowCover: number | null;
  parkActivity: number;
};

const PACE = 0.67;
const TURN_SECONDS = 0.8;
const SEATING_SECONDS = 1.4;
const EARLY_ARRIVAL = 1.6;
const READER = GARDEN_BENCHES[0];
export const CHESS_BENCH = GARDEN_BENCHES[1];

function seatRoute(bench: number, side: Direction) {
  const x = bench + side * 0.17;
  const z = gardenBenchDepth(bench);
  const aisle = bench + side * 0.56;
  const entry = bench === READER ? -GARDEN_ENTRY : GARDEN_ENTRY;
  const path = Array.from({ length: 14 }, (_, i) => {
    const along = MathUtils.lerp(entry, aisle, i / 13);
    return { x: along, z: gardenPathDepth(along) + 0.435, height: PARK_WALKWAY_Y };
  });
  // Enter beside the armrest, then back up to sit facing the open lawn.
  const front = { x, z: z + 0.34, height: PARK_WALKWAY_Y };
  const walk = roundedPavementRoute([...path, { ...front, x: aisle }, front]);
  const duration = walk.length / PACE + WALK_RAMP;
  const turnAngle = shortestTurn(walk.pose(walk.length).heading, -Math.PI / 2);
  const seatedTurn = bench === READER ? 0.18 : -side * 0.42;
  return { walk, z, duration, turnAngle, seatedTurn };
}

const readingSeat = seatRoute(READER, -1);
const whiteSeat = seatRoute(CHESS_BENCH, -1);
const blackSeat = seatRoute(CHESS_BENCH, 1);
const SHOW_DELAY = { music: 3.2, catch: 2.2 };
const SETTLE_SECONDS = 0.7;
const THROW_SECONDS = 1.64;
const GAME_START = 2 * SHOW_DELAY.catch + SETTLE_SECONDS;

// Throw only after both children arrive and finish the last complete pass
// before either of them turns to leave. The catcher takes the ball home.
export function ballPass(show: Show, time: number) {
  const duration = show.end - show.start - 2 * GAME_START;
  const turns = Math.max(0, Math.floor(duration / THROW_SECONDS));
  const turn = MathUtils.clamp((time - show.start - GAME_START) / THROW_SECONDS, 0, turns);
  const flight = MathUtils.clamp((turn % 1 - 0.17) / 0.66, 0, 1);
  const along = Math.floor(turn) % 2 === 0 ? flight : 1 - flight;
  return { along, flight };
}

// An approaching group turns back together if rain starts. Reverse the clock
// through a one-second ease so nobody jumps forward onto the return leg.
function progressAt(visit: Visit, time: number) {
  const { start, end, interruptedAt } = visit;
  if (interruptedAt === undefined) {
    return { edge: Math.min(time - start, end - time), outbound: Number(time > (start + end) / 2), speed: 1 };
  }
  const elapsed = time - interruptedAt;
  const turn = Math.min(elapsed, 1);
  const edge = interruptedAt - start + turn * (1 - turn) - (elapsed - turn);
  return { edge, outbound: MathUtils.smoothstep(turn, 0, 1), speed: Math.abs(1 - 2 * turn) };
}

function facingAt(heading: number, turnAngle: number, turn: number, outbound: number) {
  // A half-turn has two equally short directions. Keep the one that passes
  // through the destination heading, even when rain reverses a partial turn.
  const reverse = turnAngle < 0 ? -Math.PI : Math.PI;
  return heading + MathUtils.lerp(reverse * outbound, turnAngle, turn);
}

// All times in a visit refer to the activity itself. The approach starts before
// it and the same route runs in reverse after it. The player on the far side
// passes behind the bench first and leaves last.
function atSeat(route: ReturnType<typeof seatRoute>, visit: Visit, time: number, early = 0) {
  const { edge, outbound, speed } = progressAt(visit, time);
  const progress = edge + early + SEATING_SECONDS;
  const seconds = route.duration + progress;
  if (seconds < 0) {
    return;
  }
  const moving = walkSegment(route.walk.length, PACE, Math.min(route.duration, seconds));
  const pose = route.walk.pose(moving.distance);
  const turn = MathUtils.smoothstep(progress, -0.5, 0.32);
  const step = MathUtils.smoothstep(progress, 0.32, SEATING_SECONDS);
  const heading = facingAt(pose.heading, route.turnAngle, turn, outbound) + route.seatedTurn * step;
  const sit = MathUtils.smoothstep(step, 0.32, 1);
  const direction = outbound > 0.5 ? -1 : 1;
  return {
    x: pose.x, z: MathUtils.lerp(pose.z, route.z, step), heading, height: PARK_WALKWAY_Y,
    phase: walkingPhase(direction * moving.distance - step * 0.34),
    stride: speed * (moving.speed / PACE + 0.43 * 4 * step * (1 - step)),
    sit,
  };
}

export function gardenSeats(garden: Garden, time: number) {
  return {
    reader: garden.reading && atSeat(readingSeat, garden.reading, time),
    white: garden.chess && atSeat(whiteSeat, garden.chess, time, EARLY_ARRIVAL),
    black: garden.chess && atSeat(blackSeat, garden.chess, time),
  };
}

// The stage is between the walking lanes and the flower beds. Stagger arrivals
// from the plaza so the listener at the rear can pass before the second stops.
export const LAWN_STAGE = { x: parkPlaza.x - 1.82, z: parkPlaza.z + 1.11 };
const { x: lawnX, z: lawnZ } = LAWN_STAGE;
const stage = [
  { x: lawnX, z: lawnZ, heading: -Math.PI / 2 },
  { x: lawnX - 0.72, z: lawnZ + 0.52, heading: 0 },
  { x: lawnX + 0.72, z: lawnZ + 0.52, heading: Math.PI },
];

function lawnVisitor(index: number, show: Show, time: number) {
  const spot = stage[index];
  const music = show.kind === 'music';
  const progress = progressAt(show, time);
  const edge = progress.edge - index * SHOW_DELAY[show.kind];
  const dx = spot.x - parkPlaza.x;
  const dz = spot.z - lawnZ;
  const length = Math.hypot(dx, dz);
  const duration = length / PACE + WALK_RAMP;
  const seconds = duration + edge + TURN_SECONDS;
  if (seconds < 0) {
    return;
  }
  const walk = walkSegment(length, PACE, Math.min(duration, seconds));
  const along = Math.atan2(-dz, dx);
  const turn = MathUtils.smoothstep(edge, -TURN_SECONDS, 0);
  let facing = spot.heading;
  if (index !== 0 && music) {
    facing = Math.atan2(dz, lawnX - spot.x);
  }
  return {
    x: parkPlaza.x + dx * walk.distance / length,
    z: lawnZ + dz * walk.distance / length,
    height: MathUtils.lerp(PARK_WALKWAY_Y, 0.018, MathUtils.smoothstep(walk.distance, 0.15, 0.65)),
    heading: facingAt(along, shortestTurn(along, facing), turn, progress.outbound),
    phase: walkingPhase(progress.outbound > 0.5 ? -walk.distance : walk.distance),
    stride: progress.speed * walk.speed / PACE,
    settled: MathUtils.smoothstep(edge, 0, SETTLE_SECONDS),
  };
}

export function lawnVisitors(show: Show, time: number) {
  return stage.map((_, index) => lawnVisitor(index, show, time));
}

const SEAT_TRAVEL = SEATING_SECONDS + Math.max(whiteSeat.duration + EARLY_ARRIVAL, blackSeat.duration);

const schedule = {
  show: { id: 0, travel: 5 },
  reading: { id: 1, travel: readingSeat.duration + SEATING_SECONDS },
  chess: { id: 2, travel: SEAT_TRAVEL },
};

function nextVisit(slot: keyof Garden, previous: Garden, conditions: Conditions, allowed: boolean): Visit | undefined {
  const { time, seed } = conditions;
  const visit = previous[slot];
  const { travel, id } = schedule[slot];
  if (visit && time < visit.end + travel + 4) {
    const delay = slot === 'show' && previous.show ? 2 * SHOW_DELAY[previous.show.kind] : 0;
    // On a change of weather, leave time to catch a ball already in flight.
    const finish = slot === 'show' && previous.show?.kind === 'catch' ? THROW_SECONDS + SETTLE_SECONDS : 1;
    if (allowed || visit.interruptedAt !== undefined || visit.end <= time + delay + finish) {
      return visit;
    }
    if (time < visit.start + delay) {
      return { ...visit, end: time + 1 + (time - visit.start), interruptedAt: time };
    }
    // Let listeners walk off in reverse order, keeping the path clear.
    return { ...visit, end: time + delay + finish };
  }
  if (!allowed) {
    return;
  }
  const round = Math.floor(time);
  const variation = preference(seed, id, round, 'stay');
  const start = time === 0 ? 5 - 10 * variation : time + travel;
  return { start, end: start + 24 + 14 * variation };
}

export function advanceGarden(previous: Garden, conditions: Conditions): Garden {
  const { localHour, weekend, daylight, parkActivity, raining, snowing, snowCover, benchesWet, seed } = conditions;
  const open = localHour >= 8 && localHour < 21 && daylight > 0.4 && parkActivity > 0.6
    && !raining && !snowing && (snowCover ?? 0) < 0.18;
  const reading = nextVisit('reading', previous, conditions, open && !benchesWet);
  const chess = nextVisit('chess', previous, conditions, open && !benchesWet && localHour >= 10);
  const gathering = open && (weekend || localHour >= 15);
  const visit = nextVisit('show', previous, conditions, gathering);
  if (reading === previous.reading && chess === previous.chess && visit === previous.show) {
    return previous;
  }
  if (!visit) {
    return { reading, chess };
  }
  if (previous.show && visit.start === previous.show.start) {
    return { reading, chess, show: { ...visit, kind: previous.show.kind } };
  }
  const firstSong = seed % 2 === 0 || !weekend;
  const playMusic = previous.show ? previous.show.kind === 'catch' : firstSong;
  const kind = playMusic ? 'music' : 'catch';
  return { reading, chess, show: { ...visit, kind } };
}
