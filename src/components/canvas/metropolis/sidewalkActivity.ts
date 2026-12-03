import { MathUtils } from 'three';
import { WALKERS, walkerPose, type Direction } from './street';
import { sideStreetCrossingTime, type LaneTraffic } from './traffic';

const CROSSING_RADIUS = 1.12;

type Walker = (typeof WALKERS)[number];

export type SidewalkWalker = {
  index: number;
  walker: Walker;
  pose: ReturnType<typeof walkerPose>;
};

function reachesCrossing(walker: Walker, position: number, x: number, deadline: number) {
  const from = (position - x) * walker.direction;
  if (Math.abs(from) <= CROSSING_RADIUS) return true;
  if (from > 0) return false;
  return (walkerPose(walker, deadline).x - x) * walker.direction >= -CROSSING_RADIUS;
}

export function getSidewalkActivity({ previousWalkers, traffic, time, walkingRate, grip, daylight, parkActivity }: {
  previousWalkers: readonly SidewalkWalker[];
  traffic: readonly LaneTraffic[];
  time: number;
  walkingRate: number;
  grip: number;
  daylight: number;
  parkActivity: number;
}) {
  const count = Math.round(WALKERS.length * MathUtils.lerp(0.65, 1, daylight) * MathUtils.lerp(0.90, 1, parkActivity));
  const crossings = new Map(traffic.map(({ street, turning }) => [street.direction, {
    x: street.crossing.x,
    deadline: time + sideStreetCrossingTime(street, grip) * walkingRate,
    carInCrossing: turning !== null
      && turning.distance > street.crossing.yieldAt
      && turning.distance < street.crossing.clearAt,
  }]));
  const walkers: SidewalkWalker[] = [];
  const crossingBusy: Record<Direction, boolean> = { 1: false, [-1]: false };

  for (let index = 0; index < count; index++) {
    const walker = WALKERS[index];
    const pose = walkerPose(walker, time);
    const crossing = crossings.get(walker.sidewalk);
    if (crossing && reachesCrossing(walker, pose.x, crossing.x, crossing.deadline)) {
      // Once a car has passed the yield line, keep new walkers out of its path.
      if (crossing.carInCrossing && !previousWalkers.some((previous) => previous.index === index)) continue;
      crossingBusy[walker.sidewalk] = true;
    }
    walkers.push({ index, walker, pose });
  }
  return { walkers, crossingBusy };
}
