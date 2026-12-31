import { MathUtils } from 'three';
import type { Actor } from './actorPainter';
import type { Season } from './appearance';
import { preference } from './choices';
import { advanceGarden, type Garden } from './garden';
import { partnerOf, type SocialLife } from './interactions';
import { parkPathDepth, parkPlaza, parkWalkerPose, PARK_WALKWAY_Y } from './parkRoutes';
import type { ParkVisitor } from './parkVisitors';
import { PARK_ROUTES } from './residentRoutes';
import { residentPose, type Resident } from './residents';
import { WALK_RAMP, walkSegment } from './street';
import { walkingPhase } from './walkingGait';
import { SNOWMAN } from './winterPark';

type ParkConditions = {
  seed: number;
  time: number;
  daylight: number;
  localHour: number;
  weekend: boolean;
  benchesWet: boolean;
  parkActivity: number;
  raining: boolean;
  season?: Season;
  holidaySeason?: boolean;
  snowing?: boolean;
  snowCover: number | null;
  residents: readonly Resident[];
  visitors: readonly ParkVisitor[];
  social: SocialLife;
};

type Walker = Actor & { phase: number; stride: number };
type ParkPerson = Walker & {
  role: 'pet' | 'leaves' | 'build' | 'clear';
  bend: number;
  progress: number;
};

type Flock = { x: number; z: number; feeder: number; arrived: number; startled?: number };
type Footprint = Actor & { born: number; walker: string; step: number };

export type ParkLife = {
  garden?: Garden;
  time: number;
  people: readonly ParkPerson[];
  flock?: Flock;
  snowman: number;
  buildingSince?: number;
  tracks: readonly Footprint[];
};

export function createParkLife(): ParkLife {
  return { time: 0, people: [], tracks: [], snowman: 0 };
}

export const FLIGHT_SECONDS = 2.4;
export const TOSS_SECONDS = 1.8;
export const MAX_TRACKS = 42;
export const TRACK_SECONDS = 6;

function advanceFlock(flock: Flock | undefined, conditions: ParkConditions): Flock | undefined {
  const { time, daylight, raining, residents, visitors, social } = conditions;
  if (flock?.startled !== undefined) {
    return time - flock.startled < FLIGHT_SECONDS ? flock : undefined;
  }

  const dog = visitors.find((visitor) => visitor.kind === 'dog')?.dog;
  if (!raining && daylight > 0.4) {
    for (const { id, activity } of residents) {
      if (activity.kind !== 'park' || activity.restUntil === null) {
        continue;
      }
      if (flock && flock.feeder !== id) {
        continue;
      }
      if (social.active.some((event) => partnerOf(event, id) !== undefined)) {
        continue;
      }
      const route = PARK_ROUTES[activity.seat];
      const { x, z } = route.pose(route.seat);
      if (dog && Math.hypot(dog.x - x, dog.z - z) < 1.65) {
        continue;
      }
      return flock ?? { x, z, feeder: id, arrived: time };
    }
  }
  if (flock) {
    return { ...flock, startled: time };
  }
}

export function feedingGesture({ flock, time }: ParkLife, id: number) {
  if (!flock || flock.feeder !== id || flock.startled !== undefined) {
    return;
  }
  const elapsed = (time - flock.arrived) % TOSS_SECONDS;
  const toss = MathUtils.smoothstep(elapsed, 0, 0.36) - MathUtils.smoothstep(elapsed, 0.38, 0.92);
  return { lift: 0.36 * toss, nod: 0.6 * toss, leftHand: true };
}

// The passer approaches from the left along the far edge. Wait for the dog
// to move back towards its owner before continuing past the shrub.
function petDog(visitor: ParkVisitor): ParkPerson | undefined {
  const stop = visitor.stop;
  if (!stop?.visit) {
    return;
  }
  const x = stop.bush - 0.17;
  const pace = 0.81;
  const duration = (x + 11.5) / pace + WALK_RAMP;
  const elapsed = stop.elapsed - 1.05;
  const leave = elapsed - 4.12;
  if (elapsed < -duration || leave > (11.5 - x) / pace + WALK_RAMP) {
    return;
  }
  const walking = leave > 0
    ? walkSegment(11.5 - x, pace, leave)
    : walkSegment(x + 11.5, pace, Math.min(duration, duration + elapsed));
  const position = leave > 0 ? x + walking.distance : walking.distance - 11.5;
  const greeting = MathUtils.smoothstep(elapsed, 0, 0.62) - MathUtils.smoothstep(elapsed, 2.1, 2.8);
  const stroke = 0.72 + 0.065 * Math.cos(elapsed * 8);
  return {
    role: 'pet', progress: elapsed, bend: greeting * stroke,
    x: position, z: parkPathDepth(position) - 0.53, height: PARK_WALKWAY_Y,
    heading: Math.atan2(parkPathDepth(position) - parkPathDepth(position + 0.04), 0.04),
    phase: walkingPhase(position + 11.5), stride: walking.speed / pace,
  };
}

// Push snow off the near edge, away from the runner and the petting stop.
const clearingRoute = {
  start: -10.2, end: 8.3, pace: 0.44, rest: 2.1, offset: 16.3, laneOffset: 0.47,
};

function groundskeeper(time: number): ParkPerson {
  const pose = parkWalkerPose(clearingRoute, time, parkPathDepth);
  const push = 0.5 + 0.5 * Math.sin(pose.phase * 0.5);
  return { ...pose, role: 'clear', height: PARK_WALKWAY_Y, bend: push * 0.34, progress: push };
}

