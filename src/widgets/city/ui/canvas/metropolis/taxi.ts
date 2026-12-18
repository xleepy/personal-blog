import { MathUtils } from 'three';
import { APARTMENTS_PER_HOME, HOMES, doorway, storefrontSite } from './buildings';
import { frontagePath, roundedPavementRoute } from './residentRoutes';
import type { Resident } from './residents';
import type { SidewalkWalker } from './sidewalkActivity';
import type { LaneTraffic } from './traffic';
import {
  STREET_END, STREET_Y, SIDEWALK_Y, STREET_HALF_WIDTH, WALK_RAMP,
  advanceWalkSegment, boulevardVehiclePose, streetDepth, streetSlope, walkerPose, walkSegment,
} from './street';
import { walkingPhase } from './walkingGait';

type Fare = 'pickup' | 'dropoff';
export type TaxiVisit =
  | { phase: 'approaching' }
  | { phase: 'stopped'; fare: Fare; startedAt: number; departAt: number; residentId?: number }
  | { phase: 'departed' };

export type TaxiHomeActivity = { kind: 'taxiHome' };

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
export function taxiVisit(
  trip: number, time: number, walkers: readonly SidewalkWalker[], walkingRate: number, residents: readonly Resident[] = [],
): TaxiVisit {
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
  const visit = { phase: 'stopped', fare, startedAt: time, departAt: time + duration + doorDelay * 2 } as const;
  if (fare === 'pickup') {
    return visit;
  }
  const passenger = residents.find(({ activity }) =>
    activity.kind === 'away' && activity.byTaxi && activity.until <= time,
  );
  return passenger ? { ...visit, residentId: passenger.id } : visit;
}

function stepFromTaxi(z: number) {
  const sit = MathUtils.smoothstep(z, curbZ - 0.11, doorZ);
  const curb = MathUtils.smoothstep(z, curbZ - 0.06, curbZ + 0.06);
  return { sit, height: MathUtils.lerp(SIDEWALK_Y, STREET_Y, curb) };
}

export function taxiPassengerPose(visit: TaxiVisit, time: number) {
  // Named passengers walk home in the resident layer, including the step off the kerb.
  if (visit.phase !== 'stopped' || visit.residentId !== undefined) {
    return null;
  }
  const elapsed = time - visit.startedAt - doorDelay;
  if (elapsed < 0 || elapsed > duration) {
    return null;
  }
  const { distance, speed } = walkSegment(length, pace, elapsed);
  const pickup = visit.fare === 'pickup';
  const z = pickup ? lobby.front + distance : doorZ - distance;
  const { sit, height } = stepFromTaxi(z);
  return {
    x: lobby.door, z, heading: pickup ? -Math.PI / 2 : Math.PI / 2,
    height, phase: walkingPhase(distance), stride: speed / pace * (1 - sit), sit,
  };
}

const routesHome = HOMES.map((home) => {
  const door = doorway(home);
  return roundedPavementRoute([
    { x: lobby.door, z: doorZ, height: STREET_Y },
    ...frontagePath(lobby.door, door.x, -2.22),
    { ...door, height: SIDEWALK_Y },
  ]);
});

function routeHome(id: number) {
  return routesHome[Math.floor(id / APARTMENTS_PER_HOME)];
}

export function taxiHomePose(id: number, distance: number, phase: number, stride: number) {
  const pose = routeHome(id).pose(distance);
  const { sit, height } = stepFromTaxi(pose.z);
  const umbrella = MathUtils.smoothstep(distance, 0.35, 1);
  return { ...pose, height, sit, phase, stride: stride * (1 - sit), umbrella };
}

export function advanceTaxiHome(
  person: Resident, activity: Extract<Resident['activity'], { kind: 'away' | 'taxiHome' }>,
  { time, delta, traffic, movedTraffic }: {
    time: number; delta: number; traffic: readonly LaneTraffic[]; movedTraffic?: readonly LaneTraffic[];
  },
  walkingPace: number,
): Resident | undefined {
  if (activity.kind === 'away') {
    if (!activity.byTaxi || activity.until > time) {
      return person;
    }
    const alighting = (movedTraffic ?? traffic).some(({ vehicles }) => vehicles.some((car) =>
      car.kind === 'car' && car.taxi?.phase === 'stopped' && car.taxi.residentId === person.id
        && time >= car.taxi.startedAt + doorDelay,
    ));
    if (!alighting) {
      return person;
    }
    return { ...person, activity: { kind: 'taxiHome' }, distance: 0, stride: 0 };
  }

  // Match the speed used to predict crossing both pavement lanes, then resume this resident's pace.
  const route = routeHome(person.id);
  const speed = person.distance < route.distanceAt(1) ? pace : walkingPace;
  const leg = advanceWalkSegment({ distance: person.distance, length: route.length, pace: speed, delta });
  if (leg.distance >= route.length) {
    return;
  }
  const phase = person.phase + walkingPhase(leg.distance - person.distance);
  return { ...person, distance: leg.distance, phase, stride: leg.speed / speed };
}
