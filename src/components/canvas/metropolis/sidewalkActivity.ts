import { MathUtils } from 'three';
import { SIDEWALK_OFFSET, WALKERS, walkerPose, type Direction } from './street';
import type { SidewalkCrossing } from './traffic';
import { BUS_STOP, busStopPassingOffset } from './transit';

const CROSSING_RADIUS = 1.12;
const WALKING_LANE_OFFSET = 0.18;

type Walker = (typeof WALKERS)[number];

export type SidewalkWalker = {
  index: number;
  walker: Walker;
  pose: ReturnType<typeof walkerPose>;
  sidewalkOffset: number;
};

function reachesCrossing(walker: Walker, position: number, crossingX: number, deadline: number) {
  const from = (position - crossingX) * walker.direction;
  if (Math.abs(from) <= CROSSING_RADIUS) return true;
  if (from > 0) return false;
  return (walkerPose(walker, deadline).x - crossingX) * walker.direction >= -CROSSING_RADIUS;
}

export function getSidewalkActivity({ previousWalkers, crossings, time, walkingRate, daylight, parkActivity }: {
  previousWalkers: readonly SidewalkWalker[];
  crossings: ReadonlyMap<Direction, SidewalkCrossing>;
  time: number;
  walkingRate: number;
  daylight: number;
  parkActivity: number;
}) {
  const count = Math.round(WALKERS.length * MathUtils.lerp(0.65, 1, daylight) * MathUtils.lerp(0.90, 1, parkActivity));
  const walkers: SidewalkWalker[] = [];
  const crossingBusy: Record<Direction, boolean> = { 1: false, [-1]: false };

  for (let index = 0; index < count; index++) {
    const walker = WALKERS[index];
    const pose = walkerPose(walker, time);
    const crossing = crossings.get(walker.sidewalk);
    const approachingCrossing = crossing && reachesCrossing(
      walker, pose.x, crossing.x, time + crossing.crossingSeconds * walkingRate,
    );
    if (approachingCrossing) {
      // A committed turn delays newly appearing pedestrians.
      const newWalkerMustWait = crossing.turnCommitted && !previousWalkers.some((previous) => previous.index === index);
      if (newWalkerMustWait) continue;
      crossingBusy[walker.sidewalk] = true;
    }
    const walksBesideQueue = walker.sidewalk === BUS_STOP.direction && walker.direction !== BUS_STOP.direction;
    const passingRoom = walksBesideQueue ? BUS_STOP.direction * busStopPassingOffset(pose.x) : 0;
    const sidewalkOffset = walker.sidewalk * SIDEWALK_OFFSET + walker.direction * WALKING_LANE_OFFSET + passingRoom;
    walkers.push({ index, walker, pose, sidewalkOffset });
  }
  return { walkers, crossingBusy };
}
