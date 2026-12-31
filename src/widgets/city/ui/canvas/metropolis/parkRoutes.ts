import { CROSSING_X, streetDepth, walkRoundTrip } from './street';

export const PARK_WALKWAY_Y = 0.035;
export const parkPathDepth = (x: number) => 12.35 + Math.sin(x * 0.12) * 0.83;
export const gardenPathDepth = (x: number) => 33.65 + x * 0.047 + Math.sin(x * 0.115) * 1.18;
export const GARDEN_ENTRY = 12;
export const GARDEN_BENCHES = [-6.1, 2.9] as const;
export const gardenBenchDepth = (x: number) => gardenPathDepth(x) + 0.87;
export const PATH_SHRUBS = [-1.1, 1.75, 5.45] as const;
export const PARK_BENCHES = [-8.7, 0.4, 6.8];
export const benchDepth = (x: number) => parkPathDepth(x) + 0.83;
export const parkEntranceDepth = streetDepth(CROSSING_X) + 2.75;

export function entrancePathX(depth: number) {
  const offset = depth - parkEntranceDepth;
  return CROSSING_X - 4.65 * (1 - Math.exp(-offset * 0.25)) + Math.sin(offset * 0.23) * 0.55;
}

const plazaX = entrancePathX(12);
export const parkPlaza = { x: plazaX, z: parkPathDepth(plazaX) };

type Walk = {
  start: number;
  end: number;
  pace: number;
  rest: number;
  offset: number;
  laneOffset: number;
};

// Leave the near edge of the path for visitors turning into the seating bays.
export const PARK_WALKERS: readonly Walk[] = [
  { start: -11.2, end: 8.1, pace: 0.60, rest: 2.4, offset: 49.4, laneOffset: -0.32 },
  { start: -10.5, end: 9.9, pace: 0.53, rest: 2.6, offset: 18.6, laneOffset: 0.05 },
];

export function parkWalkerPose(walk: Walk, time: number, pathDepth = gardenPathDepth) {
  const { laneOffset } = walk;
  const { position, turnAngle, stride, phase } = walkRoundTrip(walk, time);
  const depth = pathDepth(position);
  return {
    x: position, z: depth + laneOffset,
    heading: Math.atan2(depth - pathDepth(position + 0.04), 0.04) + turnAngle,
    turnAngle,
    stride,
    phase,
  };
}
