import { yieldingPose, type PavementYield } from './pavementYield';
import { residentPose, type Resident } from './residents';
import { walkingPhase } from './walkingGait';

type Pose = NonNullable<ReturnType<typeof residentPose>>;
type Position = { x: number; z: number };
export type WalkingResident = {
  id: number;
  pose: Pose;
  offset: Position;
};

const CLEARANCE = 0.29;
export type Passer = Position & { dog?: Position };

// The lead is part of the obstacle. Two independent circles leave a pocket
// that can drag a pedestrian along until the dog changes direction.
function nearestPoint(person: Position, passer: Passer) {
  const { dog } = passer;
  if (!dog) {
    return passer;
  }
  const dx = dog.x - passer.x;
  const dz = dog.z - passer.z;
  const along = (person.x - passer.x) * dx + (person.z - passer.z) * dz;
  const lengthSquared = dx * dx + dz * dz;
  if (along <= 0) {
    return passer;
  }
  if (along >= lengthSquared) {
    return dog;
  }
  const t = along / lengthSquared;
  return { x: passer.x + t * dx, z: passer.z + t * dz };
}

function separate(first: Position, second: Position, firstShare: number) {
  const dx = first.x - second.x;
  const dz = first.z - second.z;
  if (Math.abs(dx) >= CLEARANCE || Math.abs(dz) >= CLEARANCE) {
    return false;
  }
  const gap = Math.hypot(dx, dz);
  if (gap >= CLEARANCE) {
    return false;
  }

  const move = CLEARANCE - gap;
  const x = gap ? move * dx / gap : move;
  const z = gap ? move * dz / gap : 0;
  first.x += x * firstShare;
  first.z += z * firstShare;

  if (firstShare < 1) {
    const secondShare = 1 - firstShare;
    second.x -= x * secondShare;
    second.z -= z * secondShare;
  }
  return true;
}

// Keep the intended route while stepping around neighbours. Retain the last sidestep
// briefly so two people passing each other do not swap sides at their closest point.
export function placeResidents(
  people: readonly Resident[],
  passing: readonly Passer[],
  previous: readonly WalkingResident[],
  delta: number,
  pavement?: { plans: readonly PavementYield[]; time: number },
): WalkingResident[] {
  const decay = Math.exp(-delta * 2.5);
  const visible = people.flatMap((person) => {
    const pose = residentPose(person);
    if (!pose) {
      return [];
    }

    const { activity } = person;
    const waiting = activity.kind === 'stop' && activity.joinedAt !== null;
    const visiting = activity.kind === 'local' && activity.restUntil !== null;
    const previousPosition = previous.find(({ id }) => id === person.id);
    const target = { x: pose.x, z: pose.z };
    const plan = pavement?.plans.find(({ waiter }) => waiter === person.id);

    if (pavement && plan) {
      const placed = yieldingPose(person, pose, plan, pavement.time, delta);
      return [{ id: person.id, pose: placed, offset: { x: 0, z: 0 }, target, fixed: true }];
    }
    const usingBusDoor = activity.kind === 'boarding' || activity.kind === 'alighting';
    const fixed = pose.sit > 0 || usingBusDoor || waiting || visiting;
    const offset = fixed || !previousPosition
      ? { x: 0, z: 0 }
      : { x: previousPosition.offset.x * decay, z: previousPosition.offset.z * decay };
    pose.x += offset.x;
    pose.z += offset.z;
    return [{ id: person.id, pose, offset, target, fixed }];
  });

  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const [index, resident] of visible.entries()) {
      if (!resident.fixed) {
        for (const walker of passing) {
          if (separate(resident.pose, nearestPoint(resident.pose, walker), 1)) {
            moved = true;
          }
        }
      }

      for (let nextIndex = index + 1; nextIndex < visible.length; nextIndex++) {
        const neighbour = visible[nextIndex];
        if (resident.fixed && neighbour.fixed) {
          continue;
        }
        const first = resident.fixed ? neighbour : resident;
        const second = resident.fixed ? resident : neighbour;
        const share = second.fixed ? 1 : 0.5;
        if (separate(first.pose, second.pose, share)) {
          moved = true;
        }
      }
    }
    if (!moved) {
      break;
    }
  }

  for (const { pose, target, offset } of visible) {
    offset.x = pose.x - target.x;
    offset.z = pose.z - target.z;
    if (pose.stride > 0) {
      // The visible body also moves when spacing adjusts its route position.
      const shiftAlong = offset.x * Math.cos(pose.heading) - offset.z * Math.sin(pose.heading);
      pose.phase += walkingPhase(shiftAlong);
    }
  }

  return visible;
}
