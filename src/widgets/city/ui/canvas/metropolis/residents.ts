import { MathUtils } from 'three';
import { APARTMENTS_PER_HOME, RESIDENT_COUNT } from './buildings';
import { commuteDestination, commutePose, WALK_TO_WORK } from './commute';
import { walkTogether } from './companions';
import type { SocialLife } from './interactions';
import { advanceShelter, shelterPose, stopDestination, type ShelterActivity } from './shelter';
import { PARK_BENCHES } from './parkRoutes';
import { relationship } from './relationships';
import { preference } from './choices';
import {
  CROSSING_PACE,
  EXIT_ROUTES,
  HOME_ROUTES,
  LOCAL_ROUTES,
  PARK_ROUTES,
  RETURN_ROUTE,
  STOP_ROUTE,
  type LocalPlace,
} from './residentRoutes';
import { advanceWalkSegment, redSecondsLeft, streetDepth, walkerPose } from './street';
import { walkingPhase } from './walkingGait';
import type { SidewalkWalker } from './sidewalkActivity';
import { BOARD_SECONDS, EXIT_SECONDS, alightingPose, boardingPose, type BusVisit } from './transit';
import { busWeight, queueOrder, secondsToStop, serveStop, tiredOfWaiting } from './busStop';
import { awakeAt, residentRoutine, timeAway, workShiftDay } from './routines';
import { boulevardCrossingClear, type Bus, type LaneTraffic } from './traffic';

type LocalVisit = { place: 'market'; seat?: never } | { place: 'cafe'; seat: 0 | 1 };

type Activity =
  | { kind: 'home'; since: number; until: number; asleep?: boolean }
  | { kind: 'away'; until: number }
  | { kind: 'commute' }
  | ShelterActivity
  | { kind: 'out' | 'back' }
  | ({ kind: 'local'; restUntil: number | null } & LocalVisit)
  | { kind: 'park'; seat: number; restUntil: number | null; alongside?: number }
  | { kind: 'stop'; joinedAt: number | null }
  | { kind: 'leaving'; place: number }
  | { kind: 'returning' }
  | { kind: 'boarding' | 'alighting'; elapsed: number };

export type Resident = {
  id: number;
  trip: number;
  routine: ReturnType<typeof residentRoutine>;
  purpose: 'walk' | 'errands' | 'work' | LocalPlace;
  lastWorkDay?: number;
  pendingShift?: number;
  activity: Activity;
  distance: number;
  phase: number;
  stride: number;
};

type Conditions = {
  seed: number;
  time: number;
  delta: number;
  localHour: number;
  localDay?: number;
  weekend: boolean;
  daylight: number;
  parkActivity: number;
  seekShelter?: boolean;
  social?: SocialLife;
  walkingRate: number;
  sidewalkWalkers: readonly SidewalkWalker[];
  traffic: readonly LaneTraffic[];
  bus: Bus;
};

function start(person: Resident, activity: Activity, distance = 0): Resident {
  return { ...person, activity, distance, stride: 0 };
}

type InitialConditions = Pick<Conditions, 'seed' | 'time' | 'daylight' | 'parkActivity' | 'localHour' | 'weekend' | 'localDay'>;

