import { MathUtils } from 'three';
import { cityStreet, parkStreet, type SideStreet } from './sideStreet';
import {
  CAR_CLEARANCE, STREET_END, STREET_LENGTH, advanceLane, createTraffic, type Car, type Direction, type Signal,
} from './street';

const APPROACH_DISTANCE = 4.7;
const TURN_SPEED = 1.48;
const ENTRY_CLEARANCE = CAR_CLEARANCE + 0.16;

type TurningCar = { car: Car; distance: number };
export type LaneTraffic = {
  street: SideStreet;
  cars: Car[];
  turning: TurningCar | null;
  turnId: number | null;
  nextTurnAt: number;
};

type TrafficFrame = {
  signal: Signal;
  delta: number;
  time: number;
  grip: number;
  daylight: number;
  crossingBusy: Readonly<Record<Direction, boolean>>;
};

export function createCityTraffic(): LaneTraffic[] {
  const [outbound, inbound] = createTraffic();
  return [
    { street: parkStreet, cars: outbound, turning: null, turnId: null, nextTurnAt: 14 },
    { street: cityStreet, cars: inbound, turning: null, turnId: null, nextTurnAt: 0 },
  ];
}

export function sideStreetCrossingTime(street: SideStreet, grip: number) {
  const { yieldAt, clearAt } = street.crossing;
  return (clearAt - yieldAt) / (TURN_SPEED * grip) + 0.42;
}

function advanceTurningCar(turning: TurningCar, street: SideStreet, { grip, crossingBusy, delta }: TrafficFrame): TurningCar {
  const { car, distance } = turning;
  const { yieldAt, clearAt } = street.crossing;
  const waitingForPedestrian = crossingBusy[street.direction] && distance <= yieldAt;
  const limit = waitingForPedestrian ? yieldAt : street.length;
  const room = Math.max(0, limit - distance);
  const cruise = distance < clearAt + 0.5 ? TURN_SPEED : Math.min(car.cruiseSpeed, 2.30);
  const braking = 2.9;
  const target = Math.min(cruise * grip, Math.sqrt(2 * braking * room));
  const speed = car.speed + MathUtils.clamp(target - car.speed, -braking * delta, 1.45 * delta);
  const travel = Math.min(room, speed * delta);
  return {
    car: { ...car, speed: travel / delta, braking: target < car.speed - 0.10 || (waitingForPedestrian && room < 0.12) },
    distance: distance + travel,
  };
}

function advanceJunctionLane(traffic: LaneTraffic, frame: TrafficFrame): LaneTraffic {
  const { signal, delta, time, grip, daylight } = frame;
  const { street, nextTurnAt } = traffic;
  const entry = STREET_END + street.startX * street.direction;
  let { cars, turning, turnId } = traffic;

  if (turning && turning.distance >= street.length - 1e-8) {
    const entranceClear = cars.every((car) => car.distance > ENTRY_CLEARANCE && car.distance < STREET_LENGTH - ENTRY_CLEARANCE);
    if (entranceClear) {
      cars = [...cars, { ...turning.car, distance: 0, speed: 1.3 * grip, braking: false }];
      turning = null;
    }
  }

  if (turning) {
    turning = advanceTurningCar(turning, street, frame);
  } else if (turnId === null && time >= nextTurnAt) {
    const approaching = cars.find(({ distance }) => distance >= entry - APPROACH_DISTANCE && distance <= entry);
    turnId = approaching?.id ?? null;
  }

  const nextCars = advanceLane(cars, signal, grip, delta, {
    turnId: turnId ?? undefined,
    turnSpeed: TURN_SPEED,
    occupiedAt: turning && turning.distance < street.crossing.boulevardClearAt ? entry : undefined,
  });
  const leaving = turnId === null ? undefined : nextCars.find(({ id, distance }) => id === turnId && distance >= entry);
  if (leaving) {
    return {
      street,
      cars: nextCars.filter(({ id }) => id !== turnId),
      turning: { car: leaving, distance: leaving.distance - entry },
      nextTurnAt: time + MathUtils.lerp(34, 11, daylight) + (1 - grip) * 9,
      turnId: null,
    };
  }
  return { street, cars: nextCars, turning, turnId, nextTurnAt };
}

export function advanceCityTraffic(traffic: readonly LaneTraffic[], frame: TrafficFrame): LaneTraffic[] {
  return traffic.map((lane) => advanceJunctionLane(lane, frame));
}
