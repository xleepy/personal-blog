import { secondsToStop } from './busStop';
import { preference } from './choices';
import { timeToWalkTogether } from './companions';
import type { WalkingResident } from './pedestrianSpacing';
import { pairId, relationship, rememberEncounter, type PairMemory } from './relationships';
import { PARK_ROUTES } from './residentRoutes';
import { homeRoutes, localResidentRoute, type Resident } from './residents';
import { commuting } from './routines';
import type { Bus } from './traffic';

type Place = 'stop' | 'street' | 'bench' | 'cafe';
export type Interaction = {
  first: number;
  second: number;
  place: Place;
  kind: 'wave' | 'talk' | 'walk';
  start: number;
  end: number;
};

export type SocialLife = {
  active: readonly Interaction[];
  recent: readonly Interaction[];
  availableAt: Readonly<Record<number, number>>;
  memory: PairMemory;
};

export function createSocialLife(): SocialLife {
  return { active: [], recent: [], availableAt: {}, memory: {} };
}

type Context = {
  seed: number;
  time: number;
  localHour: number;
  weekend: boolean;
  parkActivity: number;
  raining: boolean;
  bus: Bus;
  checkNearby: boolean;
  pavementBusy?: readonly number[];
};

const affinity = { strangers: 0.06, acquaintances: 0.42, neighbors: 0.61, friends: 0.85 };

export function partnerOf(event: Interaction, id: number) {
  if (event.first === id) {
    return event.second;
  }
  return event.second === id ? event.first : undefined;
}

// Only the city-side pavement and the park paths have room to stop.
// Keep the crossing, its approaches and the bus doorway clear.
function meetingPlace(person: Resident, bus: Bus): Place | undefined {
  const { activity, distance } = person;
  switch (activity.kind) {
    case 'stop': {
      if (activity.joinedAt === null || person.stride > 0) {
        return;
      }

      const boardingSoon = bus.visit.phase === 'stopped' || secondsToStop(bus) < 1.5;
      return boardingSoon ? undefined : 'stop';
    }
    case 'park': {
      if (activity.restUntil !== null) {
        return 'bench';
      }

      const path = PARK_ROUTES[activity.seat];
      const onTrail = distance < path.approach - 1 || distance > path.leave + 1;
      const canStopOnTrail = onTrail && distance > 1.5 && distance < path.length - 1.5;
      return canStopOnTrail ? 'street' : undefined;
    }
    case 'local': {
      if (activity.place === 'cafe' && activity.restUntil !== null) {
        return 'cafe';
      }
      const route = localResidentRoute(person.id, activity.place, activity.seat);
      return route.canStopToTalk(distance) ? 'street' : undefined;
    }
    case 'out': {
      const beforeCrossing = distance < homeRoutes(person.id).out.gate - 1;
      return beforeCrossing ? 'street' : undefined;
    }
    case 'back': {
      const pastCrossing = distance > homeRoutes(person.id).back.clear + 1;
      return pastCrossing ? 'street' : undefined;
    }
    default:
      return;
  }
}

type Candidate = { person: Resident; pose: WalkingResident['pose']; place: Place };

function closeEnough(first: Candidate, second: Candidate, range: number) {
  return first.place === second.place
    && Math.hypot(first.pose.x - second.pose.x, first.pose.z - second.pose.z) <= range;
}