export function createResidents({
  seed, time, daylight, parkActivity, localHour, weekend, localDay,
}: InitialConditions): Resident[] {
  // Start partway through a day, including people already outside before the first bus.
  const waiting = Math.floor(preference(seed, 0, 0, 'initialQueue') * (2 + 2 * daylight));
  // Vary the first bench by city, filling its two seats before the next bench.
  const firstBench = (Math.floor(PARK_BENCHES.length / 2) + seed) % PARK_BENCHES.length;
  const strolling = Math.round(PARK_BENCHES.length * daylight * parkActivity);
  const departureSpread = 27 / (0.25 + 0.75 * daylight) / parkActivity;

  let queued = 0;
  let walkers = 0;
  return Array.from({ length: RESIDENT_COUNT }, (_, index) => {
    const id = (index + RESIDENT_COUNT - seed % RESIDENT_COUNT) % RESIDENT_COUNT;
    const routine = residentRoutine(seed, id);
    const person: Resident = {
      id,
      routine,
      purpose: 'errands',
      trip: 0,
      distance: 0,
      phase: 0,
      stride: 0,
      activity: {
        kind: 'home',
        since: -Infinity,
        until: time + preference(seed, id, 0, 'departure') * departureSpread,
      },
    };
    if (!awakeAt(routine, localHour, weekend)) {
      return start(person, { kind: 'home', since: -Infinity, until: time, asleep: true });
    }

    const shift = workShiftDay(routine, localHour, weekend, localDay);
    if (queued < waiting) {
      const distance = STOP_ROUTE.queueDistance(queued);
      queued += 1;
      if (shift !== null) {
        person.purpose = 'work';
        person.pendingShift = shift;
      }
      return start(person, { kind: 'stop', joinedAt: time }, distance);
    }

    if (shift !== null || walkers >= strolling) {
      return person;
    }
    const bench = (firstBench + PARK_BENCHES.length - Math.floor(walkers / 2)) % PARK_BENCHES.length;
    const seat = bench * 2 + walkers % 2;
    walkers += 1;
    const distance = PARK_ROUTES[seat].seat * (0.35 + preference(seed, id, 0, 'initialWalk') * 0.62);
    return start({ ...person, purpose: 'walk' }, { kind: 'park', seat, restUntil: null }, distance);
  }).sort((a, b) => a.id - b.id);
}

export function homeRoutes(id: number) {
  return HOME_ROUTES[Math.floor(id / APARTMENTS_PER_HOME)];
}

export function localResidentRoute(id: number, place: LocalPlace, seat = 1) {
  const routes = LOCAL_ROUTES[Math.floor(id / APARTMENTS_PER_HOME)];
  return place === 'cafe' ? routes.cafe[seat] : routes.market;
}

export function residentPose({ id, activity, distance, phase, stride }: Resident) {
  const step = { phase, stride, sit: 0, umbrella: 1 };
  switch (activity.kind) {
    case 'home':
    case 'away':
      return null;
    case 'out':
    case 'back':
      return { ...homeRoutes(id)[activity.kind].pose(distance), ...step };
    case 'local': {
      const pose = localResidentRoute(id, activity.place, activity.seat).pose(distance);
      return { ...step, ...pose, stride: stride * (1 - pose.sit) };
    }
    case 'park': {
      const pose = PARK_ROUTES[activity.seat].pose(distance, activity.alongside);
      return { ...step, ...pose, stride: stride * (1 - pose.sit), umbrella: 1 - pose.sit };
    }
    case 'shelter':
      return shelterPose(activity, distance, phase, stride);
    case 'commute':
      return { ...commutePose(distance), ...step };
    case 'stop':
      return { ...STOP_ROUTE.pose(distance), ...step };
    case 'leaving':
      return { ...EXIT_ROUTES[activity.place].pose(distance), ...step };
    case 'boarding':
      return { ...boardingPose(activity.elapsed), sit: 0, umbrella: 1 - MathUtils.smoothstep(activity.elapsed, 0, 1.1) };
    case 'alighting':
      return { ...alightingPose(activity.elapsed), sit: 0, umbrella: 0 };
    case 'returning':
      return { ...step, ...RETURN_ROUTE.pose(distance), umbrella: MathUtils.smoothstep(distance, 0.1, 0.9) };
  }
}

export function occupiedApartments(people: readonly Resident[], time: number, hour: number, weekend = false) {
  let occupied = 0;
  for (const { id, routine, activity } of people) {
    if (activity.kind !== 'home') {
      continue;
    }
    if (awakeAt(routine, hour, weekend) || time - activity.since < 6) {
      occupied |= 1 << id;
    }
  }
  return occupied;
}

export function preparingApartments(people: readonly Resident[], time: number) {
  let preparing = 0;
  for (const { id, activity } of people) {
    if (activity.kind !== 'home') {
      continue;
    }

    const atDoorway = time - activity.since < 6 || activity.until - time < 6;
    if (atDoorway) {
      preparing |= 1 << id;
    }
  }
  return preparing;
}

