import { MathUtils } from 'three';
import { APARTMENTS_PER_HOME, RESIDENT_COUNT } from './buildings';
import { commuteDestination, commutePose, WALK_TO_WORK } from './commute';
import { walkTogether } from './companions';
import { chooseLocalPlace, localAvailability, localResidentRoute, type LocalVisit } from './localVisits';
import {
  advanceMarketWalk, hasShoppingBag, marketPose, sellerDeparture, type MarketActivity, type MarketState,
} from './market';
import { advanceTaxiHome, taxiHomePose, type TaxiHomeActivity } from './taxi';
import { canRestOutside, hasParkPlans, meetingAtHome, outingFor, reservedForOuting, reservedParkSeat } from './parkOutings';
import type { SocialLife } from './interactions';
import { advanceShelter, shelterPose, stopDestination, type ShelterActivity } from './shelter';
import { PARK_BENCHES } from './parkRoutes';
import { relationship } from './relationships';
import { preference } from './choices';
import {
  CROSSING_PACE,
  EXIT_ROUTES,
  HOME_ROUTES,
  PARK_ROUTES,
  RETURN_ROUTE,
  STOP_ROUTE,
  type LocalPlace,
} from './residentRoutes';
import { advanceWalkSegment, redSecondsLeft, streetDepth, walkerPose } from './street';
import { signedStepDistance, walkingPhase } from './walkingGait';
import type { SidewalkWalker } from './sidewalkActivity';
import { BOARD_SECONDS, EXIT_SECONDS, alightingPose, boardingPose, type BusVisit } from './transit';
import { busWeight, queueOrder, secondsToStop, serveStop, tiredOfWaiting } from './busStop';
import { awakeAt, initialShift, isMarketShift, residentRoutine, shiftFinished, workShiftDay } from './routines';
import { boulevardCrossingClear, type Bus, type LaneTraffic } from './traffic';
import { advanceNeeds, initialNeeds, preferredStop, type Needs } from './needs';
import { advanceVisit, hostPose, startHomeVisit, usingEntrance, visitPose, type VisitActivity } from './homeVisits';

type Activity =
  | {
    kind: 'home'; since: number; until: number; asleep?: boolean; waitForCafeUntil?: number;
    guestId?: number; welcoming?: boolean; receiving?: boolean; hasFruit?: boolean;
  }
  | VisitActivity
  | { kind: 'away'; until: number; byTaxi?: boolean }
  | MarketActivity
  | TaxiHomeActivity
  | { kind: 'commute' }
  | ShelterActivity
  | { kind: 'out' | 'back' }
  | ({ kind: 'local'; restUntil: number | null; shoppingBag?: boolean } & LocalVisit)
  | { kind: 'park'; seat: number; restUntil: number | null; alongside?: number }
  | { kind: 'parkReturn'; route: number; turnAt: number }
  | { kind: 'stop'; joinedAt: number | null; hurrying?: boolean }
  | { kind: 'leaving'; place: number }
  | { kind: 'returning' }
  | { kind: 'boarding' | 'alighting'; elapsed: number };

