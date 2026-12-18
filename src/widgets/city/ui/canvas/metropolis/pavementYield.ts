import { MathUtils } from 'three';
import { STREET_BLOCKS, storefrontSite } from './buildings';
import type { WalkingResident } from './pedestrianSpacing';
import { shortestTurn } from './residentRoutes';
import { localResidentRoute } from './localVisits';
import { homeRoutes, residentPose, type Resident } from './residents';
import { streetDepth, type Direction } from './street';
import { cafeFurniture } from './streetFurniture';

type Position = { x: number; z: number };
type Pose = NonNullable<ReturnType<typeof residentPose>>;

export type PavementYield = {
  waiter: number;
  passer: number;
  direction: Direction;
  from: Position;
  to: Position;
  startedAt: number;
  releasedAt: number | null;
};

const STEP_SECONDS = 0.70;
const MAX_WAIT_SECONDS = 3.25;

const MAX_RETREAT = 0.52;
const BODY_RADIUS = 0.11;
const PASSING_ROOM = 0.34;
const RETREAT_SAMPLES = [0.25, 0.5, 0.75, 1];

const frontages = STREET_BLOCKS.map((_, index) => storefrontSite(index));

function frontageOffset({ x, z }: Position) {
  return z - streetDepth(x);
}

function onFrontage(pose: Position) {
  const offset = frontageOffset(pose);
  return offset >= -2.40 && offset <= -1.86;
}

function walkingAlongFrontage(person: Resident, walker: WalkingResident) {
  if (person.activity.kind !== 'local' || person.activity.restUntil !== null) {
    return false;
  }

  const alignedWithFrontage = onFrontage(walker.pose) && Math.abs(Math.cos(walker.pose.heading)) > 0.76;
  return alignedWithFrontage && person.stride > 0;
}

function canYield(person: Resident, heading: number, direction: Direction) {
  switch (person.activity.kind) {
    case 'out':
      if (person.distance > homeRoutes(person.id).out.gate) {
        return false;
      }
      break;
    case 'back':
      if (person.distance < homeRoutes(person.id).back.clear) {
        return false;
      }
      break;
    case 'local':
      if (person.activity.restUntil !== null) {
        return false;
      }
      break;
    default:
      return false;
  }
  return person.stride < 0.1 || direction * Math.cos(heading) < 0.45;
}

function clearOfFrontage({ x, z }: Position) {
  return frontages.every(({ left, right, front, shop, shopCenter, shopSpan }) => {
    if (x + BODY_RADIUS < left || x - BODY_RADIUS > right) {
      return true;
    }
    if (shop === 'cafe' && streetDepth(shopCenter) - front > 2.8) {
      const { left: leftChair, right: rightChair } = cafeFurniture({ shopCenter, front });
      const nearFurniture = leftChair.x - 0.093 - BODY_RADIUS <= x && x <= rightChair.x + 0.093 + BODY_RADIUS;
      const clearance = nearFurniture ? 0.38 + BODY_RADIUS : BODY_RADIUS;
      return z >= front + clearance;
    }

    const nearDisplay = shop === 'market' && Math.abs(x - shopCenter) < shopSpan * 0.42 + BODY_RADIUS;
    const clearance = nearDisplay ? 0.25 + BODY_RADIUS : BODY_RADIUS;
    return z >= front + clearance;
  });
}

function throughOpenSpace(start: Position, end: Position, walking: readonly WalkingResident[], waiterId: number) {
  return RETREAT_SAMPLES.every((amount) => {
    const x = MathUtils.lerp(start.x, end.x, amount);
    const z = MathUtils.lerp(start.z, end.z, amount);
    return walking.every(({ id, pose }) => id === waiterId || Math.hypot(pose.x - x, pose.z - z) >= 0.30);
  });
}

function retreatPosition(
  waiter: WalkingResident,
  passer: WalkingResident,
  passerResident: Resident,
  walking: readonly WalkingResident[],
) {
  if (passerResident.activity.kind !== 'local') {
    return;
  }

  const { distance } = passerResident;
  const route = localResidentRoute(passerResident, passerResident.activity);
  const nextStop = distance < route.stopAt ? route.stopAt : route.length;
  const reach = Math.min(nextStop - distance, 2.55);
  const approach = Array.from({ length: 13 }, (_, index) => route.pose(distance + reach * index / 12));
  const retreatOffset = frontageOffset(passer.pose) - PASSING_ROOM;

  // A diagonal step also works when the straight retreat would reach a display or chair.
  for (const shift of [0, -0.18, 0.18, -0.28, 0.28]) {
    const x = waiter.pose.x + shift;
    const end = { x, z: streetDepth(x) + retreatOffset };
    const shortStep = Math.hypot(end.x - waiter.pose.x, end.z - waiter.pose.z) <= MAX_RETREAT;
    const clearsApproach = approach.every((position) => Math.hypot(position.x - end.x, position.z - end.z) >= 0.30);
    const clearRetreat = shortStep && clearsApproach && throughOpenSpace(waiter.pose, end, walking, waiter.id);
    if (!clearRetreat) {
      continue;
    }
    const withinPavement = RETREAT_SAMPLES.every((amount) => {
      const position = {
        x: MathUtils.lerp(waiter.pose.x, end.x, amount),
        z: MathUtils.lerp(waiter.pose.z, end.z, amount),
      };
      return clearOfFrontage(position);
    });
    if (withinPavement) {
      return end;
    }
  }
}