function homeStay(person: Resident, { seed, time, localHour, parkActivity }: Conditions) {
  const night = localHour < 5.5 || localHour > 22.5;
  const delay = 7 + preference(seed, person.id, person.trip, 'stay') * 45;
  const restFactor = night && person.routine.occupation !== 'night' ? 4 : 1;
  const until = time + delay * restFactor / parkActivity;
  return start({ ...person, trip: person.trip + 1 }, { kind: 'home', since: time, until });
}

function parkWeight(person: Resident, hasBench: boolean, { daylight, parkActivity }: Conditions) {
  if (!hasBench || person.activity.kind === 'park') {
    return 0;
  }
  return (0.8 + person.routine.outdoors) * daylight * parkActivity ** 2;
}

export function reservedParkSeat({ activity, distance }: Resident) {
  if (activity.kind === 'park' && distance < PARK_ROUTES[activity.seat].leave) {
    return activity.seat;
  }
}

function availableSeats(person: Resident, people: readonly Resident[], conditions: Conditions) {
  const reserved = new Set<number>();
  const companions = new Map<number, Resident>();
  for (const other of people) {
    const seat = reservedParkSeat(other);
    if (seat === undefined) {
      continue;
    }
    reserved.add(seat);
    const route = PARK_ROUTES[seat];
    if (other.distance <= route.seat) {
      companions.set(route.bench, other);
    }
  }
  const open: number[] = [];
  const preferred: number[] = [];
  const pace = walkingPace(person, conditions);
  for (const [seat, route] of PARK_ROUTES.entries()) {
    if (reserved.has(seat)) {
      continue;
    }
    open.push(seat);
    const companion = companions.get(route.bench);
    if (!companion || companion.activity.kind !== 'park') {
      continue;
    }
    const { restUntil } = companion.activity;
    const arrival = conditions.time + route.secondsToSeat(pace, conditions.delta);
    if (restUntil !== null && restUntil <= arrival) {
      continue;
    }
    const bond = relationship(conditions.seed, person.id, companion.id, conditions.social?.memory);
    const prefersCompany = bond === 'friends' || (bond !== 'strangers' && person.routine.sociability > 0.35);
    if (prefersCompany) {
      preferred.push(seat);
    }
  }
  return preferred.length ? preferred : open;
}

function chooseDestination(person: Resident, people: readonly Resident[], conditions: Conditions) {
  if (person.purpose === 'work') {
    return start(person, commuteDestination(people, conditions));
  }
  const { seed, daylight } = conditions;
  const { id, trip } = person;
  const visitedPark = person.activity.kind === 'park';
  const seats = availableSeats(person, people, conditions);
  const walkWeight = parkWeight(person, seats.length > 0, conditions);
  const rideWeight = busWeight(person, people, conditions);
  const baseHomeWeight = visitedPark ? 0.65 : 0.06;
  const homeWeight = baseHomeWeight + (1 - daylight) * 0.45;

  const choice = visitedPark ? 'afterPark' : 'destination';
  const draw = preference(seed, id, trip, choice) * (walkWeight + rideWeight + homeWeight);
  if (draw < walkWeight) {
    const index = Math.floor(preference(seed, id, 0, 'bench') * seats.length);
    const seat = seats[index];
    return start({ ...person, purpose: 'walk' }, { kind: 'park', seat, restUntil: null });
  }
  if (draw < walkWeight + rideWeight) {
    return start(person, stopDestination(people, conditions));
  }
  return start(person, { kind: 'back' });
}

function moveAlongRoute(person: Resident, distance: number, stride: number, stepDistance = distance - person.distance): Resident {
  return { ...person, distance, stride, phase: person.phase + walkingPhase(stepDistance) };
}

function walk(person: Resident, limit: number, speed: number, delta: number): Resident {
  const distance = Math.max(person.distance, Math.min(limit, person.distance + speed * delta));
  return moveAlongRoute(person, distance, (distance - person.distance) / (speed * delta));
}

