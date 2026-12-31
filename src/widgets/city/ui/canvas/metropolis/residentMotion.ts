import { MathUtils } from 'three';
import { gestureFor } from './gestures';
import type { Interaction } from './interactions';
import { hasShoppingBag } from './market';
import type { Resident } from './residents';
import type { WalkerAction } from './walkerModel';
import { PARK_WALKERS } from './parkRoutes';
import type { WalkingResident } from './pedestrianSpacing';
import { shortestTurn } from './residentRoutes';
import { SIDE_STREET_WALKS } from './sideStreetWalkers';
import { WALKERS } from './street';

type Gesture = { lift: number; nod: number; leftHand: boolean };
export type VisibleResident = WalkingResident & { lookIndex: number; facing: number; gesture?: Gesture };
const FIRST_RESIDENT = WALKERS.length + PARK_WALKERS.length + SIDE_STREET_WALKS.length;

export function residentAction(person: Resident, time: number): WalkerAction | undefined {
  const { activity, stride } = person;
  if (activity.kind === 'stop') {
    const waiting = activity.joinedAt !== null && !stride ? time - activity.joinedAt : 0;
    return { running: activity.hurrying && stride > 0, waiting };
  }
  if (activity.kind === 'selling' && activity.arranging) {
    return { browsing: activity.arranging };
  }
  if (hasShoppingBag(person)) {
    return { shoppingBag: true };
  }
  if (activity.kind !== 'local' || activity.restUntil === null) {
    return;
  }
  const remaining = activity.restUntil - time;
  if (activity.place === 'cafe') {
    return { sip: Math.max(0, Math.sin(remaining * 1.24)) ** 2 };
  }
  if (activity.waitingSince !== undefined) {
    return { waiting: time - activity.waitingSince };
  }
  // Browse the trays, then lower the hand before taking the bag.
  const inspecting = 0.6 + 0.4 * Math.cos(remaining * 2.8);
  return { browsing: inspecting * MathUtils.smoothstep(remaining, 0.7, 1.3) };
}

export function umbrellaOpening(index: number, umbrellaOpen: number, canopy = 1) {
  if (index % 3 === 1) {
    return 0;
  }
  const delay = (index % 5) * 0.15;
  return canopy * MathUtils.smoothstep(umbrellaOpen, delay, delay + 0.4);
}

// Keep the route tangent for navigation. The body catches up even when a conversation
// ends early, e.g. the bus arrives while someone is facing the back of the queue.
const TURN_RATE = Math.PI * 1.65;
const GESTURE_SECONDS = 0.22;

function animateGesture(previous: Gesture | undefined, current: ReturnType<typeof gestureFor>,
  { facing, holdingUmbrella, delta }: { facing: number; holdingUmbrella: boolean; delta: number }) {
  if (!previous && !current) {
    return;
  }
  const limit = delta / GESTURE_SECONDS;
  const move = (from = 0, to = 0) => from + MathUtils.clamp(to - from, -limit, limit);
  // Finish lowering a raised right hand before continuing the gesture on the left.
  const preferLeft = holdingUmbrella || Math.cos(facing) < 0;
  const leftHand = previous?.lift ? previous.leftHand : preferLeft;
  const releaseRight = holdingUmbrella && !leftHand;
  const lift = move(previous?.lift, releaseRight ? 0 : current?.lift);
  const nod = move(previous?.nod, current?.nod);
  if (lift || nod) {
    return { lift, nod, leftHand };
  }
}

type MotionFrame = { active: readonly Interaction[]; time: number; delta: number; umbrellaOpen: number };

export function faceResidents(walkers: readonly WalkingResident[], previous: readonly VisibleResident[],
  { active, time, delta, umbrellaOpen }: MotionFrame): VisibleResident[] {
  const maxTurn = TURN_RATE * delta;
  return walkers.map((walker) => {
    const before = previous.find(({ id }) => id === walker.id);
    const current = gestureFor(walker, walkers, active, time);
    const target = current?.heading ?? walker.pose.heading;
    const start = before?.facing ?? target;
    const turn = MathUtils.clamp(shortestTurn(start, target), -maxTurn, maxTurn);
    const facing = start + turn;
    const lookIndex = FIRST_RESIDENT + walker.id;
    const holdingUmbrella = umbrellaOpening(lookIndex, umbrellaOpen, walker.pose.umbrella) > 0;
    const gesture = animateGesture(before?.gesture, current, { facing, holdingUmbrella, delta });
    return { ...walker, lookIndex, facing, gesture };
  });
}
