import { MathUtils } from 'three';
import { APARTMENTS_PER_HOME, HOMES, doorway } from './buildings';
import { preference } from './choices';
import type { SocialLife } from './interactions';
import { hasShoppingBag } from './market';
import { hasParkPlans } from './parkOutings';
import { pairId, relationship, waitingToTalk } from './relationships';
import { frontagePath, LOCAL_ROUTES, roundedPavementRoute } from './residentRoutes';
import type { Resident } from './residents';
import { freeForVisit } from './routines';
import { advanceWalkSegment, SIDEWALK_Y } from './street';
import { signedStepDistance, walkingPhase } from './walkingGait';

type Visit = { kind: 'visit'; hostId: number; bringingFruit: boolean };
export type VisitActivity = Visit & (
  | { phase: 'approach' | 'enter' | 'return' }
  | { phase: 'welcome' | 'inside'; until: number }
);

type Conditions = {
  seed: number;
  time: number;
  localDay?: number;
  localHour: number;
  weekend: boolean;
  social?: SocialLife;
};

const DOORSTEP = 0.48;
const doors = HOMES.map((home) => ({ ...doorway(home), height: SIDEWALK_Y }));
const fromMarket = LOCAL_ROUTES.map(({ market }) => ({
  length: market.length - market.stopAt,
  pose: (distance: number) => market.pose(market.stopAt + distance),
}));
const routes = doors.map((from) => doors.map((to) => {
  if (from === to) {
    return;
  }
  return roundedPavementRoute([from, ...frontagePath(from.x, to.x, -2.22), to]);
}));

function building(id: number) {
  return Math.floor(id / APARTMENTS_PER_HOME);
}

function free(person: Resident, conditions: Conditions) {
  const { localHour, weekend, localDay, social } = conditions;
  return localHour >= 10 && localHour < 21.5 && !hasParkPlans(person.id, social)
    && freeForVisit(person.routine, localHour, weekend, localDay, person.lastWorkDay);
}

