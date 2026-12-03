import { MathUtils } from 'three';
import { CROSSING_X, WALK_RAMP, streetDepth, walkSegment } from './street';

export const PARK_WALKWAY_Y = 0.035;
export const parkPathDepth = (x: number) => 12.35 + Math.sin(x * 0.12) * 0.83;
export const gardenPathDepth = (x: number) => 33.65 + x * 0.047 + Math.sin(x * 0.115) * 1.18;
export const parkEntranceDepth = streetDepth(CROSSING_X) + 2.75;

export function entrancePathX(depth: number) {
  const offset = depth - parkEntranceDepth;
  return CROSSING_X - 4.65 * (1 - Math.exp(-offset * 0.25)) + Math.sin(offset * 0.23) * 0.55;
}

const plazaX = entrancePathX(12);
export const parkPlaza = { x: plazaX, z: parkPathDepth(plazaX) };

type Walk = {
  path: 'park' | 'garden' | 'entrance';
  start: number;
  end: number;
  pace: number;
  rest: number;
  offset: number;
  laneOffset: number;
};

export const PARK_WALKERS: readonly Walk[] = [
  { path: 'park', start: -12, end: 9.8, pace: 0.59, rest: 2.1, offset: 19.2, laneOffset: -0.36 },
  { path: 'park', start: -10.6, end: 12.4, pace: 0.62, rest: 1.4, offset: 55.8, laneOffset: -0.12 },
  { path: 'entrance', start: 9.1, end: 22.4, pace: 0.54, rest: 2.7, offset: 7.1, laneOffset: 0 },
  { path: 'park', start: -12.7, end: 8.3, pace: 0.47, rest: 1.6, offset: 9.8, laneOffset: 0.36 },
  { path: 'garden', start: -11.2, end: 8.1, pace: 0.60, rest: 2.4, offset: 49.4, laneOffset: -0.185 },
  { path: 'park', start: -8.7, end: 12.8, pace: 0.67, rest: 1.4, offset: 16.8, laneOffset: 0.12 },
  { path: 'garden', start: -10.5, end: 9.9, pace: 0.53, rest: 2.6, offset: 18.6, laneOffset: 0.185 },
];

function parkPoint(path: Walk['path'], position: number, lateral: number) {
  if (path === 'entrance') return { x: entrancePathX(position) - lateral, z: position };
  const depth = path === 'garden' ? gardenPathDepth : parkPathDepth;
  return { x: position, z: depth(position) + lateral };
}

export function parkWalkerPose(walk: Walk, time: number) {
  const { path, start, end, pace, rest, offset, laneOffset } = walk;
  const length = end - start;
  const duration = length / pace + WALK_RAMP;
  const leg = duration + rest;
  const lap = (time + offset) % (2 * leg);
  const returning = lap >= leg;
  const direction = returning ? -1 : 1;
  const elapsed = lap - (returning ? leg : 0);
  const movement = elapsed < duration ? walkSegment(length, pace, elapsed) : { distance: length, speed: 0 };
  const position = (returning ? end : start) + direction * movement.distance;
  const turn = MathUtils.smoothstep(elapsed, duration, leg);
  const point = parkPoint(path, position, laneOffset);
  const ahead = parkPoint(path, position + 0.04, laneOffset);
  return {
    ...point,
    heading: Math.atan2(point.z - ahead.z, ahead.x - point.x) + Math.PI * (Number(returning) + turn),
    stride: movement.speed / pace,
    phase: (movement.distance + (returning ? length : 0)) * 2 * Math.PI / 0.78,
  };
}