// Check where the passing walkers will be as the resident crosses each sidewalk lane.
function sidewalkClear(
  path: { pose(distance: number): { x: number; z: number } },
  from: number,
  to: number,
  pace: number,
  conditions: Conditions,
) {
  const start = path.pose(from);
  const end = path.pose(to);
  const offset = start.z - streetDepth(start.x);
  const span = end.z - streetDepth(end.x) - offset;

  for (const walker of conditions.sidewalkWalkers) {
    const fraction = (walker.sidewalkOffset - offset) / span;
    if (fraction < 0 || fraction > 1) {
      continue;
    }
    const seconds = (to - from) * fraction / pace;
    const future = walkerPose(walker.walker, walker.time + seconds * conditions.walkingRate);
    if (Math.abs(future.x - start.x) < 0.52) {
      return false;
    }
  }
  return true;
}

function crossingLimit(person: Resident, direction: 'out' | 'back', people: readonly Resident[], conditions: Conditions) {
  const path = homeRoutes(person.id)[direction];
  if (person.distance > path.gate) {
    return path.length;
  }

  const remaining = path.gate - person.distance;
  let limit = path.length;
  // Only yield along a shared approach or within one stride of the merge.
  for (const other of people) {
    if (other.id === person.id || other.activity.kind !== direction) {
      continue;
    }
    const otherPath = homeRoutes(other.id)[direction];
    const separateApproach = direction === 'out' && path !== otherPath && remaining > 0.58;
    if (separateApproach) {
      continue;
    }

    const ahead = otherPath.gate - other.distance;
    const sameDistance = ahead === remaining;
    const hasPriority = ahead < remaining || (sameDistance && other.id < person.id);
    if (hasPriority) {
      limit = Math.min(limit, path.gate - ahead - 0.55);
    }
  }
  if (limit <= path.gate || person.distance < path.gate) {
    return limit;
  }

  const crossingTime = (path.clear - path.gate) / CROSSING_PACE;
  const canCrossBeforeGreen = redSecondsLeft(conditions.time) >= crossingTime + 0.35;
  if (!canCrossBeforeGreen || !boulevardCrossingClear(conditions.traffic)) {
    return path.gate;
  }
  if (!sidewalkClear(path, path.gate, path.clear, CROSSING_PACE, conditions)) {
    return path.gate;
  }
  return limit;
}

function walkHomeRoute(person: Resident, direction: 'out' | 'back', people: readonly Resident[], conditions: Conditions) {
  const { gate, clear, length } = homeRoutes(person.id)[direction];
  const limit = crossingLimit(person, direction, people, conditions);
  const crossing = person.distance >= gate && person.distance < clear;
  if (crossing) {
    // Keep the pace reserved by the red-light check until the resident reaches the far sidewalk.
    return walk(person, Math.min(limit, clear), CROSSING_PACE, conditions.delta);
  }
  const pavementEnd = person.distance < gate ? gate : length;
  const next = walk(person, Math.min(limit, pavementEnd), walkingPace(person, conditions), conditions.delta);
  if (next.distance < length) {
    return next;
  }
  return direction === 'back' ? homeStay(next, conditions) : chooseDestination(next, people, conditions);
}

function walkingPace(person: Resident, conditions: Conditions) {
  return (0.66 + preference(conditions.seed, person.id, 0, 'pace') * 0.21) * conditions.walkingRate;
}

// Leave space at the fork for people waiting to cross back to their homes.
function approachFork(length: number, people: readonly Resident[]) {
  const waiting = people.some((other) =>
    other.activity.kind === 'back' && other.distance <= homeRoutes(other.id).back.gate,
  );
  return waiting ? length - 0.65 : length;
}

