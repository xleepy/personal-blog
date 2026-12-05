import { streetDepth } from './street';
import type { SidewalkWalker } from './sidewalkActivity';
import { residentPose, type Resident } from './residents';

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
  b.x -= x * (1 - share);
  b.z -= z * (1 - share);
}

// Keep the intended route while stepping around neighbours. Retain the last sidestep
// briefly so two people passing each other do not swap sides at their closest point.
export function placeResidents(people: readonly Resident[], walkers: readonly SidewalkWalker[],
  previous: readonly WalkingResident[], delta: number): WalkingResident[] {
  const decay = Math.exp(-delta * 2.5);
  const visible = people.flatMap((person) => {
    const pose = residentPose(person);
    if (!pose) {
      return [];
    }
    const kind = person.activity.kind;
    const fixed = pose.sit > 0 || kind === 'boarding' || kind === 'alighting' || (kind === 'stop' && person.activity.joinedAt !== null);
    const old = previous.find(({ id }) => id === person.id);
    const offset = fixed || !old ? { x: 0, z: 0 } : { x: old.offset.x * decay, z: old.offset.z * decay };
    const target = { x: pose.x, z: pose.z };
    pose.x += offset.x;
    pose.z += offset.z;
    return [{ id: person.id, pose, offset, target, fixed }];
  });
  const passing = walkers.map(({ pose, sidewalkOffset }) => ({ x: pose.x, z: streetDepth(pose.x) + sidewalkOffset }));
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
  for (const person of visible) {
    person.offset.x = person.pose.x - person.target.x;
    person.offset.z = person.pose.z - person.target.z;
  }
  return visible;
}
