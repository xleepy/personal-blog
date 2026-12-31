import { secondsToStop } from './busStop';
import { preference } from './choices';
import { timeToWalkTogether } from './companions';
import { advanceOutings, afterConversation, hasParkPlans, outingFor, type OutingConditions, type ParkPlans } from './parkOutings';
import type { WalkingResident } from './pedestrianSpacing';
import {
  canResumeGreeting, metRecently, pairId, relationship, rememberEncounter, waitingToTalk, type PairMemory,
} from './relationships';
import { PARK_ROUTES } from './residentRoutes';
import { localResidentRoute } from './localVisits';
import { homeRoutes, type Resident } from './residents';
import { commuting } from './routines';
import type { Bus } from './traffic';

type Place = 'stop' | 'street' | 'bench' | 'cafe' | 'door';
export type Interaction = {
  first: number;
  second: number;
  third?: number;
  place: Place;
  kind: 'wave' | 'talk' | 'walk';
  start: number;
  end: number;
  turnSeconds: number;
  expressiveness: Readonly<Record<number, number>>;
};

export type SocialLife = ParkPlans & {
  active: readonly Interaction[];
  recent: readonly Interaction[];
  availableAt: Readonly<Record<number, number>>;
  memory: PairMemory;
};

export function createSocialLife(): SocialLife {
  return { active: [], recent: [], availableAt: {}, memory: {}, outings: [], postponedOutings: [] };
}

type Context = OutingConditions & {
  bus: Bus;
  pavementBusy?: readonly number[];
};

const affinity = { strangers: 0.06, acquaintances: 0.42, neighbors: 0.61, friends: 0.85 };

export function partnerOf(event: Interaction, id: number) {
  if (event.first === id) {
    return event.second;
  }
  if (event.second === id) {
    return event.third ?? event.first;
  }
  return event.third === id ? event.first : undefined;
}

export function participants({ first, second, third }: Interaction) {
  return third === undefined ? [first, second] : [first, second, third];
}

