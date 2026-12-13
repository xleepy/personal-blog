import { MathUtils } from 'three';
import { storefrontSite } from './buildings';
import { cityDelivery, cityStreet, JUNCTION_X, SIDE_STREET_HALF_WIDTH, SIDE_STREET_OUTER_EDGE } from './sideStreet';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { SIDEWALK_Y, STREET_Y, WALK_RAMP, walkSegment } from './street';
import { walkingPhase } from './walkingGait';

// The courier's clock stops while waiting for the pavement to clear.
const DELIVERY_SECONDS = 7;
export type DeliveryStop = { phase: 'waiting' } | { phase: 'unloading'; elapsed: number };
export type DeliveryVisit = { phase: 'approaching' } | DeliveryStop | { phase: 'departed' };

export type DeliveryFrame = {
  delta: number;
  sideStreetWalkers: readonly number[];
  walkingSeconds: number;
  walkingRate: number;
};

const van = cityDelivery.stopPose;
const rearX = van.x - 0.84 * Math.cos(van.heading);
const rearZ = van.z + 0.84 * Math.sin(van.heading);
const curbX = JUNCTION_X + SIDE_STREET_HALF_WIDTH;
const pavementX = JUNCTION_X + SIDE_STREET_OUTER_EDGE;
const deliveryWall = storefrontSite(0).left;
const dropX = deliveryWall - 0.30;
const distance = dropX - rearX;
const pace = 0.68;
const duration = distance / pace + WALK_RAMP;
const loadSeconds = 0.38;
const unloadAt = loadSeconds + duration;
const returnAt = DELIVERY_SECONDS - unloadAt;
const roadDistance = cityStreet.roadLength - cityStreet.length + cityDelivery.stopDistance - 0.84;
const roadY = cityStreet.roadPoseAt(roadDistance).height;

export const deliveryLanding = {
  x: (deliveryWall + pavementX) / 2,
  z: rearZ,
  height: roadY + SIDEWALK_Y - STREET_Y,
  width: deliveryWall - pavementX,
};

const crossingX = (curbX + pavementX) / 2;
const outboundCrossing = loadSeconds + WALK_RAMP / 2 + (crossingX - rearX) / pace;
const returnCrossing = WALK_RAMP / 2 + (dropX - crossingX) / pace;

function pavementClear({ sideStreetWalkers, walkingSeconds, walkingRate }: DeliveryFrame, secondsToCrossing: number) {
  const crossingTime = walkingSeconds + secondsToCrossing * walkingRate;
  for (const index of sideStreetWalkers) {
    const walk = SIDE_STREET_WALKS[index];
    if (walk.route !== 'sidewalk' || walk.street !== cityStreet || walk.side !== -1) {
      continue;
    }
    const passing = sideStreetWalkerPose(walk, crossingTime);
    if (Math.abs(passing.z - rearZ) < 0.52) {
      return false;
    }
  }
  return true;
}

export function advanceDelivery(stop: DeliveryStop, frame: DeliveryFrame): DeliveryStop | { phase: 'departed' } {
  if (stop.phase === 'waiting') {
    return pavementClear(frame, outboundCrossing) ? { phase: 'unloading', elapsed: 0 } : stop;
  }

  const elapsed = stop.elapsed + frame.delta;
  // The forecast and the people present can change while the parcel is in transit.
  const startingReturn = stop.elapsed <= returnAt && elapsed > returnAt;
  if (startingReturn && !pavementClear(frame, returnCrossing)) {
    return { phase: 'unloading', elapsed: returnAt };
  }
  return elapsed >= DELIVERY_SECONDS ? { phase: 'departed' } : { phase: 'unloading', elapsed };
}

export function courierPose(elapsed: number) {
  const returning = elapsed >= returnAt;
  const time = returning ? elapsed - returnAt : elapsed - loadSeconds;
  const leg = walkSegment(distance, pace, MathUtils.clamp(time, 0, duration));
  const x = returning ? dropX - leg.distance : rearX + leg.distance;
  const curb = MathUtils.smoothstep(x, curbX - 0.07, curbX + 0.07);
  const height = MathUtils.lerp(roadY, deliveryLanding.height, curb);
  const turn = MathUtils.smoothstep(elapsed, unloadAt + 0.40, returnAt);
  const lower = MathUtils.smoothstep(elapsed, unloadAt, unloadAt + 0.40);
  const carrying = lower < 1;
  const load = MathUtils.smoothstep(elapsed, 0, loadSeconds);
  const parcelLift = load * (1 - lower);
  const parcelHeight = carrying ? height : deliveryLanding.height;
  const parcelX = carrying ? x : dropX;
  // The box slides through the hatch while the courier walks back empty-handed.
  const remaining = DELIVERY_SECONDS - elapsed;
  const received = 1 - MathUtils.smoothstep(remaining, 0.5, 1.4);
  const parcel = {
    x: parcelX + 0.14 + received * 0.26, z: rearZ, heading: 0,
    height: parcelHeight + 0.067 + 0.23 * parcelLift,
  };
  const crouch = Math.max(1 - load, lower * (1 - turn));
  return {
    x, z: rearZ, height, heading: turn * Math.PI, stride: leg.speed / pace,
    phase: walkingPhase(leg.distance), sit: 0.65 * crouch, carrying, parcel,
  };
}