export type Resident = {
  id: number;
  trip: number;
  routine: ReturnType<typeof residentRoutine>;
  needs: Needs;
  usualStop?: LocalPlace;
  purpose: 'walk' | 'errands' | 'work' | LocalPlace;
  lastWorkDay?: number;
  pendingShift?: number;
  lunchDay?: number;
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
  benchesWet?: boolean;
  hot?: boolean;
  movedTraffic?: readonly LaneTraffic[];
  social?: SocialLife;
  market?: MarketState;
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
      needs: initialNeeds(seed, id),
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
    const shiftInProgress = initialShift(routine, localHour, weekend, localDay);
    if (shiftInProgress !== undefined) {
      return atWork(person, shiftInProgress);
    }
    if (!awakeAt(routine, localHour, weekend)) {
      return start(person, { kind: 'home', since: -Infinity, until: time, asleep: true });
    }

    if (routine.marketSeller && isMarketShift(localHour)) {
      return sellerDeparture(person);
    }
    if (routine.marketSeller && localHour < 8) {
      return person;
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

export function residentPose(person: Resident) {
  const { id, activity, distance, phase, stride } = person;
  const step = { phase, stride, sit: 0, umbrella: 1 };
  switch (activity.kind) {
    case 'home':
      return activity.welcoming ? hostPose(id) : null;
    case 'visit':
      return visitPose(person, activity);
    case 'away':
      return null;
    case 'selling':
    case 'marketQueue':
      return marketPose(person, activity);
    case 'taxiHome':
      return taxiHomePose(id, distance, phase, stride);
    case 'out':
    case 'back':
      return { ...homeRoutes(id)[activity.kind].pose(distance), ...step };
    case 'local': {
      const pose = localResidentRoute(person, activity).pose(distance);
      return { ...step, ...pose, stride: stride * (1 - pose.sit) };
    }
    case 'park': {
      const pose = PARK_ROUTES[activity.seat].pose(distance, activity.alongside);
      return { ...step, ...pose, stride: stride * (1 - pose.sit), umbrella: 1 - pose.sit };
    }
    case 'parkReturn': {
      const pose = PARK_ROUTES[activity.route].pose(activity.turnAt - distance);
      return { ...step, ...pose, heading: pose.heading + Math.PI };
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

    const departing = activity.guestId === undefined && activity.until - time < 6;
    const atDoorway = activity.welcoming || time - activity.since < 6 || departing;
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
  const hasFruit = hasShoppingBag(person);
  return start({ ...person, trip: person.trip + 1 }, { kind: 'home', since: time, until, hasFruit });
}

function parkWeight(person: Resident, hasBench: boolean, { daylight, parkActivity, weekend }: Conditions) {
  if (!hasBench || person.activity.kind === 'park') {
    return 0;
  }
  const dayFactor = weekend ? 1.2 : 1;
  return (0.8 + person.routine.outdoors) * dayFactor * daylight * parkActivity ** 2;
}

export { reservedParkSeat };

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
    if (reserved.has(seat) || reservedForOuting(seat, conditions.social)) {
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
  if (preferred.length) {
    return preferred;
  }
  if (conditions.hot) {
    // The trees by the west and east benches shelter the seats from the midday sun.
    const shaded = open.filter((seat) => PARK_ROUTES[seat].bench !== 1);
    if (shaded.length) {
      return shaded;
    }
  }
  return open;
}

function chooseDestination(person: Resident, people: readonly Resident[], conditions: Conditions) {
  if (person.purpose === 'work') {
    return start(person, commuteDestination(people, conditions));
  }
  const planned = outingFor(person.id, conditions.social);
  if (planned && !planned.returning) {
    if (person.activity.kind === 'park' || !canRestOutside(conditions)) {
      return start(person, { kind: 'back' });
    }
    return start({ ...person, purpose: 'walk' }, { kind: 'park', seat: planned.seat, restUntil: null });
  }
  if (hasParkPlans(person.id, conditions.social)) {
    return start(person, { kind: 'back' });
  }
  const { seed, daylight } = conditions;
  const { id, trip } = person;
  const visitedPark = person.activity.kind === 'park';
  const exhausted = person.needs.fatigue > 0.8;
  const uncomfortable = person.needs.discomfort > 0.65;
  if ((visitedPark && exhausted) || uncomfortable) {
    return start(person, { kind: 'back' });
  }
  const seats = availableSeats(person, people, conditions);
  const walkWeight = parkWeight(person, seats.length > 0, conditions);
  const rideWeight = busWeight(person, people, conditions);
  const baseHomeWeight = visitedPark ? 0.65 : 0.06;
  const homeWeight = baseHomeWeight + (1 - daylight) * 0.45;

  const choice = visitedPark ? 'afterPark' : 'destination';
  const draw = preference(seed, id, trip, choice) * (walkWeight + rideWeight + homeWeight);
  const needsRest = exhausted && seats.length > 0 && daylight > 0.5 && canRestOutside(conditions);
  if (needsRest || draw < walkWeight) {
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
  const goodWeatherForRest = canRestOutside(conditions);
  const restInProgress = activity.restUntil !== null && time < activity.restUntil;
  const outing = outingFor(person.id, conditions.social);
  // Retrace the same lane when a shower interrupts a shared walk. A dry spell
  // on the way home must not revive the abandoned seat reservation.
  if (outing && !outing.returning && conditions.benchesWet && person.distance < path.approach) {
    return start(person, { kind: 'parkReturn', route: activity.seat, turnAt: person.distance });
  }
  const resting = outing ? activity.restUntil !== null && !outing.returning : restInProgress;
  if (resting && goodWeatherForRest) {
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
    const heatBreak = conditions.hot ? 1.6 : 1;
    const restUntil = time + (5 + preference(seed, person.id, person.trip, 'rest') * 16) * parkActivity * heatBreak;
    return start(next, { ...activity, restUntil }, path.seat);
  }
  if (activity.restUntil === null) {
    return next;
  }
  return { ...next, activity: { ...activity, restUntil: null } };
}

function visitLocalPlace(
  person: Resident,
  activity: Extract<Activity, { kind: 'local' }>,
  people: Resident[],
  conditions: Conditions,
): Resident {
  const { time, delta, seed } = conditions;
  if (activity.restUntil !== null && time < activity.restUntil) {
    return person;
  }
  if (activity.restUntil !== null && activity.shoppingBag) {
    const visit = startHomeVisit({ ...person, usualStop: 'market' }, people, conditions);
    if (visit) {
      return visit;
    }
  }

  const path = localResidentRoute(person, activity);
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

  const stepDistance = signedStepDistance(path.pose(person.distance), path.pose(distance));
  const next = moveAlongRoute(person, distance, leg.speed / pace, stepDistance);

  if (!finished) {
    if (activity.restUntil !== null) {
      return { ...next, activity: { ...activity, restUntil: null } };
    }
    return next;
  }
  if (!approaching) {
    const successful = activity.place === 'cafe' || activity.shoppingBag;
    const returning = successful ? { ...next, usualStop: activity.place } : next;
    if (person.purpose === 'work' && person.lastWorkDay !== undefined) {
      return atWork(returning, person.lastWorkDay);
    }
    return homeStay(returning, conditions);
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

  const eta = secondsToStop(bus, time);
  const walkSeconds = (target - person.distance) / pace;
  const canCatchBus = eta < 12 && walkSeconds + 2 >= eta && walkSeconds < eta + 8;
  const lastChance = bus.visit.phase === 'stopped' && walkSeconds / 1.2 <= bus.visit.departAt - time;
  const hurrying = arrival === null && (lastChance || canCatchBus);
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
    return { ...next, activity: { kind: 'stop', joinedAt: arrival, hurrying: hurrying && next.stride > 0 } };
  }
  const joinedAt = arrival ?? time;
  if (tiredOfWaiting(person, joinedAt, conditions)) {
    return start(next, { kind: 'leaving', place });
  }
  return { ...next, activity: { kind: 'stop', joinedAt } };
}

function doorwayBusy(id: number, people: readonly Resident[]) {
  const routes = homeRoutes(id);
  return people.some((other) => {
    if (other.activity.kind === 'visit') {
      return usingEntrance(other, other.activity, id);
    }
    if (homeRoutes(other.id) !== routes) {
      return false;
    }
    const { activity, distance } = other;
    switch (activity.kind) {
      case 'out':
        return distance < 0.45;
      case 'back':
        return routes.back.length - distance < 0.45;
      case 'local': {
        const route = localResidentRoute(other, activity);
        return other.purpose !== 'work' && Math.min(distance, route.length - distance) < 0.45;
      }
      default:
        return false;
    }
  });
}

function planDeparture(
  person: Resident,
  activity: Extract<Activity, { kind: 'home' }>,
  people: Resident[],
  conditions: Conditions,
) {
  const { seed, time, localHour, localDay, weekend, parkActivity } = conditions;
  const { id, trip, routine } = person;
  if (activity.guestId !== undefined) {
    return person;
  }
  if (!awakeAt(routine, localHour, weekend)) {
    return activity.asleep ? person : start(person, { ...activity, asleep: true });
  }
  if (activity.asleep) {
    // Preserve a planned rest across midnight. Stagger overdue departures even
    // in the fastest preview, where an entire day lasts just 24 city seconds.
    const readyAt = time + 1 + preference(seed, id, trip, 'departure') * 5;
    const { since, until, hasFruit } = activity;
    return start(person, { kind: 'home', since, until: Math.max(until, readyAt), hasFruit });
  }
  const meeting = meetingAtHome(id, people, conditions);
  const dueAtMarket = routine.marketSeller && isMarketShift(localHour);
  if (!meeting && !dueAtMarket && time < activity.until) {
    return person;
  }

  if (doorwayBusy(id, people)) {
    return person;
  }
  if (routine.marketSeller && localHour < 8) {
    return person;
  }
  if (dueAtMarket) {
    return sellerDeparture(person);
  }
  const shift = workShiftDay(routine, localHour, weekend, localDay);
  const newShift = shift !== null && (person.lastWorkDay === undefined || shift > person.lastWorkDay);
  if (newShift) {
    return start({ ...person, purpose: 'work', pendingShift: shift }, { kind: 'out' });
  }
  if (meeting === 'wait') {
    return person;
  }
  if (meeting === 'leave') {
    return start({ ...person, purpose: 'walk' }, { kind: 'out' });
  }
  if (person.needs.fatigue >= 0.72) {
    return start(person, { ...activity, until: time + 12 });
  }
  const invitation = startHomeVisit(person, people, conditions);
  if (invitation) {
    return invitation;
  }
  const visit = chooseLocalPlace(person, people, conditions, preferredStop(person));
  if (visit === 'wait') {
    if (activity.waitForCafeUntil === undefined) {
      return start(person, { ...activity, waitForCafeUntil: time + 14 });
    }
    if (time < activity.waitForCafeUntil) {
      return person;
    }
    return start({ ...person, purpose: 'errands' }, { kind: 'out' });
  }
  if (visit?.place === 'market' && visit.queued) {
    return start({ ...person, purpose: 'market' }, { kind: 'marketQueue' });
  }
  if (visit) {
    return start({ ...person, purpose: visit.place }, { kind: 'local', ...visit, restUntil: null });
  }
  if (preference(seed, id, trip, 'purpose') > parkActivity) {
    return { ...person, trip: trip + 1, activity: { ...activity, until: time + 20 } };
  }
  return start({ ...person, purpose: 'errands' }, { kind: 'out' });
}

function atWork(person: Resident, shift: number) {
  const byTaxi = person.routine.occupation === 'night';
  // A passenger becomes eligible to return only when the local shift ends.
  return start({ ...person, purpose: 'work', pendingShift: undefined, lastWorkDay: shift },
    { kind: 'away', until: Infinity, byTaxi });
}

function arriveAway(person: Resident, { time, seed }: Conditions) {
  if (person.pendingShift !== undefined) {
    return atWork(person, person.pendingShift);
  }
  const duration = 20 + preference(seed, person.id, person.trip, 'tripDuration') * 45;
  return start(person, { kind: 'away', until: time + duration });
}

function workOrLunch(person: Resident, people: readonly Resident[], conditions: Conditions) {
  const { routine, lastWorkDay: shift, activity } = person;
  if (shift === undefined || activity.kind !== 'away') {
    return person;
  }
  const { localHour, localDay, time } = conditions;
  if (shiftFinished(routine, shift, localHour, localDay)) {
    return start(person, { ...activity, until: time });
  }
  const lunch = localHour >= 11.5 && localHour < 14 && routine.occupation === 'office';
  if (!lunch || person.lunchDay === shift) {
    return person;
  }
  const { seat } = localAvailability(people);
  const doorBusy = people.some((other) => other.purpose === 'work'
    && other.activity.kind === 'local' && other.distance < 0.65);
  if (seat === undefined || doorBusy) {
    return person;
  }
  return start({ ...person, lunchDay: shift }, { kind: 'local', place: 'cafe', seat, restUntil: null });
}

function advancePerson(person: Resident, people: Resident[], conditions: Conditions): Resident {
  const { activity } = person;
  const { delta } = conditions;
  switch (activity.kind) {
    case 'away':
    case 'taxiHome': {
      if (activity.kind === 'away' && activity.until === Infinity) {
        return workOrLunch(person, people, conditions);
      }
      const next = advanceTaxiHome(person, activity, conditions, walkingPace(person, conditions));
      return next ?? homeStay(person, conditions);
    }
    case 'selling':
    case 'marketQueue':
      return advanceMarketWalk(person, activity, walkingPace(person, conditions), delta) ?? homeStay(person, conditions);
    case 'home':
      return planDeparture(person, activity, people, conditions);
    case 'visit':
      return advanceVisit(person, activity, people, conditions, walkingPace(person, conditions)) ?? homeStay(person, conditions);
    case 'out':
    case 'back':
      return walkHomeRoute(person, activity.kind, people, conditions);
    case 'local':
      return visitLocalPlace(person, activity, people, conditions);
    case 'park':
      return visitPark(person, activity, people, conditions);
    case 'parkReturn': {
      const limit = approachFork(activity.turnAt, people);
      const next = walk(person, limit, walkingPace(person, conditions), delta);
      return next.distance >= activity.turnAt ? start(next, { kind: 'back' }) : next;
    }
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
  const people = Number.isInteger(conditions.time)
    ? previous.map((person) => ({ ...person, needs: advanceNeeds(person, conditions) }))
    : [...previous];
  for (const [index, person] of people.entries()) {
    if (chatting.includes(person.id)) {
      people[index] = { ...person, stride: 0 };
      continue;
    }
    people[index] = advancePerson(person, people, conditions);
  }

  walkTogether(people, previous, conditions);
  return { people, visit: serveStop(people, visit, conditions) };
}
