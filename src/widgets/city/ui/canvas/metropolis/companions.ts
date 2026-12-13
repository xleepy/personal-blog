import { MathUtils } from 'three';
import type { Interaction } from './interactions';
import { PARK_ROUTES } from './residentRoutes';
import type { Resident } from './residents';
import { walkingPhase } from './walkingGait';

const MAX_TRAIL_PACE = 0.9;

function sharedPath({ activity, distance }: Resident) {
  if (activity.kind === 'park' && activity.restUntil === null) {
    return PARK_ROUTES[activity.seat].sharedPath(distance);
  }
}

// Leave space to fall back into single file before the plaza, a bench or the crossing.
export function timeToWalkTogether(first: Resident, second: Resident) {
  const a = sharedPath(first);
  const b = sharedPath(second);
  if (!a || !b || a.branch !== b.branch || Math.sign(a.progress) !== Math.sign(b.progress)) {
    return 0;
  }
  const remaining = Math.min(a.remaining, b.remaining);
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

// Adjust only the residents in the current tick's copy. Wait for the slower walker,
// then share a pace. Neither walker can advance beyond their own proposed step.
export function walkTogether(
  people: Resident[],
  previous: readonly Resident[],
  events: readonly Interaction[],
  { time }: { time: number },
) {
  for (const event of events) {
    if (event.kind !== 'walk') {
      continue;
    }
    const first = previous.findIndex(({ id }) => id === event.first);
    const second = previous.findIndex(({ id }) => id === event.second);
    const a = sharedPath(previous[first]);
    const b = sharedPath(previous[second]);
    if (!a || !b) {
      continue;
    }

    const gap = a.progress - b.progress;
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