function visitPark(
  person: Resident,
  activity: Extract<Activity, { kind: 'park' }>,
  people: readonly Resident[],
  conditions: Conditions,
): Resident {
  const { time, delta, seed, parkActivity } = conditions;
  const pace = walkingPace(person, conditions);
  const path = PARK_ROUTES[activity.seat];
  const goodWeatherForRest = parkActivity > 0.6;
  const restInProgress = activity.restUntil !== null && time < activity.restUntil;
  if (restInProgress && goodWeatherForRest) {
    return person;
  }

  const returning = person.distance >= path.seat;
  const limit = returning ? approachFork(path.length, people) : path.seat;
  const next = walk(person, limit, path.paceAt(person.distance, pace), delta);

  const reachedApproach = person.distance <= path.approach && next.distance >= path.approach;
  if (reachedApproach && !goodWeatherForRest) {
    return { ...next, distance: path.leave };
  }
  if (next.distance >= path.length) {
    return chooseDestination(next, people, conditions);
  }
  const reachedSeat = !returning && next.distance >= path.seat;
  if (reachedSeat && goodWeatherForRest) {
    const restUntil = time + (5 + preference(seed, person.id, person.trip, 'rest') * 16) * parkActivity;
    return start(next, { ...activity, restUntil }, path.seat);
  }
  if (activity.restUntil === null) {
    return next;
  }
  return { ...next, activity: { ...activity, restUntil: null } };
}

function visitLocalPlace(person: Resident, activity: Extract<Activity, { kind: 'local' }>, conditions: Conditions): Resident {
  const { time, delta, seed } = conditions;
  if (activity.restUntil !== null && time < activity.restUntil) {
    return person;
  }

  const path = localResidentRoute(person.id, activity.place, activity.seat);
  const approaching = person.distance < path.stopAt;
  const from = approaching ? 0 : path.stopAt;
  const limit = approaching ? path.stopAt : path.length;
  const length = limit - from;

  const pace = walkingPace(person, conditions);
  const gap = Math.abs(person.distance - path.stopAt);
  const cafePace = MathUtils.lerp(0.52, 1, MathUtils.smoothstep(gap, 0.23, 0.65));
  const paceScale = activity.place === 'cafe' ? cafePace : 1;
  const leg = advanceWalkSegment({
    distance: person.distance - from,
    length,
    pace: pace * paceScale,
    delta,
  });
  const finished = leg.distance >= length;
  const distance = finished ? limit : from + leg.distance;

  // By the chair the visitor turns and steps back, so drive the feet along the body's facing axis.
  const before = path.pose(person.distance);
  const after = path.pose(distance);
  const stepX = after.x - before.x;
  const stepZ = after.z - before.z;
  const stepDistance = stepX * Math.cos(after.heading) - stepZ * Math.sin(after.heading);
  const next = moveAlongRoute(person, distance, leg.speed / pace, stepDistance);

  if (!finished) {
    if (activity.restUntil !== null) {
      return { ...next, activity: { ...activity, restUntil: null } };
    }
    return next;
  }
  if (!approaching) {
    return homeStay(next, conditions);
  }

  const minimumStay = activity.place === 'cafe' ? 9 : 4;
  const restUntil = time + minimumStay * (1 + preference(seed, person.id, person.trip, 'localStay'));
  return start(next, { ...activity, restUntil }, path.stopAt);
}

function approachStop(
  person: Resident,
  arrival: number | null,
  people: readonly Resident[],
  conditions: Conditions,
): Resident {
  const { time, delta, bus } = conditions;
  const pace = walkingPace(person, conditions);
  const queue = queueOrder(people);
  const place = queue.indexOf(person);
  const target = STOP_ROUTE.queueDistance(place);
  const ahead = queue[place - 1];
  let limit = ahead ? Math.min(target, ahead.distance - 0.48) : target;

  // Advance behind the departing passenger as soon as the old slot clears.
  for (const other of people) {
    if (other.activity.kind !== 'boarding' && other.activity.kind !== 'leaving') {
      continue;
    }
    const pose = residentPose(other);
    if (!pose || pose.z - streetDepth(pose.x) > 1.31) {
      continue;
    }
    const gap = pose.x - STOP_ROUTE.pose(person.distance).x;
    if (gap >= 0) {
      limit = Math.min(limit, person.distance + gap - 0.34);
    }
  }

  const eta = secondsToStop(bus);
  const walkSeconds = (target - person.distance) / pace;
  const canCatchBus = eta < 12 && walkSeconds + 2 >= eta && walkSeconds < eta + 8;
  const hurrying = bus.visit.phase === 'stopped' || canCatchBus;
  const speed = hurrying ? pace * 1.2 : pace;

  const entry = STOP_ROUTE.sidewalkEntry;
  const enteringSidewalk = person.distance <= entry && person.distance + speed * delta > entry;
  const sidewalkBlocked = enteringSidewalk && !sidewalkClear(STOP_ROUTE, entry, STOP_ROUTE.curb, speed, conditions);
  if (sidewalkBlocked) {
    limit = Math.min(limit, entry);
  }

  const next = walk(person, limit, speed, delta);
  const aheadWaiting = !ahead || (ahead.activity.kind === 'stop' && ahead.activity.joinedAt !== null);
  if (!aheadWaiting || next.distance < target) {
    return next;
  }
  const joinedAt = arrival ?? time;
  if (tiredOfWaiting(person, joinedAt, conditions)) {
    return start(next, { kind: 'leaving', place });
  }
  return { ...next, activity: { kind: 'stop', joinedAt } };
}