export function advancePavementYields({ previous, people, walking, chatting, time }: {
  previous: readonly PavementYield[];
  people: readonly Resident[];
  walking: readonly WalkingResident[];
  chatting: readonly number[];
  time: number;
}): PavementYield[] {
  const plans = previous.flatMap((plan) => {
    const waiter = walking.find(({ id }) => id === plan.waiter);
    if (!waiter) {
      return [];
    }
    if (plan.releasedAt !== null) {
      return time < plan.releasedAt + STEP_SECONDS ? [plan] : [];
    }

    const passer = walking.find(({ id }) => id === plan.passer);
    const offset = yieldStep(plan, time);
    const fallback = { x: waiter.pose.x - offset.x, z: waiter.pose.z - offset.z };
    const passed = passer && plan.direction * (passer.pose.x - waiter.pose.x) > 0.46;
    const leftPath = passer && !onFrontage(passer.pose)
      && Math.abs(frontageOffset(passer.pose) - frontageOffset(fallback)) >= PASSING_ROOM;
    const waitedLongEnough = time >= plan.startedAt + MAX_WAIT_SECONDS;
    const finished = !passer || passed || leftPath || waitedLongEnough;
    if (!finished) {
      return [plan];
    }

    // A follower may wait for this resident to rejoin the crossing queue. After the wait,
    // ordinary spacing handles that follower, and the original passer still has priority.
    const blockers = waitedLongEnough ? walking.filter(({ id }) => id === plan.passer) : walking;
    const canReturn = throughOpenSpace(waiter.pose, fallback, blockers, waiter.id);
    return [canReturn ? { ...plan, releasedAt: time } : plan];
  });

  for (const passer of walking) {
    const passerResident = people.find(({ id }) => id === passer.id);
    if (!passerResident || !walkingAlongFrontage(passerResident, passer)) {
      continue;
    }

    const occupied = chatting.includes(passer.id) || plans.some((plan) => plan.waiter === passer.id);
    if (occupied) {
      continue;
    }

    const direction = Math.cos(passer.pose.heading) > 0 ? 1 : -1;
    for (const waiter of walking) {
      const gap = direction * (waiter.pose.x - passer.pose.x);
      const outsidePassingRange = gap < 0.48 || gap > 1.12;
      if (outsidePassingRange || !onFrontage(waiter.pose) || chatting.includes(waiter.id)) {
        continue;
      }

      const lateralGap = Math.abs(frontageOffset(waiter.pose) - frontageOffset(passer.pose));
      const roomToPass = lateralGap >= 0.26;
      if (roomToPass || plans.some((plan) => plan.waiter === waiter.id || plan.passer === waiter.id)) {
        continue;
      }

      const waiterResident = people.find(({ id }) => id === waiter.id);
      if (!waiterResident || !canYield(waiterResident, waiter.pose.heading, direction)) {
        continue;
      }

      const base = residentPose(waiterResident);
      const end = retreatPosition(waiter, passer, passerResident, walking);
      if (!base || !end) {
        continue;
      }

      plans.push({
        waiter: waiter.id,
        passer: passer.id,
        direction,
        startedAt: time,
        releasedAt: null,
        from: { x: waiter.pose.x - base.x, z: waiter.pose.z - base.z },
        to: { x: end.x - base.x, z: end.z - base.z },
      });
    }
  }

  return plans;
}

function yieldStep(plan: PavementYield, time: number) {
  const stepTime = Math.min(time, plan.releasedAt ?? time) - plan.startedAt;
  const away = MathUtils.smoothstep(stepTime, 0, STEP_SECONDS);
  const returning = plan.releasedAt === null ? 0 : MathUtils.smoothstep(time - plan.releasedAt, 0, STEP_SECONDS);
  const remaining = 1 - returning;
  return {
    x: MathUtils.lerp(plan.from.x, plan.to.x, away) * remaining,
    z: MathUtils.lerp(plan.from.z, plan.to.z, away) * remaining,
    turnProgress: away * remaining,
  };
}

function yieldHeading(person: Resident, pose: Pose, plan: PavementYield, step: ReturnType<typeof yieldStep>) {
  if (person.activity.kind === 'out') {
    const route = homeRoutes(person.id).out;
    const crossing = route.pose((route.gate + route.clear) / 2);
    const roadHeading = Math.atan2(pose.z + plan.to.z - crossing.z, crossing.x - pose.x - plan.to.x);
    return pose.heading + shortestTurn(pose.heading, roadHeading) * step.turnProgress;
  }

  const stepHeading = Math.atan2(plan.from.z - plan.to.z, plan.to.x - plan.from.x);
  // Take the closest orientation that allows a forward or backward step.
  const turn = MathUtils.euclideanModulo(stepHeading - pose.heading + Math.PI / 2, Math.PI) - Math.PI / 2;
  return pose.heading + turn * MathUtils.smoothstep(Math.hypot(step.x, step.z), 0, 0.26);
}

export function yieldingPose(person: Resident, pose: Pose, plan: PavementYield, time: number, delta: number): Pose {
  const step = yieldStep(plan, time);
  const before = yieldStep(plan, time - delta);
  const travelled = Math.hypot(step.x - before.x, step.z - before.z);
  return {
    ...pose,
    heading: yieldHeading(person, pose, plan, step),
    stride: delta > 0 ? Math.min(1, travelled / (0.78 * delta)) : 0,
    x: pose.x + step.x,
    z: pose.z + step.z,
  };
}
