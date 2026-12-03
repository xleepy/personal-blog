import { SIDE_STREET_HALF_WIDTH, SIDE_STREET_WALK_WIDTH, cityStreet, parkStreet, type SideStreet } from './sideStreet';
import { SIDEWALK_Y, STREET_Y, walkRoundTrip, type Direction } from './street';

type SideStreetWalk = {
  street: SideStreet;
  side: Direction;
  start: number;
  end: number;
  pace: number;
  rest: number;
  offset: number;
};

export const SIDE_STREET_WALKS: readonly SideStreetWalk[] = [
  { street: cityStreet, side: 1, start: 1.40, end: 9.40, pace: 0.62, rest: 1.4, offset: 3.2 },
  { street: parkStreet, side: -1, start: 2.25, end: 9.85, pace: 0.71, rest: 1.9, offset: 5.2 },
  { street: cityStreet, side: -1, start: 1.85, end: 12.35, pace: 0.58, rest: 2.0, offset: 10.1 },
  { street: parkStreet, side: 1, start: 2.75, end: 12.10, pace: 0.69, rest: 1.2, offset: 1.9 },
  { street: cityStreet, side: 1, start: 10.40, end: 17.30, pace: 0.54, rest: 1.8, offset: 15.9 },
  { street: parkStreet, side: -1, start: 10.95, end: 17.80, pace: 0.64, rest: 1.6, offset: 7.7 },
];

export function sideStreetWalkerPose(walk: SideStreetWalk, time: number) {
  const { position, turnAngle, stride, phase } = walkRoundTrip(walk, time);
  const across = walk.side * (SIDE_STREET_HALF_WIDTH + SIDE_STREET_WALK_WIDTH / 2);
  const pose = walk.street.roadPoseAt(position, across);
  return { ...pose, height: pose.height + (SIDEWALK_Y - STREET_Y), heading: pose.heading + turnAngle, stride, phase };
}