export function reservedLocalPlace({ id, activity, distance }: Resident) {
  if (activity.kind !== 'local') {
    return;
  }
  const route = localResidentRoute(id, activity.place, activity.seat);
  // Keep the space until the departing visitor has stepped clear of the chair or display.
  if (distance >= route.stopAt + 0.46) {
    return;
  }
  if (activity.place === 'market') {
    return { place: 'market' } as const;
  }
  return { place: 'cafe', seat: activity.seat, leaving: distance > route.stopAt } as const;
}

const CAFE_SEATS = [1, 0] as const;

function localAvailability(people: readonly Resident[]) {
  const chairs = new Set<number>();
  let marketBusy = false;
  let companion: number | undefined;
  for (const other of people) {
    const reservation = reservedLocalPlace(other);
    if (!reservation) {
      continue;
    }
    if (reservation.place === 'market') {
      marketBusy = true;
      continue;
    }
    chairs.add(reservation.seat);
    if (!reservation.leaving) {
      companion = other.id;
    }
  }
  const seat = CAFE_SEATS.find((chair) => !chairs.has(chair));
  return { marketBusy, seat, companion };
}

function chooseLocalPlace(person: Resident, people: readonly Resident[], conditions: Conditions): LocalVisit | undefined {
  const { seed, parkActivity, localHour } = conditions;
  if (localHour < 8 || localHour >= 19) {
    return;
  }

  const { marketBusy, seat, companion } = localAvailability(people);
  const canJoin = seat !== undefined && companion !== undefined
    && relationship(seed, person.id, companion, conditions.social?.memory) !== 'strangers';
  const invitation = canJoin ? 0.25 : 0;
  const cafeWeight = 0.16 + (1 - parkActivity) * 0.4 + invitation;
  const marketOpen = localHour >= 9 && localHour < 18;
  const marketWeight = marketOpen ? 0.24 * parkActivity : 0;
  const draw = preference(seed, person.id, person.trip, 'localVisit');
  if (draw >= cafeWeight + marketWeight) {
    return;
  }
  if (draw >= cafeWeight) {
    return marketBusy ? undefined : { place: 'market' };
  }
  return seat === undefined ? undefined : { place: 'cafe', seat };
}

function doorwayBusy(id: number, people: readonly Resident[]) {
  const routes = homeRoutes(id);
  return people.some((other) => {
    if (homeRoutes(other.id) !== routes) {
      return false;
    }
    const { activity, distance } = other;
    switch (activity.kind) {
      case 'out':
        return distance < 0.45;
      case 'back':
        return routes.back.length - distance < 0.45;
      case 'local':
        return Math.min(distance, localResidentRoute(other.id, activity.place, activity.seat).length - distance) < 0.45;
      default:
        return false;
    }
  });
}

