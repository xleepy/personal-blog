import { MathUtils } from 'three';
import { cityStreet, parkStreet, type SideStreet } from './sideStreet';
import { CROSSING_X, STREET_END, STREET_LENGTH, type Direction, type Signal } from './street';

export const CAR_CLEARANCE = 1.65;
const APPROACH_DISTANCE = 4.7;
const TURN_SPEED = 1.48;
const ENTRY_CLEARANCE = CAR_CLEARANCE + 0.16;
const BRAKING = 2.9;
const ACCELERATION = 1.45;
const DISTANCE_EPSILON = 1e-8;

export type Car = {
  id: number;
  direction: Direction;
  distance: number;
  speed: number;
  cruiseSpeed: number;
  braking: boolean;
  paint: number;
};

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

export type SidewalkCrossing = {
  x: number;
  crossingSeconds: number;
  turnCommitted: boolean;
};

function createBoulevardCars(direction: Direction, laneIndex: number): Car[] {
  const positions = [-28, -20, -12, -4, direction === 1 ? 11 : 8, 25];
  return positions.map((position, index) => ({
    id: laneIndex * positions.length + index,
    direction,
    distance: STREET_END + position + laneIndex * 3.2,
    speed: 2.1 + (index % 3) * 0.24,
    cruiseSpeed: 2.55 + ((index * 2 + laneIndex) % 4) * 0.24,
    braking: false,
    paint: (index + laneIndex * 3) % 6,
  }));
}

export function createCityTraffic(): LaneTraffic[] {
  return [
    { street: parkStreet, cars: createBoulevardCars(parkStreet.direction, 0), turning: null, turnId: null, nextTurnAt: 14 },
    { street: cityStreet, cars: createBoulevardCars(cityStreet.direction, 1), turning: null, turnId: null, nextTurnAt: 0 },
  ];
}

export function carX(car: Car) {
  return car.direction * (car.distance - STREET_END);
}

function hasReachedSideStreetEnd(turning: TurningCar, street: SideStreet) {
  return turning.distance >= street.length - DISTANCE_EPSILON;
}

export function getCarOnSideStreet({ street, turning }: LaneTraffic) {
  if (!turning || hasReachedSideStreetEnd(turning, street)) return null;
  return { ...turning, pose: street.poseAt(turning.distance) };
}

export function getSidewalkCrossings(traffic: readonly LaneTraffic[], grip: number) {
  return new Map<Direction, SidewalkCrossing>(traffic.map(({ street, turning }) => {
    const { x, yieldAt, clearAt } = street.crossing;
    const turnCommitted = turning !== null && turning.distance > yieldAt && turning.distance < clearAt;
    const crossingSeconds = (clearAt - yieldAt) / (TURN_SPEED * grip) + 0.42;
    return [street.direction, { x, crossingSeconds, turnCommitted }];
  }));
}

function getCarMotion(speed: number, { cruiseSpeed, room, delta }: {
  cruiseSpeed: number;
  room: number;
  delta: number;
}) {
  const target = Math.min(cruiseSpeed, Math.sqrt(2 * BRAKING * room));
  const nextSpeed = speed + MathUtils.clamp(target - speed, -BRAKING * delta, ACCELERATION * delta);
  const travel = Math.min(room, nextSpeed * delta);
  return { travel, speed: travel / delta, needsBraking: target < speed - 0.10 };
}

function distanceToSignalStop(car: Car, signal: Signal) {
  const stopLine = STREET_END + car.direction * CROSSING_X - 1.35;
  const distanceToLine = stopLine - car.distance;
  const onApproach = distanceToLine >= -DISTANCE_EPSILON;
  if (!onApproach) return Infinity;

  const brakingDistance = car.speed ** 2 / (2 * BRAKING);
  const canStopOnAmber = signal === 'amber' && brakingDistance <= distanceToLine;
  return signal === 'red' || canStopOnAmber ? Math.max(0, distanceToLine) : Infinity;
}

function advanceBoulevardLane(
  cars: readonly Car[],
  { signal, grip, delta }: TrafficFrame,
  { turnId, occupiedAt }: { turnId: number | null; occupiedAt?: number },
) {
  const ordered = [...cars].sort((a, b) => a.distance - b.distance);
  return ordered.map((car, index) => {
    const leader = ordered[(index + 1) % ordered.length];
    const gap = MathUtils.euclideanModulo(leader.distance - car.distance, STREET_LENGTH) - CAR_CLEARANCE;
    const distanceToStop = distanceToSignalStop(car, signal);
    const gapToJunction = occupiedAt === undefined ? Infinity
      : MathUtils.euclideanModulo(occupiedAt - car.distance, STREET_LENGTH) - CAR_CLEARANCE;
    const room = Math.max(0, Math.min(gap, distanceToStop, gapToJunction));
    const cruise = turnId === car.id ? TURN_SPEED : car.cruiseSpeed;
    const { travel, speed, needsBraking } = getCarMotion(car.speed, { cruiseSpeed: cruise * grip, room, delta });
    const nextDistance = car.distance + travel;
    return {
      ...car,
      distance: nextDistance >= STREET_LENGTH ? nextDistance - STREET_LENGTH : nextDistance,
      speed,
      braking: needsBraking || distanceToStop < 0.12,
    };
  });
}

function advanceTurningCar(turning: TurningCar, street: SideStreet, { grip, crossingBusy, delta }: TrafficFrame): TurningCar {
  const { car, distance } = turning;
  const { yieldAt, clearAt } = street.crossing;
  const waitingForPedestrian = crossingBusy[street.direction] && distance <= yieldAt;
  const limit = waitingForPedestrian ? yieldAt : street.length;
  const room = Math.max(0, limit - distance);
  const cruise = distance < clearAt + 0.5 ? TURN_SPEED : Math.min(car.cruiseSpeed, 2.30);
  const { travel, speed, needsBraking } = getCarMotion(car.speed, { cruiseSpeed: cruise * grip, room, delta });
  const atYieldLine = waitingForPedestrian && room < 0.12;
  return {
    car: { ...car, speed, braking: needsBraking || atYieldLine },
    distance: distance + travel,
  };
}

function canReenterBoulevard(cars: readonly Car[]) {
  // The boulevard loops, so a car can be approaching the entry from either end.
  return cars.every(({ distance }) => distance > ENTRY_CLEARANCE && distance < STREET_LENGTH - ENTRY_CLEARANCE);
}

function advanceJunctionLane(traffic: LaneTraffic, frame: TrafficFrame): LaneTraffic {
  const { time, grip, daylight } = frame;
  const { street, nextTurnAt } = traffic;
  const entry = STREET_END + street.startX * street.direction;
  let { cars, turning, turnId } = traffic;

  if (turning && hasReachedSideStreetEnd(turning, street) && canReenterBoulevard(cars)) {
    cars = [...cars, { ...turning.car, distance: 0, speed: 1.3 * grip, braking: false }];
    turning = null;
  }

  if (turning) {
    turning = advanceTurningCar(turning, street, frame);
  } else if (turnId === null && time >= nextTurnAt) {
    const approaching = cars.find(({ distance }) => distance >= entry - APPROACH_DISTANCE && distance <= entry);
    turnId = approaching?.id ?? null;
  }

  const occupiesJunction = turning !== null && turning.distance < street.crossing.boulevardClearAt;
  const nextCars = advanceBoulevardLane(cars, frame, { turnId, occupiedAt: occupiesJunction ? entry : undefined });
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
