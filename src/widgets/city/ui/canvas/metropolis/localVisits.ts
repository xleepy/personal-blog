import { APARTMENTS_PER_HOME } from './buildings';
import { preference } from './choices';
import type { SocialLife } from './interactions';
import { canShop, marketQueueVisit, reservesCounter, type MarketState } from './market';
import { relationship } from './relationships';
import { LOCAL_EXIT_CLEARANCE, LOCAL_ROUTES, LUNCH_ROUTES } from './residentRoutes';
import type { Resident } from './residents';
import type { LaneTraffic } from './traffic';

export type LocalVisit =
  | { place: 'market'; seat?: never; queued?: boolean; waitingSince?: number }
  | { place: 'cafe'; seat: 0 | 1 };

type Conditions = {
  seed: number;
  parkActivity: number;
  localHour: number;
  weekend: boolean;
  social?: SocialLife;
  market?: MarketState;
  traffic: readonly LaneTraffic[];
};

export function localResidentRoute({ id, purpose }: Pick<Resident, 'id' | 'purpose'>, visit: LocalVisit) {
  const { place, seat } = visit;
  if (place === 'cafe' && purpose === 'work') {
    return LUNCH_ROUTES[seat];
  }
  const routes = LOCAL_ROUTES[Math.floor(id / APARTMENTS_PER_HOME)];
  return place === 'cafe' ? routes.cafe[seat] : routes.market;
}

export function reservedLocalPlace(person: Resident) {
  if (reservesCounter(person)) {
    return { place: 'market' } as const;
  }
  const { activity, distance } = person;
  if (activity.kind !== 'local' || activity.place !== 'cafe') {
    return;
  }
  const route = localResidentRoute(person, activity);
  // Keep the space until the departing visitor has stepped clear of the chair.
  if (distance >= route.stopAt + LOCAL_EXIT_CLEARANCE) {
    return;
  }
  return { place: 'cafe', seat: activity.seat, leaving: distance > route.stopAt } as const;
}

const CAFE_SEATS = [1, 0] as const;

export function localAvailability(people: readonly Resident[]) {
  const chairs = new Set<number>();
  let marketBusy = false;
  const companions: number[] = [];
  for (const other of people) {
    if (other.activity.kind === 'marketQueue') {
      marketBusy = true;
      continue;
    }
    const reservation = reservedLocalPlace(other);
    if (!reservation) {
      continue;
    }
    if (reservation.place === 'market') {
      marketBusy = true;
      continue;
    }
    chairs.add(reservation.seat);
    if (!reservation.leaving) {
      companions.push(other.id);
    }
  }
  const seat = CAFE_SEATS.find((chair) => !chairs.has(chair));
  return { marketBusy, seat, companions };
}

export function chooseLocalPlace(
  person: Resident, people: readonly Resident[], conditions: Conditions, preferred?: LocalVisit['place'],
): LocalVisit | 'wait' | undefined {
  const { seed, parkActivity, localHour, market, traffic } = conditions;
  if (localHour < 8 || localHour >= 19) {
    return;
  }

  const { marketBusy, seat, companions } = localAvailability(people);
  const canJoin = companions.some((other) =>
    relationship(seed, person.id, other, conditions.social?.memory) !== 'strangers',
  );
  const invitation = canJoin ? 0.25 : 0;
  const cafeWeight = 0.16 + (1 - parkActivity) * 0.4 + invitation;
  const marketOpen = localHour >= 9 && localHour < 18;
  const marketChance = conditions.weekend ? 0.29 : 0.24;
  const marketWeight = marketOpen ? marketChance * parkActivity : 0;
  const draw = preference(seed, person.id, person.trip, 'localVisit');
  if (!preferred && draw >= cafeWeight + marketWeight) {
    return;
  }
  const wantsMarket = preferred ? preferred === 'market' : draw >= cafeWeight;
  if (wantsMarket && marketOpen && (!market || canShop(person, market, traffic))) {
    return marketBusy ? marketQueueVisit(people) : { place: 'market' };
  }
  if (seat === undefined) {
    return canJoin ? 'wait' : undefined;
  }
  return { place: 'cafe', seat };
}