// Only the city-side pavement and the park paths have room to stop.
// Keep the crossing, its approaches and the bus doorway clear.
function meetingPlace(person: Resident, { bus, time }: Context): Place | undefined {
  const { activity, distance } = person;
  switch (activity.kind) {
    case 'home':
      return activity.welcoming ? 'door' : undefined;
    case 'visit':
      return activity.phase === 'welcome' ? 'door' : undefined;
    case 'stop': {
      if (activity.joinedAt === null || person.stride > 0) {
        return;
      }

      const boardingSoon = bus.visit.phase === 'stopped' || secondsToStop(bus, time) < 1.5;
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
      const route = localResidentRoute(person, activity);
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

type History = ParkPlans & Pick<SocialLife, 'availableAt' | 'memory'>;
type Proposal = Pick<Interaction, 'place' | 'kind' | 'start' | 'end'>;

function propose(a: Candidate, b: Candidate, context: Context, history: History): Proposal | undefined {
  const { seed, time, localHour, weekend, raining, parkActivity } = context;
  const { availableAt, memory } = history;
  const { place } = a;
  const first = a.person.id;
  const second = b.person.id;
  if (place === 'door') {
    const [host, guest] = a.person.activity.kind === 'home' ? [a.person, b.person] : [b.person, a.person];
    const visit = guest.activity;
    const expectingGuest = host.activity.kind === 'home' && host.activity.guestId === guest.id;
    if (expectingGuest && visit.kind === 'visit' && visit.phase === 'welcome' && visit.hostId === host.id) {
      return { place, kind: 'talk', start: time, end: visit.until };
    }
    return;
  }
  const outing = outingFor(first, history);
  const planned = outing?.companion === second;
  if (!planned && (hasParkPlans(first, history) || hasParkPlans(second, history))) {
    return;
  }
  const pair = pairId(first, second);
  const lastMeeting = memory[pair];
  if (planned) {
    const meetingOnBench = !outing.returning && place === 'bench';
    const walkingHome = outing.returning && place === 'street' && lastMeeting?.lastKind !== 'walk';
    if (!meetingOnBench && !walkingHome) {
      return;
    }
  }
  const continuing = canResumeGreeting(lastMeeting, place, time);
  const coolingDown = waitingToTalk(availableAt, first, second, time);
  const justMet = metRecently(lastMeeting, time);
  if (!planned && !continuing && (coolingDown || justMet)) {
    return;
  }
  const bond = relationship(seed, first, second, memory);
  if (place === 'street' && bond === 'strangers') {
    return;
  }

  const left = a.person.routine;
  const right = b.person.routine;
  const interest = (left.sociability + right.sociability + left.friendliness + right.friendliness) / 4;
  const colleagues = a.person.purpose === 'work' && b.person.purpose === 'work';
  const sharingTable = place === 'cafe' && (bond !== 'strangers' || colleagues);
  const expected = sharingTable || continuing || planned;
  const chance = expected ? 1 : affinity[bond] + interest * 0.34;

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
  if ((leisurely || planned) && place === 'street') {
    const shared = timeToWalkTogether(a.person, b.person);
    if (shared >= 3) {
      return { place, kind: 'walk', start: time, end: time + Math.min(shared, duration + 2) };
    }
    if (planned) {
      return;
    }
  }
  const chatChance = leisurely ? 0.3 + interest * 0.6 : 0.12;
  const wave = place === 'street' && preference(seed, pair, moment, 'talk') >= chatChance;
  const pace = leisurely ? 1 : 0.64;
  const seconds = wave ? 1.4 : duration * pace;
  return {
    place,
    kind: wave ? 'wave' : 'talk',
    start: time,
    end: time + seconds,
  };
}

// A third neighbour can join a conversation when everyone can see each other
// without leaving their place in line. Benches and tables only seat two.
function thirdNeighbour(
  a: Candidate,
  b: Candidate,
  nearby: ReadonlyMap<number, Candidate>,
  { seed, time }: Context,
  history: History,
) {
  const { memory, availableAt } = history;
  const pair = [a.person.id, b.person.id];
  const returning = memory[pairId(a.person.id, b.person.id)]?.lastCompanion;
  let guest: Resident | undefined;
  for (const [id, other] of nearby) {
    if (id === a.person.id || id === b.person.id || availableAt[id] > time || hasParkPlans(id, history)) {
      continue;
    }
    if (!closeEnough(a, other, 1.25) || !closeEnough(b, other, 1.25)) {
      continue;
    }
    const recentlyMet = pair.some((partner) => metRecently(memory[pairId(id, partner)], time));
    const knowsSomeone = pair.some((partner) => relationship(seed, id, partner, memory) !== 'strangers');
    if (recentlyMet || !knowsSomeone) {
      continue;
    }
    if (returning === undefined || returning === id) {
      return other.person;
    }
    guest ??= other.person;
  }
  return guest;
}

function beginMeeting(proposal: Proposal, group: readonly Resident[]): Interaction {
  const expressiveness: Record<number, number> = {};
  for (const { id, routine } of group) {
    expressiveness[id] = (2 * routine.sociability + routine.friendliness) / 3;
  }
  const [initiator, next, third] = [...group].sort((a, b) => expressiveness[b.id] - expressiveness[a.id]);
  const { patience, sociability } = initiator.routine;
  const turnSeconds = 1.12 + (patience - sociability) * 0.28;
  const end = third ? Math.max(proposal.end, proposal.start + 3 * turnSeconds) : proposal.end;
  return { ...proposal, end, first: initiator.id, second: next.id, third: third?.id, turnSeconds, expressiveness };
}

function stillTogether(event: Interaction, nearby: ReadonlyMap<number, Candidate>) {
  const first = nearby.get(event.first);
  const second = nearby.get(event.second);
  if (!first || !second || first.place !== event.place || !closeEnough(first, second, 1.65)) {
    return false;
  }
  if (event.third === undefined) {
    return true;
  }
  const third = nearby.get(event.third);
  return third && closeEnough(first, third, 1.65) && closeEnough(second, third, 1.65);
}

export function advanceInteractions(
  previous: SocialLife,
  people: readonly Resident[],
  walkers: readonly WalkingResident[],
  context: Context,
): SocialLife {
  const { time, checkNearby } = context;
  let plans = advanceOutings(previous, people, context);
  if (!checkNearby && !previous.active.length) {
    return plans === previous ? previous : { ...previous, ...plans };
  }

  const nearby = new Map<number, Candidate>();
  for (const person of people) {
    const place = meetingPlace(person, context);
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
    if (time < event.end && stillTogether(event, nearby)) {
      active.push(event);
      for (const id of participants(event)) {
        nearby.delete(id);
      }
      continue;
    }
    const updated = { ...availableAt };
    for (const id of participants(event)) {
      updated[id] = time + 8;
    }
    availableAt = updated;
    memory = rememberEncounter(memory, event, time);
    plans = afterConversation(plans, memory, event, people, context);
  }

  const { outings, postponedOutings } = plans;
  if (!checkNearby) {
    return { active, availableAt, recent, memory, outings, postponedOutings };
  }

  // Only new meetings must wait for a clear pavement.
  for (const [id, candidate] of nearby) {
    if (candidate.place === 'street' && context.pavementBusy?.includes(id)) {
      nearby.delete(id);
    }
  }

  const history = { memory, availableAt, outings, postponedOutings };
  for (const [id, candidate] of nearby) {
    const range = candidate.place === 'cafe' ? 1.05 : 0.95;
    for (const [otherId, otherCandidate] of nearby) {
      if (otherId <= id || !closeEnough(candidate, otherCandidate, range)) {
        continue;
      }

      const proposal = propose(candidate, otherCandidate, context, history);
      if (!proposal) {
        continue;
      }

      const group = [candidate.person, otherCandidate.person];
      if (proposal.kind === 'talk' && (proposal.place === 'street' || proposal.place === 'stop')) {
        const third = thirdNeighbour(candidate, otherCandidate, nearby, context, history);
        if (third) {
          group.push(third);
        }
      }
      const event = beginMeeting(proposal, group);
      active.push(event);
      recent = [event, ...recent.slice(0, 5)];
      for (const member of group) {
        nearby.delete(member.id);
      }
      break;
    }
  }

  return { active, availableAt, recent, memory, outings, postponedOutings };
}

export function stoppedToTalk(events: readonly Interaction[], time: number) {
  return events.flatMap((event) => {
    // At a stop or on a bench, boarding or bad weather may interrupt the conversation.
    const waitsForPartner = event.place === 'street' || event.place === 'cafe';
    if (!waitsForPartner || event.kind !== 'talk' || time >= event.end) {
      return [];
    }
    return participants(event);
  });
}
