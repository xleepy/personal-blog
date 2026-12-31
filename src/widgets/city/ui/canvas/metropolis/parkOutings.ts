import { preference } from './choices';
import { passingOnTrail } from './companions';
import type { Interaction } from './interactions';
import { PARK_BENCHES } from './parkRoutes';
import { pairId, relationship, type PairMemory } from './relationships';
import { PARK_ROUTES } from './residentRoutes';
import type { Resident } from './residents';
import { freeForVisit } from './routines';

const MEETING_SECONDS = 80;
const MIN_DAYLIGHT = 0.5;

type Meeting = {
  first: number;
  second: number;
  until: number;
};

export type ParkOuting = Meeting & {
  bench: number;
  returning: boolean;
  resumed?: boolean;
};

export type ParkPlans = {
  outings: readonly ParkOuting[];
  postponedOutings: readonly Meeting[];
};

export type OutingConditions = {
  seed: number;
  time: number;
  localDay?: number;
  localHour: number;
  weekend: boolean;
  daylight: number;
  parkActivity: number;
  benchesWet?: boolean;
  raining: boolean;
  checkNearby: boolean;
};

export function reservedParkSeat({ activity, distance }: Resident) {
  if (activity.kind === 'park' && distance < PARK_ROUTES[activity.seat].leave) {
    return activity.seat;
  }
}

function involves({ first, second }: Meeting, id: number) {
  return id === first || id === second;
}

export function hasParkPlans(id: number, plans?: ParkPlans) {
  if (!plans) {
    return false;
  }
  return plans.outings.some((outing) => involves(outing, id))
    || plans.postponedOutings.some((meeting) => involves(meeting, id));
}

export function outingFor(id: number, plans?: Pick<ParkPlans, 'outings'>) {
  const outing = plans?.outings.find((outing) => involves(outing, id));
  if (!outing) {
    return;
  }
  const side = id === outing.first ? 0 : 1;
  const companion = id === outing.first ? outing.second : outing.first;
  return { companion, seat: outing.bench * 2 + side, returning: outing.returning };
}

export function reservedForOuting(seat: number, plans?: Pick<ParkPlans, 'outings'>) {
  return plans?.outings.some((outing) => !outing.returning && outing.bench === PARK_ROUTES[seat].bench);
}

// Friends leaving the café use their regular doors and the signal-controlled crossing.
// Wait indoors for the other person, never in the doorway or on the crossing.
export function meetingAtHome(
  id: number,
  people: readonly Resident[],
  { social, time }: { social?: ParkPlans; time: number },
) {
  if (social?.postponedOutings.some((meeting) => involves(meeting, id))) {
    return 'wait';
  }
  const outing = outingFor(id, social);
  if (!outing || outing.returning) {
    return;
  }
  const gettingReady = people.some(({ id: other, activity }) => {
    if (other !== id && other !== outing.companion) {
      return false;
    }
    if (activity.kind === 'home') {
      return time - activity.since < 1;
    }
    return activity.kind === 'local' || activity.kind === 'back';
  });
  return gettingReady ? 'wait' : 'leave';
}

function freeForPark(person: Resident, { localHour, weekend, localDay }: OutingConditions) {
  const { activity } = person;
  const hosting = activity.kind === 'home' && activity.guestId !== undefined;
  if (hosting || activity.kind === 'visit' || person.purpose === 'work') {
    return false;
  }
  return freeForVisit(person.routine, localHour, weekend, localDay, person.lastWorkDay);
}

export function canRestOutside({ parkActivity, benchesWet }: Pick<OutingConditions, 'parkActivity' | 'benchesWet'>) {
  return parkActivity > 0.6 && !benchesWet;
}

function parkOpen(context: OutingConditions) {
  return context.daylight > MIN_DAYLIGHT && !context.raining && canRestOutside(context);
}

function freeFriends(meeting: Meeting, people: readonly Resident[], context: OutingConditions) {
  if (context.time >= meeting.until || context.daylight <= MIN_DAYLIGHT) {
    return;
  }
  const friends = people.filter(({ id }) => involves(meeting, id));
  if (friends.length === 2 && friends.every((person) => freeForPark(person, context))) {
    return friends;
  }
}

