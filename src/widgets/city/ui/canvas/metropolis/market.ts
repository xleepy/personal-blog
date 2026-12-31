import { MathUtils } from 'three';
import { APARTMENTS_PER_HOME, HOMES, doorway } from './buildings';
import {
  LOCAL_EXIT_CLEARANCE, LOCAL_ROUTES, frontagePath, market as marketSite, roundedPavementRoute,
} from './residentRoutes';
import type { Resident } from './residents';
import { isMarketShift } from './routines';
import { SIDEWALK_Y, advanceWalkSegment } from './street';
import type { LaneTraffic } from './traffic';
import { walkingPhase } from './walkingGait';

export const FRUIT_TRAYS = ['#de6144', '#f6ba43', '#91b84b'] as const;

const counter = {
  x: marketSite.shopCenter + marketSite.shopSpan * 0.21,
  z: marketSite.front + 0.46,
  height: SIDEWALK_Y,
};
const sellerRoutes = HOMES.map((home) => {
  const door = { ...doorway(home), height: SIDEWALK_Y };
  return {
    out: roundedPavementRoute([door, ...frontagePath(door.x, counter.x, -2.04), counter]),
    back: roundedPavementRoute([counter, ...frontagePath(counter.x, door.x, -2.22), door]),
  };
});

export type MarketActivity =
  | { kind: 'selling'; leaving: boolean; arranging: number }
  | { kind: 'marketQueue'; called?: boolean };

export type MarketState = {
  opening: number;
  display: number;
  supply: number;
  lastDeliveryTrip: number | null;
};

export function createMarket(): MarketState {
  // One tray held over from yesterday; further stock arrives in the delivery van.
  return { opening: 0, display: 0, supply: 1, lastDeliveryTrip: null };
}

export function needsDelivery(market: MarketState) {
  return market.supply <= 1;
}

export function canShop(person: Resident, market: MarketState, traffic: readonly LaneTraffic[]) {
  if (market.supply > 0) {
    return true;
  }
  // A request alone doesn't promise fresh fruit. The van may miss its turn or stop for the night.
  return person.routine.patience >= 0.5 && traffic.some(({ turning, vehicles }) =>
    (turning?.delivery && turning.delivery.phase !== 'departed')
    || vehicles.some((vehicle) => vehicle.kind === 'car' && vehicle.route === 'delivery'),
  );
}

export function sellerDeparture(person: Resident): Resident {
  return {
    ...person, purpose: 'work', distance: 0, stride: 0,
    activity: { kind: 'selling', leaving: false, arranging: 0 },
  };
}

export function marketQueueVisit(people: readonly Resident[]) {
  const seller = people.some(({ activity }) => activity.kind === 'selling' && !activity.leaving);
  if (seller && !people.some(({ activity }) => activity.kind === 'marketQueue')) {
    return { place: 'market', queued: true } as const;
  }
}

export function hasShoppingBag({ activity }: Resident) {
  if (activity.kind === 'visit') {
    return (activity.phase === 'approach' || activity.phase === 'return') && activity.bringingFruit;
  }
  return activity.kind === 'local' && activity.place === 'market' && !!activity.shoppingBag;
}

function customerRoute(id: number) {
  return LOCAL_ROUTES[Math.floor(id / APARTMENTS_PER_HOME)].market;
}

function sellerRoute(id: number, leaving: boolean) {
  const routes = sellerRoutes[Math.floor(id / APARTMENTS_PER_HOME)];
  return leaving ? routes.back : routes.out;
}

export function isAtStall({ id, activity, distance }: Resident) {
  return activity.kind === 'selling' && !activity.leaving && distance >= sellerRoute(id, false).length;
}

export function marketPose(person: Resident, activity: MarketActivity) {
  const { id, distance, stride, phase } = person;
  if (activity.kind === 'marketQueue') {
    const route = customerRoute(id);
    const pose = route.pose(distance);
    // Wait a step to one side to leave room for the previous customer to pass.
    const gap = route.stopAt - distance;
    const aside = MathUtils.smoothstep(gap, 0.18, 0.55) * (1 - MathUtils.smoothstep(gap, 0.66, 1.15));
    return { ...pose, x: pose.x - 0.36 * aside, stride, phase };
  }
  const route = sellerRoute(id, activity.leaving);
  const pose = route.pose(distance);
  const gap = activity.leaving ? distance : route.length - distance;
  const umbrella = MathUtils.smoothstep(gap, 0.05, 0.7);
  const heading = isAtStall(person) ? Math.PI - activity.arranging * 0.95 : pose.heading;
  return { ...pose, heading, stride, phase, sit: activity.arranging * 0.35, umbrella };
}

