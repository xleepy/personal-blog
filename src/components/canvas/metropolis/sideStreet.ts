import { CubicBezierCurve3, CurvePath, MathUtils, Vector3 } from 'three';
import {
  LANE_OFFSET, SIDEWALK_OFFSET, SIDEWALK_OUTSIDE, STREET_HALF_WIDTH, STREET_Y, streetDepth, streetHeading, type Direction,
} from './street';

export const SIDE_STREET_HALF_WIDTH = 0.68;

type RoadPoint = [x: number, z: number];
type RoadPose = { x: number; z: number; heading: number; height: number };
type BranchPlan = {
  direction: Direction;
  startX: number;
  bendX: number;
  bendDepth: number;
  finish: [RoadPoint, RoadPoint];
};

function sidewalkCrossing(poseAt: (distance: number) => RoadPose, length: number, direction: Direction) {
  let center: { x: number; distance: number } | undefined;
  let yieldAt = 0;
  let boulevardClearAt = 0;
  for (let distance = 0; distance < length; distance += 0.025) {
    const { x, z, heading } = poseAt(distance);
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    let minOffset = Infinity;
    let maxOffset = -Infinity;
    // Measure both bumpers and mirrors of the longest van against the curb.
    for (const along of [-0.66, 0.66]) {
      for (const across of [-0.27, 0.27]) {
        const cornerX = x + along * cos + across * sin;
        const cornerZ = z - along * sin + across * cos;
        const offset = (cornerZ - streetDepth(cornerX)) * direction;
        minOffset = Math.min(minOffset, offset);
        maxOffset = Math.max(maxOffset, offset);
      }
    }
    if (maxOffset < STREET_HALF_WIDTH - 0.015) yieldAt = distance;
    if (!boulevardClearAt && minOffset > STREET_HALF_WIDTH + 0.07) boulevardClearAt = distance;
    if (!center && (z - streetDepth(x)) * direction >= SIDEWALK_OFFSET) center = { x, distance };
    if (center && minOffset > SIDEWALK_OUTSIDE + 0.09) {
      return { ...center, yieldAt, boulevardClearAt, clearAt: distance };
    }
  }
  throw new Error('The side street must clear the sidewalk');
}

function createSideStreet({ direction, startX, bendX, bendDepth, finish }: BranchPlan) {
  const startZ = streetDepth(startX) + direction * LANE_OFFSET;
  const heading = streetHeading(startX, direction);
  const bend = new Vector3(bendX, 0, startZ + direction * bendDepth);
  const route = new CurvePath<Vector3>();
  route.add(new CubicBezierCurve3(
    new Vector3(startX, 0, startZ),
    new Vector3(startX + 1.45 * Math.cos(heading), 0, startZ - 1.45 * Math.sin(heading)),
    new Vector3(bend.x, 0, bend.z - direction * 1.55),
    bend,
  ));
  route.add(new CubicBezierCurve3(
    bend,
    new Vector3(bend.x, 0, bend.z + direction * 5.1),
    new Vector3(finish[0][0], 0, finish[0][1]),
    new Vector3(finish[1][0], 0, finish[1][1]),
  ));

  const length = route.getLength();
  function poseAt(distance: number): RoadPose {
    const progress = MathUtils.clamp(distance / length, 0, 1);
    const { x, z } = route.getPoint(progress);
    const tangent = route.getTangent(progress);
    return {
      x,
      z,
      heading: Math.atan2(-tangent.z, tangent.x),
      height: STREET_Y + 0.003 + 0.046 * MathUtils.smoothstep(distance, 0.18, 0.62),
    };
  }

  return {
    direction, startX, length, poseAt,
    crossing: sidewalkCrossing(poseAt, length, direction),
    samples: route.getSpacedPoints(Math.ceil(length * 3)),
  };
}

export type SideStreet = ReturnType<typeof createSideStreet>;

export const parkStreet = createSideStreet({
  direction: 1, startX: -16.65, bendX: -14.2, bendDepth: 3.75, finish: [[-10.9, 23.8], [-17, 35]],
});
export const cityStreet = createSideStreet({
  direction: -1, startX: -13.1, bendX: -15.36, bendDepth: 3.55, finish: [[-15.65, -12.7], [-11.6, -16.8]],
});

export function isNearSideStreet(x: number, z: number, clearance: number) {
  const street = z >= streetDepth(x) ? parkStreet : cityStreet;
  return street.samples.some((point) => (point.x - x) ** 2 + (point.z - z) ** 2 < clearance ** 2);
}