function chooseBench(friends: readonly Resident[], people: readonly Resident[], outings: readonly ParkOuting[], seed: number) {
  const taken = new Set(people.map(reservedParkSeat));
  const benches = PARK_BENCHES.flatMap((_, bench) => {
    const left = bench * 2;
    const occupied = taken.has(left) || taken.has(left + 1) || reservedForOuting(left, { outings });
    return occupied ? [] : [bench];
  });
  if (!benches.length) {
    return;
  }
  const [first, second] = friends;
  const choice = preference(seed, pairId(first.id, second.id), first.trip, 'bench');
  return benches[Math.floor(choice * benches.length)];
}

export function advanceOutings(plans: ParkPlans, people: readonly Resident[], context: OutingConditions): ParkPlans {
  if (!plans.outings.length && !plans.postponedOutings.length) {
    return plans;
  }
  const open = parkOpen(context);
  const postponedOutings: Meeting[] = [];
  const outings = plans.outings.filter((outing) => {
    if (outing.returning) {
      return people.some(({ activity, id }) => activity.kind === 'park' && involves(outing, id));
    }
    if (!freeFriends(outing, people, context)) {
      return false;
    }
    // A shower releases the seats immediately. Allow one retry before the original
    // deadline so alternating showers cannot keep the same two residents indoors.
    if (!open && !outing.resumed && (context.raining || context.benchesWet)) {
      const { first, second, until } = outing;
      postponedOutings.push({ first, second, until });
    }
    return open;
  });
  for (const meeting of plans.postponedOutings) {
    const friends = freeFriends(meeting, people, context);
    if (!friends) {
      continue;
    }
    // Complete both current routes, including any crossing, before picking new seats.
    if (open && context.checkNearby && friends.every(({ activity }) => activity.kind === 'home')) {
      const bench = chooseBench(friends, people, outings, context.seed);
      if (bench !== undefined) {
        outings.push({ ...meeting, bench, until: context.time + MEETING_SECONDS, returning: false, resumed: true });
        continue;
      }
    }
    postponedOutings.push(meeting);
  }
  const unchanged = outings.length === plans.outings.length && postponedOutings.length === plans.postponedOutings.length
    && outings.every((outing, index) => outing === plans.outings[index]);
  return unchanged ? plans : { outings, postponedOutings };
}

export function afterConversation(
  plans: ParkPlans,
  memory: PairMemory,
  event: Interaction,
  people: readonly Resident[],
  context: OutingConditions,
): ParkPlans {
  const { first, second, kind, place } = event;
  if (place === 'door' || place === 'stop') {
    return plans;
  }
  if (kind !== 'talk' || event.third !== undefined || context.time < event.end || !parkOpen(context)) {
    return plans;
  }
  if (relationship(context.seed, first, second, memory) !== 'friends') {
    return plans;
  }
  const meeting = { first, second, until: context.time + MEETING_SECONDS };
  const friends = freeFriends(meeting, people, context);
  if (!friends) {
    return plans;
  }
  const { outings, postponedOutings } = plans;
  if (place === 'bench') {
    // Friends who met here by chance can leave together just like a planned pair.
    const seat = reservedParkSeat(friends[0]);
    if (seat === undefined || !friends.every(({ activity }) => activity.kind === 'park' && activity.restUntil !== null)) {
      return plans;
    }
    const returning = { ...meeting, bench: PARK_ROUTES[seat].bench, returning: true };
    const otherPairs = outings.filter((outing) => !involves(outing, first));
    return { outings: [...otherPairs, returning], postponedOutings };
  }
  if (friends.some(({ id }) => hasParkPlans(id, plans))) {
    return plans;
  }
  if (place === 'street' && passingOnTrail(friends[0], friends[1])) {
    return { outings, postponedOutings: [...postponedOutings, meeting] };
  }
  const walkingHome = place === 'street' && friends.every(({ activity }) => activity.kind === 'back');
  if (place !== 'cafe' && !walkingHome) {
    return plans;
  }
  const bench = chooseBench(friends, people, outings, context.seed);
  if (bench === undefined) {
    return plans;
  }
  return { outings: [...outings, { ...meeting, bench, returning: false }], postponedOutings };
}
