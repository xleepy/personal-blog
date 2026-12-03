import { MathUtils } from 'three';

export const STREET_END = 42;
export const LANE_OFFSET = 0.57;
export const STREET_HALF_WIDTH = 1.05;
export const SIDEWALK_OFFSET = 1.51;
export const SIDEWALK_OUTSIDE = 1.88;
export const STREET_Y = 0.03;
export const CROSSING_X = -2.4;

export const STREET_LENGTH = 2 * STREET_END;
export const CAR_CLEARANCE = 1.65;
const BRAKING = 2.9;
const STARTING = 1.45;

export type Direction = -1 | 1;
export type Signal = 'green' | 'amber' | 'red';

export type Car = {
  id: number;
  direction: Direction;
  distance: number;
  speed: number;
  cruiseSpeed: number;
  braking: boolean;
  paint: number;
};

export function streetDepth(x: number) {
  return 5.3 + Math.sin(x * 0.16) * 0.92 + Math.sin(x * 0.065) * 0.8;
}

export function streetHeading(x: number, direction: Direction) {
  const slope = 0.1472 * Math.cos(x * 0.16) + 0.052 * Math.cos(x * 0.065);
  return Math.atan2(-direction * slope, direction);
}

export function streetSignal(time: number): Signal {
  const phase = time % 19;
  if (phase < 8) return 'green';
  return phase < 10 ? 'amber' : 'red';
}

export function carX(car: Car) {
  return car.direction * (car.distance - STREET_END);
}

export function createTraffic() {
  const directions = [1, -1] as const;
  return directions.map((direction, laneIndex) =>
    [-28, -20, -12, -4, direction === 1 ? 11 : 8, 25].map((position, index): Car => ({
      id: laneIndex * 6 + index,
      direction,
      distance: STREET_END + position + laneIndex * 3.2,
      speed: 2.1 + (index % 3) * 0.24,
      cruiseSpeed: 2.55 + ((index * 2 + laneIndex) % 4) * 0.24,
      braking: false,
      paint: (index + laneIndex * 3) % 6,
    })),
  );
}

export function advanceLane(lane: readonly Car[], signal: Signal, grip: number, delta: number, junction?: {
  turnId?: number;
  turnSpeed: number;
  occupiedAt?: number;
}): Car[] {
  const ordered = [...lane].sort((a, b) => a.distance - b.distance);
  return ordered.map((car, index) => {
    const leader = ordered[(index + 1) % ordered.length];
    const gap = MathUtils.euclideanModulo(leader.distance - car.distance, STREET_LENGTH) - CAR_CLEARANCE;
    const stopLine = STREET_END + car.direction * CROSSING_X - 1.35;
    const distanceToLine = stopLine - car.distance;
    const brakingDistance = car.speed ** 2 / (2 * BRAKING);
    const mustStop = signal === 'red' || (signal === 'amber' && brakingDistance <= distanceToLine);
    const distanceToStop = mustStop && distanceToLine >= -1e-8 ? Math.max(0, distanceToLine) : Infinity;
    const gapToJunction = junction?.occupiedAt === undefined ? Infinity
      : MathUtils.euclideanModulo(junction.occupiedAt - car.distance, STREET_LENGTH) - CAR_CLEARANCE;
    const room = Math.max(0, Math.min(gap, distanceToStop, gapToJunction));
    const cruise = junction?.turnId === car.id ? junction.turnSpeed : car.cruiseSpeed;
    const target = Math.min(cruise * grip, Math.sqrt(2 * BRAKING * room));
    const speed = car.speed + MathUtils.clamp(target - car.speed, -BRAKING * delta, STARTING * delta);
    const travel = Math.min(room, speed * delta);
    const nextDistance = car.distance + travel;
    return {
      ...car,
      distance: nextDistance >= STREET_LENGTH ? nextDistance - STREET_LENGTH : nextDistance,
      speed: travel / delta,
      braking: target < car.speed - 0.10 || distanceToStop < 0.12,
    };
  });
}

type Walker = {
  direction: Direction;
  sidewalk: Direction;
  pace: number;
  stop: number;
  rest: number;
  offset: number;
};

export const WALKERS: readonly Walker[] = [
  { direction: 1, sidewalk: 1, pace: 0.76, stop: -5.3, rest: 2.2, offset: 47.7 },
  { direction: -1, sidewalk: -1, pace: 0.83, stop: 3.2, rest: 1.3, offset: 43.0 },
  { direction: 1, sidewalk: -1, pace: 0.67, stop: 5.3, rest: 3.2, offset: 66.1 },
  { direction: -1, sidewalk: 1, pace: 0.69, stop: -7.5, rest: 1.7, offset: 66.6 },
  { direction: 1, sidewalk: 1, pace: 0.89, stop: -1.5, rest: 1.4, offset: 64.8 },
  { direction: -1, sidewalk: -1, pace: 0.70, stop: -2.6, rest: 2.3, offset: 51.3 },
  { direction: 1, sidewalk: -1, pace: 0.84, stop: 10, rest: 1.8, offset: 39.3 },
  { direction: -1, sidewalk: 1, pace: 0.79, stop: 6.1, rest: 2.7, offset: 36.5 },
  { direction: 1, sidewalk: 1, pace: 0.73, stop: -11, rest: 1.6, offset: 77.7 },
];

export const WALK_RAMP = 0.58;

export function walkSegment(length: number, pace: number, seconds: number) {
  const remaining = length / pace + WALK_RAMP - seconds;
  if (seconds < WALK_RAMP) {
    return { distance: pace * seconds ** 2 / (2 * WALK_RAMP), speed: pace * seconds / WALK_RAMP };
  }
  if (remaining < WALK_RAMP) {
    return { distance: length - pace * remaining ** 2 / (2 * WALK_RAMP), speed: pace * remaining / WALK_RAMP };
  }
  return { distance: pace * (seconds - WALK_RAMP / 2), speed: pace };
}

export function walkerPose(walker: Walker, time: number) {
  const firstLength = STREET_END + walker.stop * walker.direction;
  const firstDuration = firstLength / walker.pace + WALK_RAMP;
  const secondStart = firstDuration + walker.rest;
  const cycle = STREET_LENGTH / walker.pace + WALK_RAMP * 2 + walker.rest;
  const elapsed = (time + walker.offset) % cycle;
  let distance = firstLength;
  let speed = 0;
  if (elapsed < firstDuration) {
    ({ distance, speed } = walkSegment(firstLength, walker.pace, elapsed));
  } else if (elapsed >= secondStart) {
    const second = walkSegment(STREET_LENGTH - firstLength, walker.pace, elapsed - secondStart);
    distance += second.distance;
    speed = second.speed;
  }
  return {
    x: (distance - STREET_END) * walker.direction,
    stride: speed / walker.pace,
    phase: distance * 2 * Math.PI / 0.78,
  };
}