const GATHER_SECONDS = 2.8;
// Gather on the open side of the tree so its crown leaves the visitor in view.
export const LEAF_PILE = { x: parkPlaza.x + 2.67, z: parkPlaza.z + 1.52 };
export const SNOWBALL_PLACED = 0.79;

// Walk from the park entrance onto the lawn, gather three handfuls, turn
// and walk back. The same motions lift leaves in autumn and snow in winter.
function gather(role: 'leaves' | 'build', elapsed: number) {
  const snow = role === 'build';
  const x = snow ? SNOWMAN.x - 0.31 : LEAF_PILE.x - 0.17;
  const z = snow ? SNOWMAN.z : LEAF_PILE.z;
  const pace = 0.69;
  const distance = x - parkPlaza.x;
  const approach = distance / pace + WALK_RAMP;
  const work = elapsed - approach;
  const progress = MathUtils.clamp(work / GATHER_SECONDS, 0, 3);
  const finished = work - 3 * GATHER_SECONDS;
  const leave = finished - 1.15;
  if (leave >= approach) {
    return { progress };
  }

  const turning = MathUtils.smoothstep(finished, 0, 1.15);
  const lifting = (progress % 1) * GATHER_SECONDS;
  const bend = MathUtils.smoothstep(lifting, 0, 0.76) - MathUtils.smoothstep(lifting, 0.94, 1.72);
  const returning = leave > 0;
  const walk = walkSegment(distance, pace, returning ? leave : Math.min(approach, elapsed));
  const position = returning ? x - walk.distance : parkPlaza.x + walk.distance;
  const person: ParkPerson = {
    x: position, z, height: 0.021, heading: turning * Math.PI, role, progress, bend,
    stride: walk.speed / pace, phase: walkingPhase(walk.distance),
  };
  return { progress, person };
}

function seasonalVisitors(previous: ParkLife, conditions: ParkConditions, people: ParkPerson[]) {
  const { time, daylight, season, holidaySeason, snowing, snowCover, seed } = conditions;
  if (snowing) {
    people.push(groundskeeper(time));
  }
  if ((season === 'winter' || holidaySeason) && snowCover !== null && snowCover >= 0.5) {
    if (previous.snowman === 3 && previous.buildingSince === undefined) {
      return { snowman: 3 };
    }
    const buildingSince = previous.buildingSince ?? time;
    const { person, progress } = gather('build', time - buildingSince);
    if (!person || daylight < 0.25) {
      return { snowman: 3 };
    }
    people.push(person);
    const snowman = Math.floor(progress + 1 - SNOWBALL_PLACED);
    return { snowman, buildingSince };
  }
  if (season === 'autumn' && daylight > 0.45 && conditions.parkActivity > 0.6 && !snowing) {
    const elapsed = (time + 3 * preference(seed, 0, 0, 'outdoors')) % 47;
    const { person } = gather('leaves', elapsed);
    if (person) {
      people.push(person);
    }
  }
  return { snowman: 0 };
}

function leaveTracks(previous: ParkLife, conditions: ParkConditions, people: ParkPerson[]) {
  const { time, snowCover, visitors, residents } = conditions;
  if (!snowCover || snowCover < 0.18) {
    return [];
  }
  const worker = people.find(({ role }) => role === 'clear');
  const tracks = previous.tracks.filter(({ born, x, z }) => {
    const swept = worker && Math.hypot(x - worker.x, z - worker.z) < 0.3;
    return !swept && time - born < TRACK_SECONDS;
  });
  function recordFootprint(walker: string, pose: Walker) {
    if (pose.stride < 0.7) {
      return;
    }
    const step = Math.floor(pose.phase / Math.PI);
    const last = tracks.findLast((print) => print.walker === walker);
    if (last?.step === step) {
      return;
    }
    const { x, z, height, heading } = pose;
    const across = step % 2 === 0 ? 0.035 : -0.035;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    tracks.push({
      walker, step, born: time, height, heading,
      x: x + 0.14 * cos + across * sin, z: z - 0.14 * sin + across * cos,
    });
  }
  for (const person of people) {
    if (person.role !== 'clear') {
      recordFootprint(person.role, person);
    }
  }
  for (const { pose, kind } of visitors) {
    recordFootprint(kind, pose);
  }
  for (const person of residents) {
    const { kind } = person.activity;
    if ((kind === 'park' || kind === 'parkReturn') && person.stride > 0) {
      const pose = residentPose(person);
      if (pose) {
        recordFootprint(String(person.id), pose);
      }
    }
  }
  return tracks.length > MAX_TRACKS ? tracks.slice(-MAX_TRACKS) : tracks;
}

export function advanceParkLife(previous: ParkLife, conditions: ParkConditions): ParkLife {
  const people: ParkPerson[] = [];
  for (const visitor of conditions.visitors) {
    const passer = petDog(visitor);
    if (passer) {
      people.push(passer);
    }
  }
  const season = seasonalVisitors(previous, conditions, people);
  const tracks = leaveTracks(previous, conditions, people);
  // Populate a paused first frame, then change visits only on simulation ticks.
  const redraw = previous.time === conditions.time;
  const flock = redraw ? previous.flock : advanceFlock(previous.flock, conditions);
  const garden = redraw && previous.garden ? previous.garden : advanceGarden(previous.garden ?? {}, conditions);
  return { time: conditions.time, garden, people, flock, tracks, ...season };
}
