import { CubicBezierCurve, MathUtils, Vector2 } from 'three';
import { secondsToStop } from './busStop';
import { STOP_ROUTE, shortestTurn } from './residentRoutes';
import type { Resident } from './residents';
import { SIDEWALK_Y, advanceWalkSegment } from './street';
import type { Bus } from './traffic';
import { SHELTER_BENCH } from './transit';
import { walkingPhase } from './walkingGait';

export type ShelterActivity = { kind: 'shelter'; leaving: boolean };
export type StopConditions = { bus: Bus; time: number; seekShelter?: boolean };

// Branch before crossing the pavement. Approach the bench from the open front,
// then retrace the same bend to join the ordinary queue at its entrance.
const entry = STOP_ROUTE.sidewalkEntry;
const junction = STOP_ROUTE.pose(entry);
const bend = new CubicBezierCurve(
  new Vector2(junction.x, junction.z),
  new Vector2(junction.x + 0.52, junction.z + 0.10),
  new Vector2(SHELTER_BENCH.x, SHELTER_BENCH.z - 0.76),
  new Vector2(SHELTER_BENCH.x, SHELTER_BENCH.z),
);
const bendLength = bend.getLength();
const seatDistance = entry + bendLength;
const entryClearance = 0.48;
const coveredDistance = 0.29;

function distanceFromBench({ leaving }: ShelterActivity, distance: number) {
  return leaving ? distance : seatDistance - distance;
}

export function shelterStatus({ activity, distance }: Resident) {
  if (activity.kind !== 'shelter') {
    return;
  }
  const gap = distanceFromBench(activity, distance);
  return { underRoof: gap <= coveredDistance, seated: gap === 0 };
}

export function stopDestination(people: readonly Resident[], { seekShelter, bus, time }: StopConditions) {
  const canWait = seekShelter && bus.visit.phase !== 'stopped' && secondsToStop(bus, time) > 18;
  if (canWait && !people.some(({ activity }) => activity.kind === 'shelter')) {
    return { kind: 'shelter', leaving: false } as const;
  }
  return { kind: 'stop', joinedAt: null } as const;
}

export function shelterPose(activity: ShelterActivity, distance: number, phase: number, stride: number) {
  const { leaving } = activity;
  if (!leaving && distance < entry) {
    return { ...STOP_ROUTE.pose(distance), stride, phase, sit: 0, umbrella: 1 };
  }

  const gap = distanceFromBench(activity, distance);
  const progress = 1 - gap / bendLength;
  const point = bend.getPointAt(progress);
  const tangent = bend.getTangentAt(progress);
  const along = Math.atan2(-tangent.y, tangent.x);
  const direction = leaving ? along + Math.PI : along;
  // Face the road for the last backward step onto the bench and the first step off it.
  const turn = MathUtils.smoothstep(gap, 0.22, 0.62);
  let heading = Math.PI / 2 + shortestTurn(Math.PI / 2, direction) * turn;
  if (leaving) {
    const atEntry = MathUtils.smoothstep(gap, bendLength - 0.44, bendLength);
    heading += shortestTurn(heading, junction.heading) * atEntry;
  }
  const sit = 1 - MathUtils.smoothstep(gap, 0, 0.22);
  const umbrella = MathUtils.smoothstep(gap, coveredDistance, 0.72);
  return { x: point.x, z: point.y, height: SIDEWALK_Y, heading, stride: stride * (1 - sit), phase, sit, umbrella };
}

export function advanceShelter(
  person: Resident,
  activity: ShelterActivity,
  people: readonly Resident[],
  { delta, bus, seekShelter, time }: StopConditions & { delta: number },
  pace: number,
): Resident {
  const { distance } = person;
  if (!activity.leaving && distance <= entry && !seekShelter) {
    return { ...person, activity: { kind: 'stop', joinedAt: null } };
  }
  if (!activity.leaving && distance >= seatDistance) {
    const walkToQueue = bendLength + STOP_ROUTE.queueDistance(0) - entry;
    const boardingSoon = bus.visit.phase === 'stopped' || secondsToStop(bus, time) <= walkToQueue / pace + 2;
    if (seekShelter && !boardingSoon) {
      return person;
    }
    return { ...person, activity: { kind: 'shelter', leaving: true }, distance: 0 };
  }

  // Passengers already walking to the stop have priority, even before reaching the kerb.
  if (activity.leaving && bendLength - distance <= entryClearance) {
    const occupied = people.some((other) => other.activity.kind === 'stop' && other.distance < entry + entryClearance);
    if (occupied) {
      return { ...person, stride: 0 };
    }
  }
  const length = activity.leaving ? bendLength : seatDistance;
  const step = advanceWalkSegment({ distance, length, pace, delta });
  const backwards = !activity.leaving && seatDistance - distance < 0.33;
  const travelled = step.distance - distance;
  const phase = person.phase + walkingPhase(backwards ? -travelled : travelled);
  if (activity.leaving && step.distance >= length) {
    return { ...person, activity: { kind: 'stop', joinedAt: null }, distance: entry, stride: 0, phase };
  }
  return { ...person, distance: step.distance, stride: step.speed / pace, phase };
}