// The caller owns this tick's residents. Claim the host immediately so a later
// neighbour cannot reserve the same apartment or invite the guest back.
export function startHomeVisit(person: Resident, people: Resident[], conditions: Conditions): Resident | undefined {
  const { seed, social } = conditions;
  const { id, trip, needs, routine } = person;
  const bringingFruit = hasShoppingBag(person);
  const wantsCompany = needs.company >= 0.65 || (conditions.localHour >= 18 && needs.company >= 0.4);
  if ((!bringingFruit && !wantsCompany) || needs.fatigue > 0.8 || !free(person, conditions)) {
    return;
  }
  const inclination = bringingFruit ? 0.36 + routine.friendliness * 0.45 : needs.company;
  if (preference(seed, id, trip, 'hospitality') >= inclination) {
    return;
  }

  const busyDoors = new Set(people.filter(({ activity }) =>
    activity.kind === 'home' && activity.guestId !== undefined,
  ).map(({ id }) => building(id)));
  let best = -1;
  let bestScore = -1;
  for (const [index, host] of people.entries()) {
    if (building(host.id) === building(id) || busyDoors.has(building(host.id))
      || host.activity.kind !== 'home' || host.activity.asleep || !free(host, conditions)) {
      continue;
    }
    const memory = social?.memory;
    if (relationship(seed, id, host.id, memory) !== 'friends') {
      continue;
    }
    const conversations = memory?.[pairId(id, host.id)]?.conversations ?? 0;
    const score = host.needs.company + host.routine.friendliness + Math.min(conversations, 3) * 0.12;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  const host = people[best];
  if (host?.activity.kind !== 'home') {
    return;
  }
  people[best] = { ...host, activity: { ...host.activity, guestId: id } };
  return {
    ...person, distance: 0, stride: 0,
    activity: { kind: 'visit', hostId: host.id, phase: 'approach', bringingFruit },
  };
}

function visitRoute(id: number, visit: VisitActivity) {
  const home = building(id);
  const host = building(visit.hostId);
  if (visit.phase !== 'return' && visit.bringingFruit) {
    // Continue directly from the counter along the host's route home.
    return fromMarket[host];
  }
  const path = visit.phase === 'return' ? routes[host][home] : routes[home][host];
  if (!path) {
    throw new Error('A home visit requires two different entrances');
  }
  return path;
}

export function hostPose(id: number) {
  return { ...doors[building(id)], heading: -Math.PI / 2, phase: 0, stride: 0, sit: 0, umbrella: 0 };
}

export function usingEntrance(person: Resident, visit: VisitActivity, id: number) {
  const { distance } = person;
  const ownDoor = building(person.id) === building(id);
  const hostDoor = building(visit.hostId) === building(id);
  if ((!ownDoor && !hostDoor) || visit.phase === 'inside') {
    return false;
  }
  const from = visit.phase === 'return' ? hostDoor : ownDoor && !visit.bringingFruit;
  const to = visit.phase === 'return' ? ownDoor : hostDoor;
  return (from && distance < DOORSTEP) || (to && distance >= visitRoute(person.id, visit).length - DOORSTEP);
}

export function visitPose(person: Resident, visit: VisitActivity) {
  if (visit.phase === 'inside') {
    return null;
  }
  const { distance, id, phase, stride } = person;
  const path = visitRoute(id, visit);
  const gap = visit.phase === 'return' ? distance : path.length - distance;
  const umbrella = MathUtils.smoothstep(gap, DOORSTEP, 1);
  return { ...path.pose(distance), phase, stride, sit: 0, umbrella };
}

function leaveHost(person: Resident, hostId: number): Resident {
  const bringingFruit = hasShoppingBag(person);
  return { ...person, distance: 0, stride: 0, activity: { kind: 'visit', hostId, phase: 'return', bringingFruit } };
}

export function advanceVisit(
  person: Resident, visit: VisitActivity, people: Resident[], conditions: Conditions & { delta: number }, pace: number,
): Resident | undefined {
  const { seed, time, delta } = conditions;
  const { hostId, phase } = visit;
  const index = people.findIndex(({ id }) => id === hostId);
  const host = people[index];
  const reserved = phase !== 'return' && host.activity.kind === 'home' && host.activity.guestId === person.id;
  const finished = phase === 'inside' && time >= visit.until;
  const available = reserved && !finished && free(host, conditions) && free(person, conditions);
  if (reserved && !available && host.activity.kind === 'home') {
    const { since, until, hasFruit } = host.activity;
    const stay = finished ? { since: time, until: Math.max(until, time + 3) } : { since, until };
    people[index] = { ...host, activity: { kind: 'home', ...stay, hasFruit } };
  }
  if (phase === 'inside') {
    return available ? person : leaveHost(person, hostId);
  }
  if (phase === 'welcome' && available && time < visit.until) {
    return person;
  }

  // If the host's schedule changed, finish the route without a greeting or a handoff.
  const path = visitRoute(person.id, visit);
  const limit = phase === 'approach' && available ? path.length - DOORSTEP : path.length;
  const walk = advanceWalkSegment({ distance: person.distance, length: limit, pace, delta });
  let step = walk.distance - person.distance;
  if (phase === 'approach' && visit.bringingFruit) {
    step = signedStepDistance(path.pose(person.distance), path.pose(walk.distance));
  }
  const moved = { ...person, distance: walk.distance, phase: person.phase + walkingPhase(step), stride: walk.speed / pace };
  if (phase === 'welcome' && available && host.activity.kind === 'home') {
    people[index] = { ...host, activity: { ...host.activity, welcoming: false } };
    return { ...moved, activity: { ...visit, phase: 'enter' } };
  }
  if (walk.distance < limit) {
    return moved;
  }
  if (phase === 'return') {
    return;
  }
  if (!available || host.activity.kind !== 'home') {
    return leaveHost(moved, hostId);
  }
  if (phase === 'approach') {
    // Let the walk count towards the pause. Start the full welcome and hand
    // over the fruit only once both neighbours can talk.
    if (conditions.social && waitingToTalk(conditions.social.availableAt, person.id, hostId, time)) {
      return moved;
    }
    const hasFruit = host.activity.hasFruit || visit.bringingFruit;
    people[index] = { ...host, activity: { ...host.activity, welcoming: true, hasFruit } };
    return { ...moved, stride: 0, activity: { ...visit, phase: 'welcome', until: time + 3 } };
  }
  people[index] = { ...host, activity: { ...host.activity, receiving: true } };
  const stay = 14 + preference(seed, person.id, person.trip, 'visitDuration') * 18;
  return { ...moved, stride: 0, activity: { ...visit, phase: 'inside', until: time + stay } };
}
