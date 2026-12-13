import { MathUtils } from 'three';
import { storefrontSite } from './buildings';
import type { SidewalkWalker } from './sidewalkActivity';
import {
  STREET_END, STREET_Y, SIDEWALK_Y, STREET_HALF_WIDTH, WALK_RAMP,
  boulevardVehiclePose, streetDepth, streetSlope, walkerPose, walkSegment,
} from './street';
import { walkingPhase } from './walkingGait';

type Fare = 'pickup' | 'dropoff';
export type TaxiVisit =
  | { phase: 'approaching' }
  | { phase: 'stopped'; fare: Fare; startedAt: number; departAt: number }
  | { phase: 'departed' };

// Align the rear passenger door with the lobby entrance on the city side.
const lobby = storefrontSite(6);
const stopX = lobby.door - 0.17;
export const TAXI_STOP_DISTANCE = STREET_END - stopX;
const pullInLength = 2.4;
const pullInDepth = 0.12;

export function taxiPose(x: number) {
  const pose = boulevardVehiclePose(x, -1);
  const gap = x - stopX;
  const progress = Math.abs(gap) / pullInLength;
  if (progress >= 1) {
    return pose;
  }
  const slope = 6 * progress * (1 - progress) * Math.sign(gap) / pullInLength;
  const z = pose.z - pullInDepth * (1 - MathUtils.smoothstep(progress, 0, 1));
  const heading = Math.atan2(streetSlope(x) + pullInDepth * slope, -1);
  return { ...pose, z, heading };
}

const doorZ = taxiPose(stopX).z - 0.19;
const curbZ = streetDepth(lobby.door) - STREET_HALF_WIDTH;
const length = doorZ - lobby.front;
const pace = 0.82;
const duration = length / pace + WALK_RAMP;
const doorDelay = 0.32;

export function taxiFare(trip: number): Fare {
  return trip % 2 === 0 ? 'pickup' : 'dropoff';
}

// Predict the passenger's crossing of both walking lanes before opening the door.
export function taxiVisit(trip: number, time: number, walkers: readonly SidewalkWalker[], walkingRate: number): TaxiVisit {
  const fare = taxiFare(trip);
  for (const { walker, sidewalkOffset, time: clock } of walkers) {
    if (walker.sidewalk !== -1) {
      continue;
    }
    const z = streetDepth(lobby.door) + sidewalkOffset;
    const travel = fare === 'pickup' ? z - lobby.front : doorZ - z;
    const seconds = doorDelay + WALK_RAMP / 2 + travel / pace;
    const passing = walkerPose(walker, clock + seconds * walkingRate);
    if (Math.abs(passing.x - lobby.door) < 0.56) {
      return { phase: 'approaching' };
    }
  }
  return { phase: 'stopped', fare, startedAt: time, departAt: time + duration + doorDelay * 2 };
}

export function taxiPassengerPose(visit: TaxiVisit, time: number) {
  if (visit.phase !== 'stopped') {
    return null;
  }
  const elapsed = time - visit.startedAt - doorDelay;
  if (elapsed < 0 || elapsed > duration) {
    return null;
  }
  const { distance, speed } = walkSegment(length, pace, elapsed);
  const pickup = visit.fare === 'pickup';
  const z = pickup ? lobby.front + distance : doorZ - distance;
  const sit = MathUtils.smoothstep(z, curbZ - 0.11, doorZ);
  const curb = MathUtils.smoothstep(z, curbZ - 0.06, curbZ + 0.06);
  return {
    x: lobby.door, z, heading: pickup ? -Math.PI / 2 : Math.PI / 2,
    height: MathUtils.lerp(SIDEWALK_Y, STREET_Y, curb),
    phase: walkingPhase(distance), stride: speed / pace * (1 - sit), sit,
  };
}
