import { CubicBezierCurve3, Vector3 } from 'three';
import { JUNCTION_RIGHT, SIDE_STREET_HALF_WIDTH, SIDE_STREET_WALK_WIDTH, cityStreet, parkStreet, type SideStreet } from './sideStreet';
import { SIDEWALK_Y, STREET_Y, WALK_RAMP, streetDepth, streetHeading, walkRoundTrip, walkSegment, type Direction } from './street';
import { walkingPhase } from './walkingGait';

type WalkTiming = {
  pace: number;
  rest: number;
  offset: number;
};

type SideStreetWalk = WalkTiming & (
  { route: 'sidewalk'; street: SideStreet; side: Direction; start: number; end: number }
  | { route: 'boulevard' }
);

const SIDEWALK_CENTRE = SIDE_STREET_HALF_WIDTH + SIDE_STREET_WALK_WIDTH / 2;
const PARK_STREET_ENTRY = parkStreet.roadLength - 0.3;
const PARK_STREET_CORNER = parkStreet.sidewalkStart + 0.16;
const BOULEVARD_CORNER = JUNCTION_RIGHT + 1;
const BOULEVARD_EXIT = 48;
const APRON_LANE = 2.20;

function sidewalkPose(street: SideStreet, distance: number, side: Direction) {
  const pose = street.roadPoseAt(distance, side * SIDEWALK_CENTRE);
  return { ...pose, height: pose.height + (SIDEWALK_Y - STREET_Y) };
}

function apronPose(x: number) {
  return { x, z: streetDepth(x) + APRON_LANE, height: SIDEWALK_Y, heading: streetHeading(x, 1) };
}

const cornerStart = sidewalkPose(parkStreet, PARK_STREET_CORNER, -1);
const cornerEnd = apronPose(BOULEVARD_CORNER);
// Stay on the inside pavement while turning east towards the city.
const corner = new CubicBezierCurve3(
  new Vector3(cornerStart.x, cornerStart.height, cornerStart.z),
  new Vector3(cornerStart.x, SIDEWALK_Y, cornerStart.z - 0.44),
  new Vector3(cornerEnd.x - 0.36, SIDEWALK_Y, cornerEnd.z + Math.sin(cornerEnd.heading) * 0.36),
  new Vector3(cornerEnd.x, SIDEWALK_Y, cornerEnd.z),
);
const cornerLength = corner.getLength();
const sideStreetLength = PARK_STREET_ENTRY - PARK_STREET_CORNER;
const throughLength = sideStreetLength + cornerLength + BOULEVARD_EXIT - BOULEVARD_CORNER;

export const SIDE_STREET_WALKS: readonly SideStreetWalk[] = [
  { route: 'sidewalk', street: cityStreet, side: 1, start: 1.40, end: 9.40, pace: 0.62, rest: 1.4, offset: 3.2 },
  { route: 'boulevard', pace: 0.71, rest: 12, offset: 31 },
  { route: 'sidewalk', street: cityStreet, side: -1, start: 1.85, end: 12.35, pace: 0.58, rest: 2.0, offset: 10.1 },
  { route: 'sidewalk', street: parkStreet, side: 1, start: 2.75, end: 12.10, pace: 0.69, rest: 1.2, offset: 1.9 },
  { route: 'sidewalk', street: cityStreet, side: 1, start: 10.40, end: 17.30, pace: 0.54, rest: 1.8, offset: 15.9 },
  { route: 'sidewalk', street: parkStreet, side: 1, start: 13.20, end: 20.05, pace: 0.64, rest: 1.6, offset: 7.7 },
];

function throughPose(distance: number) {
  if (distance < sideStreetLength) {
    const pose = sidewalkPose(parkStreet, PARK_STREET_ENTRY - distance, -1);
    return { ...pose, heading: pose.heading + Math.PI };
  }
  const fromCorner = distance - sideStreetLength;
  if (fromCorner < cornerLength) {
    const progress = fromCorner / cornerLength;
    const point = corner.getPointAt(progress);
    const tangent = corner.getTangentAt(progress);
    return { x: point.x, z: point.z, height: point.y, heading: Math.atan2(-tangent.z, tangent.x) };
  }
  return apronPose(BOULEVARD_CORNER + fromCorner - cornerLength);
}

export function sideStreetWalkerPose(walk: SideStreetWalk, time: number) {
  if (walk.route === 'boulevard') {
    const duration = throughLength / walk.pace + WALK_RAMP;
    const elapsed = (time + walk.offset) % (duration + walk.rest);
    const { distance, speed } = walkSegment(throughLength, walk.pace, Math.min(elapsed, duration));
    return { ...throughPose(distance), stride: speed / walk.pace, phase: walkingPhase(distance) };
  }
  const { position, turnAngle, stride, phase } = walkRoundTrip(walk, time);
  const pose = sidewalkPose(walk.street, position, walk.side);
  return { ...pose, heading: pose.heading + turnAngle, stride, phase };
}
