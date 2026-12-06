import { MathUtils } from 'three';
import { SIDEWALK_OFFSET, STREET_END, WALKERS, walkerPose, type Direction } from './street';
import type { SidewalkCrossing } from './traffic';
import { BUS_STOP, busStopPassingOffset } from './transit';

const CROSSING_RADIUS = 1.12;
const WALKING_LANE_OFFSET = 0.18;

type Walker = (typeof WALKERS)[number];

export type SidewalkWalker = {
  index: number;
  walker: Walker;
  time: number;
  pose: ReturnType<typeof walkerPose>;
  sidewalkOffset: number;
};

function reachesCrossing(walker: Walker, position: number, crossingX: number, deadline: number) {
  const from = (position - crossingX) * walker.direction;
  if (Math.abs(from) <= CROSSING_RADIUS) {
    return true;
  }
  if (from > 0) {
    return false;
  }
  return (walkerPose(walker, deadline).x - crossingX) * walker.direction >= -CROSSING_RADIUS;
}

function approachRate(person: SidewalkWalker, neighbours: readonly SidewalkWalker[]) {
  const { walker, pose } = person;
  for (const other of neighbours) {
    if (other.walker.sidewalk !== walker.sidewalk || other.walker.direction !== walker.direction) {
      continue;
    }
    const gap = (other.pose.x - pose.x) * walker.direction;
    if (gap > 0.38 && gap < 1 && walker.pace > other.pose.stride * other.walker.pace) {
      return Math.max(0.8, other.pose.stride * other.walker.pace / walker.pace);
    }
  }
  return 1;
}

// Keep a stable passing side even as two neighbours exchange their order along the street.
// Make room on the pavement away from the kerb, including for oncoming pedestrians.
function spaceWalkers(walkers: SidewalkWalker[]) {
  for (const direction of [1, -1]) {
    const lane = walkers.filter(({ walker }) => walker.sidewalk === direction)
      .sort((a, b) => direction * (a.walker.direction - b.walker.direction) || a.index - b.index);
    for (let i = 1; i < lane.length; i++) {
      const person = lane[i];
      for (let j = 0; j < i; j++) {
        const other = lane[j];
        const gap = Math.abs(person.pose.x - other.pose.x);
        if (gap >= 1.15) {
          continue;
        }
        const room = 0.32 * (1 - MathUtils.smoothstep(gap, 0.26, 1.15));
        person.sidewalkOffset = direction * Math.max(direction * person.sidewalkOffset, direction * other.sidewalkOffset + room);
      }
    }
  }
}

export function getSidewalkActivity({ previousWalkers, crossings, time, delta, initial, walkingRate, daylight, parkActivity }: {
  previousWalkers: readonly SidewalkWalker[];
  crossings: ReadonlyMap<Direction, SidewalkCrossing>;
  time: number;
  delta: number;
  initial: boolean;
  walkingRate: number;
  daylight: number;
  parkActivity: number;
}) {
  const count = Math.round(WALKERS.length * MathUtils.lerp(0.65, 1, daylight) * MathUtils.lerp(0.90, 1, parkActivity));
  const walkers: SidewalkWalker[] = [];
  const crossingBusy: Record<Direction, boolean> = { 1: false, [-1]: false };

  for (const [index, walker] of WALKERS.entries()) {
    const previous = previousWalkers.find((person) => person.index === index);
    if (!previous && index >= count) {
      continue;
    }
    const rate = previous ? approachRate(previous, previousWalkers) : 1;
    const entryTime = initial ? time : -walker.offset;
    let clock = previous ? previous.time + delta * walkingRate * rate : entryTime;
    let pose = walkerPose(walker, clock);
    pose.stride *= rate;
    if (index >= count && Math.abs(pose.x) > STREET_END - 1) {
      continue;
    }
    if (!previous && !initial && previousWalkers.some((other) =>
      other.walker.sidewalk === walker.sidewalk && Math.abs(other.pose.x - pose.x) < 1)) {
      continue;
    }

    const crossing = crossings.get(walker.sidewalk);
    const needsCrossing = crossing && reachesCrossing(walker, pose.x, crossing.x, clock + crossing.crossingSeconds * walkingRate);
    const carHasPriority = needsCrossing && crossing.turnCommitted;
    if (carHasPriority && !previous) {
      continue;
    }
    if (carHasPriority && previous) {
      const approaching = (previous.pose.x - crossing.x) * walker.direction < -CROSSING_RADIUS;
      if (approaching && Math.abs(pose.x - crossing.x) <= CROSSING_RADIUS) {
        clock = previous.time;
        pose = { ...previous.pose, stride: 0 };
      }
    }
    if (needsCrossing) {
      crossingBusy[walker.sidewalk] = true;
    }
    const walksBesideQueue = walker.sidewalk === BUS_STOP.direction && walker.direction !== BUS_STOP.direction;
    const passingRoom = walksBesideQueue ? BUS_STOP.direction * busStopPassingOffset(pose.x) : 0;
    const sidewalkOffset = walker.sidewalk * SIDEWALK_OFFSET + walker.direction * WALKING_LANE_OFFSET + passingRoom;
    walkers.push({ index, walker, time: clock, pose, sidewalkOffset });
  }
  spaceWalkers(walkers);
  return { walkers, crossingBusy };
}
