import { preference } from './choices';
import { STOP_ROUTE } from './residentRoutes';
import type { Resident } from './residents';
import { commuting } from './routines';
import type { Bus } from './traffic';
import { BOARD_SECONDS, BUS_STOP_DISTANCE, DOOR_MARGIN, EXIT_SECONDS, MAX_DWELL_SECONDS, QUEUE_CAPACITY, type BusVisit } from './transit';

type Conditions = { seed: number; time: number; localHour: number; weekend: boolean; parkActivity: number };

export function passengerCount(people: readonly Resident[]) {
  return people.filter(({ activity }) => activity.kind === 'stop' || activity.kind === 'shelter').length;
}

export function busWeight(person: Resident, people: readonly Resident[], conditions: Conditions & { bus: Bus }) {
  const queueLength = passengerCount(people);
  if (queueLength >= QUEUE_CAPACITY) {
    return 0;
  }
  const { bus, localHour, weekend, parkActivity } = conditions;
  const approaching = bus.visit.phase === 'approaching' && BUS_STOP_DISTANCE - bus.distance < 23;
  const nearbyBonus = approaching || bus.visit.phase === 'stopped' ? 1 : 0;
  const commuteBonus = commuting(localHour, weekend) ? 0.6 : 0;
  const weatherBonus = 1 - parkActivity;
  const preferenceWeight = 0.18 + person.routine.transit * 0.6;
  const queuePenalty = 1 + queueLength * 0.45;
  return (preferenceWeight + commuteBonus + nearbyBonus + weatherBonus) / queuePenalty;
}

export function secondsToStop(bus: Bus) {
  if (bus.visit.phase !== 'approaching') {
    return Infinity;
  }
  return (BUS_STOP_DISTANCE - bus.distance) / Math.max(1, bus.speed);
}

export function queueOrder(people: readonly Resident[]) {
  return people.filter(({ activity }) => activity.kind === 'stop').sort((a, b) => b.distance - a.distance);
}

export function tiredOfWaiting(person: Resident, joinedAt: number, conditions: Conditions & { bus: Bus }) {
  const { bus, seed, time, parkActivity } = conditions;
  if (person.purpose === 'work' || bus.visit.phase === 'stopped' || secondsToStop(bus) <= 4) {
    return false;
  }
  const patience = (18 + preference(seed, person.id, person.trip, 'patience') * 58) * parkActivity;
  return time - joinedAt > patience;
}

function willBoard(person: Resident, joinedAt: number, conditions: Conditions) {
  if (person.purpose === 'work') {
    return true;
  }
  const { time, seed, localHour, parkActivity, weekend } = conditions;
  const rushBonus = commuting(localHour, weekend) ? 0.05 : 0;
  const badWeatherBonus = (1 - parkActivity) * 0.15;
  const impatience = Math.min(0.23, (time - joinedAt) / 300);
  const rideChance = Math.min(0.99, 0.88 + person.routine.transit * 0.07 + badWeatherBonus + rushBonus - impatience);
  return preference(seed, person.id, person.trip, 'board') < rideChance;
}

function nextPassenger(people: readonly Resident[], openedAt: number) {
  let returning: Resident | undefined;
  let earliest = Infinity;
  for (const person of people) {
    const { activity } = person;
    if (activity.kind !== 'away') {
      continue;
    }

    const readyWhenDoorsOpened = activity.until <= openedAt;
    if (readyWhenDoorsOpened && activity.until < earliest) {
      returning = person;
      earliest = activity.until;
    }
  }
  return returning;
}

// The caller owns this tick's copy of the residents. Only one person can use the door.
export function serveStop(people: Resident[], visit: BusVisit, conditions: Conditions): BusVisit {
  if (visit.phase !== 'stopped' || conditions.time >= visit.departAt) {
    return visit;
  }
  const doorInUse = people.some(({ activity }) => activity.kind === 'boarding' || activity.kind === 'alighting');
  if (doorInUse) {
    return visit;
  }

  const returning = nextPassenger(people, visit.openedAt);
  const duration = returning ? EXIT_SECONDS : BOARD_SECONDS;
  const departAt = conditions.time + duration + DOOR_MARGIN;
  const latest = visit.openedAt + MAX_DWELL_SECONDS;
  if (departAt > latest) {
    return visit;
  }
  if (returning) {
    people[people.indexOf(returning)] = { ...returning, distance: 0, stride: 0, activity: { kind: 'alighting', elapsed: 0 } };
    return { ...visit, departAt };
  }

  const first = queueOrder(people)[0];
  if (!first || first.activity.kind !== 'stop') {
    return visit;
  }

  const { joinedAt } = first.activity;
  const stillJoiningQueue = joinedAt === null || first.distance < STOP_ROUTE.queueDistance(0);
  if (stillJoiningQueue) {
    return visit;
  }

  const passenger = { ...first, distance: 0, stride: 0 };
  const index = people.indexOf(first);
  if (!willBoard(first, joinedAt, conditions)) {
    people[index] = { ...passenger, activity: { kind: 'leaving', place: 0 } };
    const clearAt = Math.max(visit.departAt, conditions.time + 1.3);
    return { ...visit, departAt: Math.min(latest, clearAt) };
  }
  people[index] = { ...passenger, activity: { kind: 'boarding', elapsed: 0 } };
  return { ...visit, departAt };
}
