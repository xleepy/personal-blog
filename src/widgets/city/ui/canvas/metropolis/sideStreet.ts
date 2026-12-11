import { CubicBezierCurve3, CurvePath, LineCurve3, MathUtils, Vector3 } from 'three';
import {
  LANE_OFFSET, LONGEST_CAR_HALF_LENGTH, LONGEST_CAR_HALF_WIDTH, PARK_APRON_OUTSIDE, SIDEWALK_OFFSET,
  SIDEWALK_OUTSIDE, SIDEWALK_Y, STREET_HALF_WIDTH, STREET_Y, streetDepth, streetSlope, type Direction,
} from './street';

export const JUNCTION_X = -15;
export const SIDE_STREET_HALF_WIDTH = 0.78;
export const SIDE_STREET_WALK_WIDTH = 0.58;
export const SIDE_STREET_OUTER_EDGE = SIDE_STREET_HALF_WIDTH + SIDE_STREET_WALK_WIDTH;
export const JUNCTION_LEFT = JUNCTION_X - SIDE_STREET_HALF_WIDTH;
export const JUNCTION_RIGHT = JUNCTION_X + SIDE_STREET_HALF_WIDTH;

const TURN_RADIUS = 1.48;
const QUARTER_TURN_HANDLE = TURN_RADIUS * 0.55228475;
const TURN_JOIN_OUTWARD = LANE_OFFSET + TURN_RADIUS;
const STRAIGHT_END_OUTWARD = 4.4;

type RoadPoint = [x: number, z: number];
type RoadPose = { x: number; z: number; heading: number; height: number };
type BranchPlan = { direction: Direction; finish: [RoadPoint, RoadPoint] };

function sidewalkCrossing(poseAt: (distance: number) => RoadPose, length: number, direction: Direction) {
  let crossingDistance: number | undefined;
  let yieldAt = 0;
  let boulevardClearAt = 0;
  for (let distance = 0; distance < length; distance += 0.025) {
    const { x, z, heading } = poseAt(distance);
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    let minOffset = Infinity;
    let maxOffset = -Infinity;
    for (const along of [-LONGEST_CAR_HALF_LENGTH, 0, LONGEST_CAR_HALF_LENGTH]) {
      for (const across of [-LONGEST_CAR_HALF_WIDTH, LONGEST_CAR_HALF_WIDTH]) {
        const edgeX = x + along * cos + across * sin;
        const edgeZ = z - along * sin + across * cos;
        const outward = (edgeZ - streetDepth(edgeX)) * direction;
        minOffset = Math.min(minOffset, outward);
        maxOffset = Math.max(maxOffset, outward);
      }
    }

    const entirelyOnBoulevard = maxOffset < STREET_HALF_WIDTH - 0.015;
    if (entirelyOnBoulevard) {
      yieldAt = distance;
    }

    const firstBoulevardClearance = !boulevardClearAt && minOffset > STREET_HALF_WIDTH + 0.07;
    if (firstBoulevardClearance) {
      boulevardClearAt = distance;
    }

    const reachedSidewalkCentre = crossingDistance === undefined && (z - streetDepth(x)) * direction >= SIDEWALK_OFFSET;
    if (reachedSidewalkCentre) {
      crossingDistance = distance;
    }

    const beyondSidewalk = minOffset > SIDEWALK_OUTSIDE + 0.09;
    if (crossingDistance !== undefined && beyondSidewalk) {
      return { x: JUNCTION_X, distance: crossingDistance, yieldAt, boulevardClearAt, clearAt: distance };
    }
  }
  throw new Error('The side street must clear the sidewalk');
}

