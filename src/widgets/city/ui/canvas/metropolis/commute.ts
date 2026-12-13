import { MathUtils } from 'three';
import { passengerCount } from './busStop';
import type { Resident } from './residents';
import { stopDestination, type StopConditions } from './shelter';
import { CROSSING_X, SIDEWALK_Y, STREET_END, streetDepth, streetSlope } from './street';
import { QUEUE_CAPACITY } from './transit';

// From the park fork, continue along the boulevard behind the queue when the stop is full.
// The return journey uses the regular bus, just like other trips outside the district.
export const WALK_TO_WORK = STREET_END - CROSSING_X;

export function commuteDestination(people: readonly Resident[], conditions: StopConditions) {
  if (passengerCount(people) >= QUEUE_CAPACITY) {
    return { kind: 'commute' } as const;
  }
  return stopDestination(people, conditions);
}

export function commutePose(distance: number) {
  const x = CROSSING_X + distance;
  const mergeLength = 1.4;
  const shift = 0.33;
  const lane = 2.46 - shift * MathUtils.smoothstep(distance, 0, mergeLength);
  // Follow the tangent of the smoothstep bend as well as the curve of the street.
  const t = MathUtils.clamp(distance / mergeLength, 0, 1);
  const slope = streetSlope(x) - shift * 6 * t * (1 - t) / mergeLength;
  return { x, z: streetDepth(x) + lane, heading: Math.atan(-slope), height: SIDEWALK_Y };
}
