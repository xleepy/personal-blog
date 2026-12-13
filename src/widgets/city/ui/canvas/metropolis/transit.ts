import { MathUtils } from 'three';
import { SIDEWALK_Y, STREET_END, WALK_RAMP, boulevardVehiclePose, streetDepth, streetHeading, walkSegment } from './street';
import { walkingPhase } from './walkingGait';

export const BUS_HALF_LENGTH = 1.25;
export const BUS_WIDTH = 0.66;
export const BUS_DOOR = { along: 0.72, width: 0.34, sill: 0.13, header: 0.75, recess: 0.20 } as const;

export const BUS_STOP = { direction: 1, x: 4.05, signOffset: 2.64 } as const;
const parkedX = BUS_STOP.x - BUS_STOP.direction * BUS_DOOR.along;
export const BUS_STOP_DISTANCE = STREET_END + BUS_STOP.direction * parkedX;

const parkedBus = boulevardVehiclePose(parkedX, BUS_STOP.direction);
const cos = Math.cos(parkedBus.heading);
const sin = Math.sin(parkedBus.heading);

const curbAcross = 0.56;
const insideAcross = -0.07;
const doorHeading = parkedBus.heading + Math.PI / 2;

function doorPoint(across: number) {
  return {
    x: parkedBus.x + BUS_DOOR.along * cos + across * sin,
    z: parkedBus.z - BUS_DOOR.along * sin + across * cos,
  };
}

export const busCurb = doorPoint(curbAcross);
const queueOffset = busCurb.z - streetDepth(busCurb.x);
export const QUEUE_ENTRY_X = BUS_STOP.x - 5.05;
export const QUEUE_CAPACITY = 5;

type Walk = { length: number; pace: number; duration: number };
type CurbWalk = Walk & { from: number };

function planWalk(length: number, preferredPace: number): Walk {
  // A short walk needs enough room for both halves of the acceleration ramp.
  const pace = Math.min(preferredPace, length / WALK_RAMP);
  return { length, pace, duration: length / pace + WALK_RAMP };
}

function sampleWalk(walk: Walk, elapsed: number) {
  const { distance, speed } = walkSegment(walk.length, walk.pace, elapsed);
  return { distance, stride: speed / walk.pace, phase: walkingPhase(distance) };
}

export function curbPose(x: number) {
  return { x, z: streetDepth(x) + queueOffset, heading: streetHeading(x, BUS_STOP.direction), height: SIDEWALK_Y };
}

function sampleCurbWalk(walk: CurbWalk, elapsed: number) {
  const { distance, stride, phase } = sampleWalk(walk, elapsed);
  return { ...curbPose(walk.from + distance), stride, phase };
}

export function queuePosition(place: number) {
  return BUS_STOP.x - 0.72 - place * 0.58;
}

// Keep the roof beside the queue so the camera can see boarding through the open frame.
const benchX = queuePosition(QUEUE_CAPACITY - 1) - 0.89;
export const SHELTER_BENCH = { x: benchX, z: streetDepth(benchX) + 2.57 };

const TURN_SECONDS = 0.22;
const doorwayWalk = planWalk(curbAcross - insideAcross, 0.88);
const firstQueuePosition = queuePosition(0);
const curbApproach = {
  from: firstQueuePosition,
  ...planWalk(busCurb.x - firstQueuePosition, 0.92),
};
const reachesDoorAt = curbApproach.duration + TURN_SECONDS;

export const BOARD_SECONDS = reachesDoorAt + doorwayWalk.duration;
export const EXIT_SECONDS = doorwayWalk.duration;
export const MAX_DWELL_SECONDS = 18;
export const DOOR_MARGIN = 0.55;

export type BusVisit =
  | { phase: 'approaching' }
  | { phase: 'stopped'; openedAt: number; departAt: number }
  | { phase: 'departed' };

export function openBusDoors(time: number): BusVisit {
  return { phase: 'stopped', openedAt: time, departAt: time + 1.1 };
}

export function busStopPassingOffset(x: number) {
  const nearQueue = MathUtils.smoothstep(x, QUEUE_ENTRY_X - 0.9, QUEUE_ENTRY_X);
  const pastStop = MathUtils.smoothstep(x, busCurb.x + 0.55, busCurb.x + 1.6);
  return 0.09 * nearQueue * (1 - pastStop);
}

export function boardingPose(elapsed: number) {
  if (elapsed < curbApproach.duration) {
    return sampleCurbWalk(curbApproach, elapsed);
  }

  const doorwayElapsed = elapsed - reachesDoorAt;
  if (doorwayElapsed < 0) {
    const pose = curbPose(busCurb.x);
    const turn = MathUtils.smoothstep(doorwayElapsed, -TURN_SECONDS, 0);
    return {
      ...pose,
      heading: MathUtils.lerp(pose.heading, doorHeading, turn),
      stride: 0,
      phase: 0,
    };
  }

  return doorwayPose(doorwayElapsed, false);
}

export function alightingPose(elapsed: number) {
  return doorwayPose(EXIT_SECONDS - elapsed, true);
}

function doorwayPose(elapsed: number, exiting: boolean) {
  const { distance, stride, phase } = sampleWalk(doorwayWalk, elapsed);
  const exitPhase = walkingPhase(doorwayWalk.length - distance);
  const heading = exiting ? doorHeading - Math.PI : doorHeading;

  const across = curbAcross - distance;
  // The leading foot reaches the edge before the center of the passenger.
  const step = 1 - MathUtils.smoothstep(across, BUS_WIDTH / 2 + 0.09, curbAcross);
  return {
    ...doorPoint(across),
    heading,
    stride,
    phase: exiting ? exitPhase : phase,
    height: MathUtils.lerp(SIDEWALK_Y, parkedBus.height + BUS_DOOR.sill, step),
  };
}
