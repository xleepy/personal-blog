import { MathUtils } from 'three';
import { walkingPhase } from './walkingGait';

export const STREET_END = 42;
export const LANE_OFFSET = 0.57;
export const STREET_HALF_WIDTH = 1.05;
export const SIDEWALK_OFFSET = 1.51;
export const SIDEWALK_OUTSIDE = 1.88;
export const PARK_APRON_OUTSIDE = 2.82;
export const STREET_Y = 0.03;
export const SIDEWALK_Y = STREET_Y + 0.034;
export const CROSSING_X = -2.4;
export const LONGEST_CAR_HALF_LENGTH = 0.66;
export const LONGEST_CAR_HALF_WIDTH = 0.27;

export const STREET_LENGTH = 2 * STREET_END;

export type Direction = -1 | 1;
export type Signal = 'green' | 'amber' | 'red';

export function streetDepth(x: number) {
  return 5.3 + Math.sin(x * 0.16) * 0.92 + Math.sin(x * 0.065) * 0.8;
}

export function streetSlope(x: number) {
  return 0.1472 * Math.cos(x * 0.16) + 0.052 * Math.cos(x * 0.065);
}

export function streetHeading(x: number, direction: Direction) {
  return Math.atan2(-direction * streetSlope(x), direction);
}

export function boulevardVehiclePose(x: number, direction: Direction) {
  return {
    x, z: streetDepth(x) + direction * LANE_OFFSET,
    heading: streetHeading(x, direction), height: STREET_Y,
  };
}

const SIGNAL_PERIOD = 19;

export function redSecondsLeft(time: number) {
  const phase = time % SIGNAL_PERIOD;
  return phase >= 10 ? SIGNAL_PERIOD - phase : 0;
}

export function streetSignal(time: number): Signal {
  const phase = time % SIGNAL_PERIOD;
  if (phase < 8) {
    return 'green';
  }
  return phase < 10 ? 'amber' : 'red';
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

export function advanceWalkSegment({ distance, length, pace, delta }: {
  distance: number;
  length: number;
  pace: number;
  delta: number;
}) {
  if (distance >= length) {
    return { distance: length, speed: 0 };
  }
  const cruise = Math.min(pace, length / WALK_RAMP);
  const duration = length / cruise + WALK_RAMP;
  const rampDistance = cruise * WALK_RAMP / 2;
  const remaining = length - distance;
  // Recover the clock from progress so the same ramp works after a pause or weather change.
  let elapsed = distance / cruise + WALK_RAMP / 2;
  if (distance < rampDistance) {
    elapsed = Math.sqrt(2 * WALK_RAMP * distance / cruise);
  }
  if (remaining < rampDistance) {
    elapsed = duration - Math.sqrt(2 * WALK_RAMP * remaining / cruise);
  }
  return walkSegment(length, cruise, Math.min(duration, elapsed + delta));
}

export function walkRoundTrip({ start, end, pace, rest, offset }: {
  start: number;
  end: number;
  pace: number;
  rest: number;
  offset: number;
}, time: number) {
  const length = end - start;
  const duration = length / pace + WALK_RAMP;
  const leg = duration + rest;
  const lap = (time + offset) % (2 * leg);
  const returning = lap >= leg;
  const elapsed = returning ? lap - leg : lap;
  const completedDistance = returning ? length : 0;
  const movement = elapsed < duration ? walkSegment(length, pace, elapsed) : { distance: length, speed: 0 };
  const turn = MathUtils.smoothstep(elapsed, duration, leg);
  return {
    position: returning ? end - movement.distance : start + movement.distance,
    turnAngle: Math.PI * (Number(returning) + turn),
    stride: movement.speed / pace,
    phase: walkingPhase(movement.distance + completedDistance),
  };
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
    phase: walkingPhase(distance),
  };
}