function createSideStreet({ direction, finish }: BranchPlan) {
  // The road plan measures outward from the boulevard, so the mouth shares the boulevard's curb.
  const planPoint = ([x, z]: RoadPoint) => new Vector3(x, 0, direction * (z - streetDepth(x)));
  const startX = JUNCTION_X - direction * TURN_RADIUS;
  const join = new Vector3(JUNCTION_X, 0, TURN_JOIN_OUTWARD);
  const approach = new CubicBezierCurve3(
    new Vector3(startX, 0, LANE_OFFSET),
    new Vector3(startX + direction * QUARTER_TURN_HANDLE, 0, LANE_OFFSET),
    new Vector3(JUNCTION_X, 0, TURN_JOIN_OUTWARD - QUARTER_TURN_HANDLE),
    join,
  );
  const straightEnd = new Vector3(JUNCTION_X, 0, STRAIGHT_END_OUTWARD);
  const road = new CurvePath<Vector3>();
  road.add(new LineCurve3(new Vector3(JUNCTION_X, 0, STREET_HALF_WIDTH), straightEnd));
  road.add(new CubicBezierCurve3(
    straightEnd,
    new Vector3(JUNCTION_X, 0, STRAIGHT_END_OUTWARD + 5.1),
    planPoint(finish[0]),
    planPoint(finish[1]),
  ));

  function worldPose(point: Vector3, tangent: Vector3, across = 0): RoadPose {
    const x = point.x - tangent.z * across;
    const outward = point.z + tangent.x * across;
    const worldTangentZ = streetSlope(x) * tangent.x + direction * tangent.z;
    return {
      x,
      z: streetDepth(x) + direction * outward,
      heading: Math.atan2(-worldTangentZ, tangent.x),
      height: STREET_Y + 0.046 * MathUtils.smoothstep(point.z, PARK_APRON_OUTSIDE, STRAIGHT_END_OUTWARD),
    };
  }

  const roadLength = road.getLength();
  function roadPoseAt(distance: number, across = 0): RoadPose {
    const progress = MathUtils.clamp(distance / roadLength, 0, 1);
    return worldPose(road.getPoint(progress), road.getTangent(progress), across);
  }

  const approachLength = approach.getLength();
  const joinDistance = TURN_JOIN_OUTWARD - STREET_HALF_WIDTH;
  const length = approachLength + roadLength - joinDistance;
  function poseAt(distance: number): RoadPose {
    if (distance >= approachLength) {
      return roadPoseAt(joinDistance + distance - approachLength);
    }
    const progress = MathUtils.clamp(distance / approachLength, 0, 1);
    return worldPose(approach.getPointAt(progress), approach.getTangentAt(progress));
  }

  const sidewalkEnd = direction === 1 ? PARK_APRON_OUTSIDE : SIDEWALK_OUTSIDE;
  return {
    direction, startX, length, poseAt, roadLength, roadPoseAt,
    sidewalkStart: sidewalkEnd - STREET_HALF_WIDTH,
    crossing: sidewalkCrossing(poseAt, length, direction),
    samples: road.getSpacedPoints(Math.ceil(roadLength * 4)).map(({ x, z }) => ({ x, z: streetDepth(x) + direction * z })),
  };
}

export type SideStreet = ReturnType<typeof createSideStreet>;

export const parkStreet = createSideStreet({ direction: 1, finish: [[-10.9, 23.8], [-17, 35]] });
export const cityStreet = createSideStreet({ direction: -1, finish: [[-15.65, -12.7], [-11.6, -16.8]] });

const deliveryShiftStart = cityStreet.crossing.clearAt + 0.2;
const deliveryStopDistance = deliveryShiftStart + 2;
const deliveryShiftEnd = deliveryStopDistance + 2;
const DELIVERY_OFFSET = 0.40;

function deliveryPoint(distance: number): RoadPose {
  const pose = cityStreet.poseAt(distance);
  const moveAside = MathUtils.smoothstep(distance, deliveryShiftStart, deliveryStopDistance);
  const moveBack = MathUtils.smoothstep(distance, deliveryStopDistance, deliveryShiftEnd);
  const offset = DELIVERY_OFFSET * (moveAside - moveBack);
  return {
    ...pose,
    x: pose.x + Math.sin(pose.heading) * offset,
    z: pose.z + Math.cos(pose.heading) * offset,
  };
}

function deliveryPoseAt(distance: number): RoadPose {
  if (distance <= deliveryShiftStart || distance >= deliveryShiftEnd) {
    return cityStreet.poseAt(distance);
  }
  const pose = deliveryPoint(distance);
  const near = deliveryPoint(distance - 0.01);
  const far = deliveryPoint(distance + 0.01);
  return { ...pose, heading: Math.atan2(near.z - far.z, far.x - near.x) };
}

export const cityDelivery = {
  stopDistance: deliveryStopDistance,
  stopPose: deliveryPoseAt(deliveryStopDistance),
  poseAt: deliveryPoseAt,
};

export function boulevardWalkingHeight(x: number) {
  const mouthEdgeDistance = Math.abs(x - JUNCTION_X) - SIDE_STREET_HALF_WIDTH;
  const curbTransition = MathUtils.smoothstep(mouthEdgeDistance, -0.10, 0.10);
  return MathUtils.lerp(STREET_Y, SIDEWALK_Y, curbTransition);
}

export function isNearSideStreet(x: number, z: number, margin: number) {
  const street = z >= streetDepth(x) ? parkStreet : cityStreet;
  const clearance = SIDE_STREET_OUTER_EDGE + margin;
  return street.samples.some((point) => (point.x - x) ** 2 + (point.z - z) ** 2 < clearance ** 2);
}