function propose(a: Candidate, b: Candidate, context: Context, memory: PairMemory): Interaction | undefined {
  const { seed, time, localHour, weekend, raining, parkActivity } = context;
  const { place } = a;
  const first = a.person.id;
  const second = b.person.id;
  const pair = pairId(first, second);
  const lastMeeting = memory[pair];
  if (lastMeeting && time - lastMeeting.lastMet < 24) {
    return;
  }
  const bond = relationship(seed, first, second, memory);
  if (place === 'street' && bond === 'strangers') {
    return;
  }

  const left = a.person.routine;
  const right = b.person.routine;
  const interest = (left.sociability + right.sociability + left.friendliness + right.friendliness) / 4;
  const sharingTable = place === 'cafe' && bond !== 'strangers';
  const chance = sharingTable ? 1 : affinity[bond] + interest * 0.34;

  // Give the pair time to reconsider instead of rolling every simulation tick.
  const moment = Math.floor(time / 5);
  if (preference(seed, pair, moment, 'meet') >= chance) {
    return;
  }

  const rushed = commuting(localHour, weekend);
  const leisurely = !rushed && !raining && parkActivity > 0.6;
  const patience = (left.patience + right.patience) / 2;
  const variation = preference(seed, pair, moment, 'duration');
  const duration = 3 + 3 * patience + 3 * variation;
  if (leisurely && place === 'street') {
    const shared = timeToWalkTogether(a.person, b.person);
    if (shared >= 3) {
      return { first, second, place, kind: 'walk', start: time, end: time + Math.min(shared, duration + 2) };
    }
  }
  const chatChance = leisurely ? 0.3 + interest * 0.6 : 0.12;
  const wave = place === 'street' && preference(seed, pair, moment, 'talk') >= chatChance;
  const pace = leisurely ? 1 : 0.64;
  const seconds = wave ? 1.4 : duration * pace;
  return {
    first,
    second,
    place,
    kind: wave ? 'wave' : 'talk',
    start: time,
    end: time + seconds,
  };
}

export function advanceInteractions(
  previous: SocialLife,
  people: readonly Resident[],
  walkers: readonly WalkingResident[],
  context: Context,
): SocialLife {
  const { time, bus, checkNearby } = context;
  if (!checkNearby && !previous.active.length) {
    return previous;
  }

  const nearby = new Map<number, Candidate>();
  for (const person of people) {
    const place = meetingPlace(person, bus);
    if (!place) {
      continue;
    }
    const walker = walkers.find(({ id }) => id === person.id);
    if (walker) {
      nearby.set(person.id, { person, place, pose: walker.pose });
    }
  }

  const active: Interaction[] = [];
  let { availableAt, recent, memory } = previous;
  for (const event of previous.active) {
    const first = nearby.get(event.first);
    const second = nearby.get(event.second);
    const continues = time < event.end
      && first && second
      && first.place === event.place
      && closeEnough(first, second, 1.65);
    if (continues) {
      active.push(event);
      nearby.delete(event.first);
      nearby.delete(event.second);
      continue;
    }
    availableAt = { ...availableAt, [event.first]: time + 8, [event.second]: time + 8 };
    memory = rememberEncounter(memory, event, time);
  }

  if (!checkNearby) {
    return { active, availableAt, recent, memory };
  }

  // Only new meetings must wait for the cooldown and a clear pavement.
  for (const [id, candidate] of nearby) {
    const coolingDown = availableAt[id] > time;
    const yielding = candidate.place === 'street' && context.pavementBusy?.includes(id);
    if (coolingDown || yielding) {
      nearby.delete(id);
    }
  }

  for (const [id, candidate] of nearby) {
    const range = candidate.place === 'cafe' ? 1.05 : 0.95;
    for (const [otherId, otherCandidate] of nearby) {
      if (otherId <= id || !closeEnough(candidate, otherCandidate, range)) {
        continue;
      }

      const event = propose(candidate, otherCandidate, context, memory);
      if (!event) {
        continue;
      }

      active.push(event);
      recent = [event, ...recent.slice(0, 5)];
      nearby.delete(id);
      nearby.delete(otherId);
      break;
    }
  }

  return { active, availableAt, recent, memory };
}

export function stoppedToTalk(events: readonly Interaction[], time: number) {
  return events.flatMap((event) => {
    // At a stop or on a bench, boarding or bad weather may interrupt the conversation.
    const waitsForPartner = event.place === 'street' || event.place === 'cafe';
    if (!waitsForPartner || event.kind !== 'talk' || time >= event.end) {
      return [];
    }
    return [event.first, event.second];
  });
}