function destination(id: number, activity: MarketActivity) {
  if (activity.kind === 'selling') {
    return sellerRoute(id, activity.leaving).length;
  }
  const approach = customerRoute(id).stopAt;
  return activity.called ? approach : approach - 0.61;
}

export function advanceMarketWalk(person: Resident, activity: MarketActivity, pace: number, delta: number): Resident | undefined {
  const { id, distance } = person;
  const length = destination(id, activity);
  const step = advanceWalkSegment({ distance, length, pace, delta });
  if (activity.kind === 'selling' && activity.leaving && step.distance >= length) {
    return;
  }
  if (step.distance === distance && !person.stride) {
    return person;
  }
  const phase = person.phase + walkingPhase(step.distance - distance);
  const moved = { ...person, distance: step.distance, phase, stride: step.speed / pace };
  if (activity.kind === 'marketQueue' && activity.called && step.distance >= length - 0.18) {
    // Join the ordinary visit on the last step. Its timer and walk home are shared.
    return { ...moved, activity: { kind: 'local', place: 'market', restUntil: null } };
  }
  return moved;
}

type MarketFrame = { localHour: number; time: number; delta: number; traffic: readonly LaneTraffic[] };

export function reservesCounter(person: Resident) {
  const { id, activity, distance } = person;
  if (activity.kind === 'visit') {
    // The guest starts a new route at the counter, so distance is measured from the stall.
    return activity.phase === 'approach' && activity.bringingFruit && distance < LOCAL_EXIT_CLEARANCE;
  }
  return activity.kind === 'local' && activity.place === 'market'
    && distance < customerRoute(id).stopAt + LOCAL_EXIT_CLEARANCE;
}

function serveCustomer(person: Resident, market: MarketState, { time, traffic }: MarketFrame) {
  const { activity } = person;
  if (activity.kind !== 'local' || activity.place !== 'market' || activity.restUntil === null || activity.shoppingBag) {
    return;
  }
  if (market.supply === 0 && activity.waitingSince === undefined) {
    // The previous customer may have taken the last tray. Set one deadline even if the van gets stuck.
    const wait = canShop(person, market, traffic) ? 7 + 12 * person.routine.patience : 1;
    return { ...activity, waitingSince: time, restUntil: time + wait };
  }
  if (market.display < 1) {
    return;
  }
  if (activity.waitingSince !== undefined) {
    // Inspect the newly displayed fruit before accepting the bag.
    return { ...activity, waitingSince: undefined, restUntil: time + 1.6 };
  }
  if (activity.restUntil - time <= 0.7) {
    return { ...activity, shoppingBag: true };
  }
}

export function advanceMarket(previous: MarketState, people: Resident[], frame: MarketFrame) {
  const { delta, localHour, traffic } = frame;
  const seller = people.find(isAtStall);
  const buyer = people.find(reservesCounter);
  const waiting = people.find(({ activity }) => activity.kind === 'marketQueue');
  const serving = seller && (isMarketShift(localHour) || buyer || waiting);
  const packing = !serving && previous.display > 0;
  const direction = serving ? 1 : -1;
  const opening = packing ? 1 : MathUtils.clamp(previous.opening + direction * delta, 0, 1);
  const market = { ...previous, opening };

  // The receiving hatch serves as the district depot. Count each completed delivery once.
  for (const { turning } of traffic) {
    if (turning?.delivery?.phase === 'departed' && turning.car.trip !== market.lastDeliveryTrip) {
      market.lastDeliveryTrip = turning.car.trip;
      market.supply = FRUIT_TRAYS.length;
    }
  }
  const called = !buyer && waiting?.activity.kind === 'marketQueue' && !waiting.activity.called;
  const customerActivity = seller && buyer && serveCustomer(buyer, market, frame);
  if (customerActivity?.shoppingBag) {
    market.supply--;
    market.display--;
  }
  // Pack up only after the queue has cleared. Unsold fruit stays in stock overnight.
  if (packing) {
    market.display = Math.max(0, market.display - delta);
  } else if (opening === 1) {
    market.display = Math.min(market.supply, market.display + delta);
  }
  const arranging = Math.sin(Math.PI * (market.display % 1));
  const leaving = !serving && opening === 0;
  const moving = seller?.activity.kind === 'selling' && (leaving || seller.activity.arranging !== arranging);
  if (!moving && !called && !customerActivity) {
    return { market, people };
  }
  const updated = people.map((person): Resident => {
    if (moving && person === seller) {
      const distance = leaving ? 0 : person.distance;
      return { ...person, distance, activity: { kind: 'selling', leaving, arranging } };
    }
    if (called && person === waiting) {
      return { ...person, activity: { kind: 'marketQueue', called: true } };
    }
    if (customerActivity && person === buyer) {
      return { ...person, activity: customerActivity };
    }
    return person;
  });
  return { market, people: updated };
}