function planDeparture(
  person: Resident,
  activity: Extract<Activity, { kind: 'home' }>,
  people: readonly Resident[],
  conditions: Conditions,
) {
  const { seed, time, localHour, localDay, weekend, parkActivity } = conditions;
  const { id, trip, routine } = person;
  if (!awakeAt(routine, localHour, weekend)) {
    return activity.asleep ? person : start(person, { ...activity, asleep: true });
  }
  if (activity.asleep) {
    // Preserve a planned rest across midnight. Stagger overdue departures even
    // in the fastest preview, where an entire day lasts just 24 city seconds.
    const readyAt = time + 1 + preference(seed, id, trip, 'departure') * 5;
    return start(person, { kind: 'home', since: activity.since, until: Math.max(activity.until, readyAt) });
  }
  if (time < activity.until) {
    return person;
  }

  if (doorwayBusy(id, people)) {
    return person;
  }
  const shift = workShiftDay(routine, localHour, weekend, localDay);
  const newShift = shift !== null && (person.lastWorkDay === undefined || shift > person.lastWorkDay);
  if (newShift) {
    return start({ ...person, purpose: 'work', pendingShift: shift }, { kind: 'out' });
  }
  const visit = chooseLocalPlace(person, people, conditions);
  if (visit) {
    return start({ ...person, purpose: visit.place }, { kind: 'local', ...visit, restUntil: null });
  }
  if (preference(seed, id, trip, 'purpose') > parkActivity) {
    return { ...person, trip: trip + 1, activity: { ...activity, until: time + 20 } };
  }
  return start({ ...person, purpose: 'errands' }, { kind: 'out' });
}

function arriveAway(person: Resident, { time, seed }: Conditions) {
  const minimumStay = timeAway(person);
  const duration = minimumStay + preference(seed, person.id, person.trip, 'tripDuration') * 45;
  const away = start(person, { kind: 'away', until: time + duration });
  // Keep the original shift date even if the traveller crossed midnight on the way.
  if (away.pendingShift !== undefined) {
    away.lastWorkDay = away.pendingShift;
    delete away.pendingShift;
  }
  return away;
}

function advancePerson(person: Resident, people: readonly Resident[], conditions: Conditions): Resident {
  const { activity } = person;
  const { delta } = conditions;
  switch (activity.kind) {
    case 'away':
      return person;
    case 'home':
      return planDeparture(person, activity, people, conditions);
    case 'out':
    case 'back':
      return walkHomeRoute(person, activity.kind, people, conditions);
    case 'local':
      return visitLocalPlace(person, activity, conditions);
    case 'park':
      return visitPark(person, activity, people, conditions);
    case 'commute': {
      const next = walk(person, WALK_TO_WORK, walkingPace(person, conditions), delta);
      return next.distance >= WALK_TO_WORK ? arriveAway(next, conditions) : next;
    }
    case 'shelter':
      return advanceShelter(person, activity, people, conditions, walkingPace(person, conditions));
    case 'stop':
      return approachStop(person, activity.joinedAt, people, conditions);
    case 'leaving': {
      const path = EXIT_ROUTES[activity.place];
      const pace = walkingPace(person, conditions);
      if (person.distance === 0 && !sidewalkClear(path, 0, path.distanceAt(1), pace, conditions)) {
        return person;
      }
      const next = walk(person, approachFork(path.length, people), pace, delta);
      return next.distance >= path.length ? start(next, { kind: 'back' }) : next;
    }
    case 'boarding': {
      const elapsed = activity.elapsed + delta;
      if (elapsed < BOARD_SECONDS) {
        return { ...person, activity: { ...activity, elapsed } };
      }
      return arriveAway(person, conditions);
    }
    case 'alighting': {
      const elapsed = activity.elapsed + delta;
      if (elapsed >= EXIT_SECONDS) {
        return start(person, { kind: 'returning' });
      }
      return { ...person, activity: { ...activity, elapsed } };
    }
    case 'returning': {
      const next = walk(person, approachFork(RETURN_ROUTE.length, people), walkingPace(person, conditions), delta);
      return next.distance >= RETURN_ROUTE.length ? start(next, { kind: 'back' }) : next;
    }
  }
}

export function advanceResidents(
  previous: readonly Resident[],
  conditions: Conditions,
  visit: BusVisit,
  chatting: readonly number[] = [],
) {
  const people = [...previous];
  for (const [index, person] of people.entries()) {
    if (chatting.includes(person.id)) {
      people[index] = { ...person, stride: 0 };
      continue;
    }
    people[index] = advancePerson(person, people, conditions);
  }

  walkTogether(people, previous, conditions.social?.active ?? [], conditions);
  return { people, visit: serveStop(people, visit, conditions) };
}
