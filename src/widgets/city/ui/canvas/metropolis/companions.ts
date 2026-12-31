import { MathUtils } from 'three';
import type { SocialLife } from './interactions';
import type { ParkOuting } from './parkOutings';
import { PARK_ROUTES } from './residentRoutes';
import type { Resident } from './residents';
import { walkingPhase } from './walkingGait';

const MAX_TRAIL_PACE = 0.9;

function sharedPath({ activity, distance }: Resident) {
  if (activity.kind === 'park' && activity.restUntil === null) {
    return PARK_ROUTES[activity.seat].sharedPath(distance);
  }
}

function commonTrail(first: Resident, second: Resident) {
  const a = sharedPath(first);
  const b = sharedPath(second);
  if (!a || !b || a.branch !== b.branch) {
    return;
  }
  const opposite = Math.sign(a.progress) !== Math.sign(b.progress);
  return { a, b, opposite };
}

export function passingOnTrail(first: Resident, second: Resident) {
  return commonTrail(first, second)?.opposite;
}

// Leave space to fall back into single file before the plaza, a bench or the crossing.
export function timeToWalkTogether(first: Resident, second: Resident) {
  const trail = commonTrail(first, second);
  if (!trail || trail.opposite) {
    return 0;
  }
  const remaining = Math.min(trail.a.remaining, trail.b.remaining);
  return remaining / MAX_TRAIL_PACE;
}

function takeStep(person: Resident, previous: Resident, advance: number, alongside: number) {
  const { activity } = person;
  if (activity.kind !== 'park') {
    return person;
  }
  const fullStep = person.distance - previous.distance;
  const travelled = Math.hypot(advance, alongside - (activity.alongside ?? 0));
  const stride = fullStep > 0 ? Math.min(1, person.stride * travelled / fullStep) : 0;
  return {
    ...person, activity: { ...activity, alongside },
    distance: previous.distance + advance,
    phase: previous.phase + walkingPhase(travelled),
    stride,
  };
}

// The two aisles around a bench meet the path at different distances from the
// plaza. Wait on the path until the friend from the longer aisle catches up.
function waitOnReturn(people: Resident[], previous: readonly Resident[], outing: ParkOuting) {
  const first = previous.findIndex(({ id }) => id === outing.first);
  const second = previous.findIndex(({ id }) => id === outing.second);
  const a = previous[first];
  const b = previous[second];
  if (a.activity.kind !== 'park' || b.activity.kind !== 'park') {
    return;
  }
  const left = PARK_ROUTES[a.activity.seat].length - a.distance;
  const right = PARK_ROUTES[b.activity.seat].length - b.distance;
  const gap = Math.abs(left - right);
  if (gap <= 0.38) {
    return;
  }
  const ahead = left < right ? first : second;
  const leader = previous[ahead];
  const path = sharedPath(leader);
  if (path && path.remaining > 0) {
    const pace = 1 - MathUtils.smoothstep(gap, 0.38, 0.66);
    const step = (people[ahead].distance - leader.distance) * pace;
    people[ahead] = takeStep(people[ahead], leader, step, 0);
  }
}

// Adjust only the residents in the current tick's copy. Wait for the slower walker,
// then share a pace. Neither walker can advance beyond their own proposed step.
export function walkTogether(
  people: Resident[],
  previous: readonly Resident[],
  { time, social }: { time: number; social?: SocialLife },
) {
  if (!social) {
    return;
  }
  for (const outing of social.outings) {
    const walkingTogether = social.active.some((event) => event.kind === 'walk'
      && (event.first === outing.first || event.second === outing.first));
    if (outing.returning && !walkingTogether) {
      waitOnReturn(people, previous, outing);
    }
  }
  for (const event of social.active) {
    if (event.kind !== 'walk') {
      continue;
    }
    const first = previous.findIndex(({ id }) => id === event.first);
    const second = previous.findIndex(({ id }) => id === event.second);
    const trail = commonTrail(previous[first], previous[second]);
    if (!trail || trail.opposite) {
      continue;
    }

    const gap = trail.a.progress - trail.b.progress;
    const step = Math.min(
      people[first].distance - previous[first].distance,
      people[second].distance - previous[second].distance,
    );
    const joining = MathUtils.smoothstep(time - event.start, 0.3, 0.95);
    const remaining = event.end - time;
    const alongside = 0.18 * joining * MathUtils.smoothstep(remaining, 0, 0.58);
    // Let the first walker take the lead again before closing the lateral gap.
    const separating = 1 - MathUtils.smoothstep(remaining, 0.5, 0.95);
    const difference = MathUtils.clamp((gap - 0.36 * separating) * 4, -1, 1);
    const firstStep = step * (1 - Math.max(0, difference));
    const secondStep = step * (1 + Math.min(0, difference));
    people[first] = takeStep(people[first], previous[first], firstStep, alongside);
    people[second] = takeStep(people[second], previous[second], secondStep, -alongside);
  }
}
