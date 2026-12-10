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

function separate(a: Position, b: Position, share: number) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const gap = Math.hypot(dx, dz);
  if (gap >= CLEARANCE) {
    return;
  }
  const move = CLEARANCE - gap;
  const x = gap ? move * dx / gap : move;
  const z = gap ? move * dz / gap : 0;
  a.x += x * share;
  a.z += z * share;
  if (share < 1) {
    b.x -= x * (1 - share);
    b.z -= z * (1 - share);
  }
}

// Keep the intended route while stepping around neighbours. Retain the last sidestep
// briefly so two people passing each other do not swap sides at their closest point.
export function placeResidents(people: readonly Resident[], passing: readonly Position[],
  previous: readonly WalkingResident[], delta: number, pavement?: { plans: readonly PavementYield[]; time: number }): WalkingResident[] {
  const decay = Math.exp(-delta * 2.5);
  const visible = people.flatMap((person) => {
    const pose = residentPose(person);
    if (!pose) {
      return [];
    }
    const { activity } = person;
    const waiting = activity.kind === 'stop' && activity.joinedAt !== null;
    const visiting = activity.kind === 'local' && activity.restUntil !== null;
    const old = previous.find(({ id }) => id === person.id);
    const target = { x: pose.x, z: pose.z };
    const plan = pavement?.plans.find(({ waiter }) => waiter === person.id);
    if (pavement && plan) {
      const placed = yieldingPose(person, pose, plan, pavement.time, delta);
      return [{ id: person.id, pose: placed, offset: { x: 0, z: 0 }, target, fixed: true }];
    }
    const fixed = pose.sit > 0 || activity.kind === 'boarding' || activity.kind === 'alighting' || waiting || visiting;
    const offset = fixed || !old ? { x: 0, z: 0 } : { x: old.offset.x * decay, z: old.offset.z * decay };
    pose.x += offset.x;
    pose.z += offset.z;
    return [{ id: person.id, pose, offset, target, fixed }];
  });
  for (let pass = 0; pass < 4; pass++) {
    for (const [i, a] of visible.entries()) {
      if (!a.fixed) {
        for (const walker of passing) {
          separate(a.pose, walker, 1);
        }
      }
      for (let j = i + 1; j < visible.length; j++) {
        const b = visible[j];
        if (a.fixed && b.fixed) {
          continue;
        }
        if (a.fixed) {
          separate(b.pose, a.pose, 1);
          continue;
        }
        const share = b.fixed ? 1 : 0.5;
        separate(a.pose, b.pose, share);
      }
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
