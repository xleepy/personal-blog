import { preference } from './choices';
import type { Interaction, SocialLife } from './interactions';
import { PARK_BENCHES } from './parkRoutes';
import { pairId, relationship } from './relationships';
import { PARK_ROUTES } from './residentRoutes';
import type { Resident } from './residents';
import { awakeAt, workShiftDay } from './routines';

export type ParkOuting = {
  first: number;
  second: number;
  bench: number;
  until: number;
  returning: boolean;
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
};

type Plans = Pick<SocialLife, 'outings'>;

export function reservedParkSeat({ activity, distance }: Resident) {
  if (activity.kind === 'park' && distance < PARK_ROUTES[activity.seat].leave) {
    return activity.seat;
  }
}

export function outingFor(id: number, plans?: Plans) {
  const outing = plans?.outings.find(({ first, second }) => id === first || id === second);
  if (!outing) {
    return;
  }
  const side = id === outing.first ? 0 : 1;
  const companion = id === outing.first ? outing.second : outing.first;
  return { companion, seat: outing.bench * 2 + side, returning: outing.returning };
}

export function reservedForOuting(seat: number, plans?: Plans) {
  return plans?.outings.some((outing) => !outing.returning && outing.bench === PARK_ROUTES[seat].bench);
}

// Friends leaving the café use their regular doors and the signal-controlled crossing.
// Wait indoors for the other person, never in the doorway or on the crossing.
export function meetingAtHome(
  id: number,
  people: readonly Resident[],
  { social, time }: { social?: SocialLife; time: number },
) {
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
  if (person.purpose === 'work' || !awakeAt(person.routine, localHour, weekend)) {
    return false;
  }
  const shift = workShiftDay(person.routine, localHour, weekend, localDay);
  return shift === null || (person.lastWorkDay !== undefined && person.lastWorkDay >= shift);
}

function parkOpen({ daylight, raining, benchesWet, parkActivity }: OutingConditions) {
  return daylight > 0.5 && !raining && !benchesWet && parkActivity > 0.6;
}

export function ongoingOutings(outings: readonly ParkOuting[], people: readonly Resident[], context: OutingConditions) {
  if (!outings.length) {
    return outings;
  }
  const ongoing = outings.filter(({ first, second, until, returning }) => {
    const friends = people.filter(({ id }) => id === first || id === second);
    if (returning) {
      return friends.some(({ activity }) => activity.kind === 'park');
    }
    return context.time < until && parkOpen(context)
      && friends.length === 2 && friends.every((person) => freeForPark(person, context));
  });
  return ongoing.length === outings.length ? outings : ongoing;
}

export function afterConversation(
  plans: Pick<SocialLife, 'outings' | 'memory'>,
  event: Interaction,
  people: readonly Resident[],
  context: OutingConditions,
) {
  const { outings, memory } = plans;
  const { first, second, kind, place } = event;
  if (kind !== 'talk' || event.third !== undefined || context.time < event.end) {
    return outings;
  }
  const pair = pairId(first, second);
  if (place === 'bench') {
    // Both get up at the end of their conversation, even if one arrived much earlier.
    return outings.map((outing) => pairId(outing.first, outing.second) === pair
      ? { ...outing, returning: true }
      : outing);
  }
  if (!parkOpen(context) || (place !== 'cafe' && place !== 'street')) {
    return outings;
  }
  if (relationship(context.seed, first, second, memory) !== 'friends') {
    return outings;
  }
  const friends = people.filter(({ id }) => id === first || id === second);
  const bothFree = friends.length === 2
    && friends.every((person) => freeForPark(person, context) && !outingFor(person.id, plans));
  if (!bothFree) {
    return outings;
  }
  // Two friends walking home can arrange their next trip, just like friends at a table.
  if (place === 'street' && !friends.every(({ activity }) => activity.kind === 'back')) {
    return outings;
  }
  const taken = new Set(people.map(reservedParkSeat));
  const benches = PARK_BENCHES.flatMap((_, bench) => {
    const left = bench * 2;
    const occupied = taken.has(left) || taken.has(left + 1) || reservedForOuting(left, plans);
    return occupied ? [] : [bench];
  });
  if (!benches.length) {
    return outings;
  }
  const choice = preference(context.seed, pair, friends[0].trip, 'bench');
  const bench = benches[Math.floor(choice * benches.length)];
  // Bound the reservation even when the pair misses several crossing cycles.
  return [...outings, { first, second, bench, until: context.time + 80, returning: false }];
}
