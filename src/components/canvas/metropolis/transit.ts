import { MathUtils } from 'three';
import { SIDEWALK_Y, STREET_END, WALK_RAMP, boulevardVehiclePose, streetDepth, streetHeading, walkSegment } from './street';

export const BUS_HALF_LENGTH = 1.25;
export const BUS_WIDTH = 0.66;
export const BUS_DOOR = { along: 0.72, width: 0.34, sill: 0.13, header: 0.75, recess: 0.20 } as const;

const stopLocation = { direction: 1, x: 4.05, signOffset: 2.64 } as const;
const parkedX = stopLocation.x - stopLocation.direction * BUS_DOOR.along;
export const BUS_STOP_DISTANCE = STREET_END + stopLocation.direction * parkedX;
const parkedBus = boulevardVehiclePose(parkedX, stopLocation.direction);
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

const curb = doorPoint(curbAcross);
const queueOffset = curb.z - streetDepth(curb.x);
const refillStart = stopLocation.x - 4.95;
const TURN_SECONDS = 0.22;
const BOARDING_SPACING_SECONDS = 0.90;
const REFILL_SPACING_SECONDS = 0.76;

type Walk = { length: number; pace: number; duration: number };
type CurbWalk = Walk & { from: number };

function planWalk(length: number, preferredPace: number): Walk {
  // A short walk needs enough room for both halves of the acceleration ramp.
  const pace = Math.min(preferredPace, length / WALK_RAMP);
  return { length, pace, duration: length / pace + WALK_RAMP };
}

function sampleWalk(walk: Walk, elapsed: number) {
  const { distance, speed } = walkSegment(walk.length, walk.pace, elapsed);
  return { distance, stride: speed / walk.pace, phase: distance * 2 * Math.PI / 0.78 };
}

function curbPose(x: number) {
  return { x, z: streetDepth(x) + queueOffset, heading: streetHeading(x, stopLocation.direction), height: SIDEWALK_Y };
}

function sampleCurbWalk(walk: CurbWalk, elapsed: number) {
  const { distance, stride, phase } = sampleWalk(walk, elapsed);
  return { ...curbPose(walk.from + distance), stride, phase };
}

const doorwayWalk = planWalk(curbAcross - insideAcross, 0.88);
const queue = [-0.72, -1.30, -1.88].map((along, index) => {
  const x = stopLocation.x + along;
  const approach = { from: x, ...planWalk(curb.x - x, 0.92) };
  const refill = { from: refillStart, ...planWalk(x - refillStart, 0.88) };
  const leavesQueueAt = 0.32 + index * BOARDING_SPACING_SECONDS;
  const reachesDoorAt = leavesQueueAt + approach.duration + TURN_SECONDS;
  return {
    index, approach, refill, leavesQueueAt, reachesDoorAt,
    boardsAt: reachesDoorAt + doorwayWalk.duration,
    waiting: { ...curbPose(x), stride: 0, phase: 0 },
  };
});

export const BUS_STOP_PASSENGER_COUNT = queue.length;
export const BUS_STOP = { ...stopLocation, dwellSeconds: Math.max(...queue.map(({ boardsAt }) => boardsAt)) + 0.55 };

export type BusVisit =
  | { phase: 'approaching'; loopStartedAt: number | null }
  | { phase: 'stopped'; departAt: number }
  | { phase: 'departed' };

export type BusStopPassenger = {
  index: number;
  pose: { x: number; z: number; height: number; heading: number; stride: number; phase: number };
};

export function busStopPassingOffset(x: number) {
  const throughRefill = MathUtils.smoothstep(x, refillStart - 0.9, refillStart);
  const pastStop = MathUtils.smoothstep(x, curb.x + 0.55, curb.x + 1.6);
  return 0.09 * throughRefill * (1 - pastStop);
}

function boardingPose(passenger: (typeof queue)[number], elapsed: number): BusStopPassenger['pose'] {
  const untilCurb = elapsed - passenger.leavesQueueAt;
  if (untilCurb < 0) return passenger.waiting;
  if (untilCurb < passenger.approach.duration) return sampleCurbWalk(passenger.approach, untilCurb);

  const doorwayElapsed = elapsed - passenger.reachesDoorAt;
  if (doorwayElapsed < 0) {
    const pose = curbPose(curb.x);
    const turn = MathUtils.smoothstep(doorwayElapsed, -TURN_SECONDS, 0);
    return { ...pose, heading: MathUtils.lerp(pose.heading, doorHeading, turn), stride: 0, phase: 0 };
  }

  const { distance, stride, phase } = sampleWalk(doorwayWalk, doorwayElapsed);
  const across = curbAcross - distance;
  // The leading foot reaches the edge before the center of the passenger.
  const step = 1 - MathUtils.smoothstep(across, BUS_WIDTH / 2 + 0.09, curbAcross);
  return {
    ...doorPoint(across), heading: doorHeading, stride, phase,
    height: MathUtils.lerp(SIDEWALK_Y, parkedBus.height + BUS_DOOR.sill, step),
  };
}

export function getBusStopPassengers(visit: BusVisit, time: number): BusStopPassenger[] {
  if (visit.phase === 'departed') return [];
  if (visit.phase === 'stopped') {
    const elapsed = BUS_STOP.dwellSeconds - (visit.departAt - time);
    return queue.flatMap((passenger) => elapsed < passenger.boardsAt
      ? [{ index: passenger.index, pose: boardingPose(passenger, elapsed) }]
      : []);
  }

  const loopStartedAt = visit.loopStartedAt;
  if (loopStartedAt === null) return queue.map(({ index, waiting }) => ({ index, pose: waiting }));
  return queue.flatMap(({ index, refill, waiting }) => {
    const elapsed = time - loopStartedAt - 0.65 - index * REFILL_SPACING_SECONDS;
    if (elapsed < 0) return [];
    const pose = elapsed >= refill.duration ? waiting : sampleCurbWalk(refill, elapsed);
    return [{ index, pose }];
  });
}
