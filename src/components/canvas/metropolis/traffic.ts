import { MathUtils } from 'three';
import { cityStreet, parkStreet, type SideStreet } from './sideStreet';
import { CROSSING_X, LONGEST_CAR_HALF_LENGTH, STREET_END, STREET_LENGTH, type Direction, type Signal } from './street';
import { BUS_HALF_LENGTH, BUS_STOP, BUS_STOP_DISTANCE } from './transit';

export const CAR_CLEARANCE = 1.65;
const APPROACH_DISTANCE = 4.7;
const TURN_SPEED = 1.48;
const ENTRY_CLEARANCE = CAR_CLEARANCE + 0.16;
const BRAKING = 2.9;
const ACCELERATION = 1.45;
const DISTANCE_EPSILON = 1e-8;
const INITIAL_POSITIONS = {
  1: [-28, -20, -12, -4, 'bus', 25],
  [-1]: [-28, -20, -12, -4, 8, 25],
} as const;
export const CITY_VEHICLE_COUNT = INITIAL_POSITIONS[1].length + INITIAL_POSITIONS[-1].length;

type MovingVehicle = {
  id: number;
  direction: Direction;
  distance: number;
  speed: number;
  cruiseSpeed: number;
  braking: boolean;
};

export type Car = MovingVehicle & { kind: 'car'; paint: number };
type BusVisit = { phase: 'approaching' } | { phase: 'stopped'; departAt: number } | { phase: 'departed' };
export type Bus = MovingVehicle & { kind: 'bus'; visit: BusVisit };
export type Vehicle = Car | Bus;

type TurningCar = { car: Car; distance: number };
export type LaneTraffic = {
  street: SideStreet;
  vehicles: Vehicle[];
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

function createBoulevardVehicles(direction: Direction, laneIndex: number): Vehicle[] {
  const firstId = laneIndex === 0 ? 0 : INITIAL_POSITIONS[parkStreet.direction].length;
  return INITIAL_POSITIONS[direction].map((position, index) => {
    const id = firstId + index;
    if (position === 'bus') {
      return {
        kind: 'bus', id, direction, distance: BUS_STOP_DISTANCE - 2.9,
        speed: 2.05, cruiseSpeed: 2.5, braking: false, visit: { phase: 'approaching' },
      };
    }

    return {
      kind: 'car',
      id,
      direction,
      distance: STREET_END + position + laneIndex * 3.2,
      speed: 2.1 + (index % 3) * 0.24,
      cruiseSpeed: 2.55 + ((index * 2 + laneIndex) % 4) * 0.24,
      braking: false,
      paint: (index + laneIndex * 3) % 6,
    };
  });
}

export function createCityTraffic(): LaneTraffic[] {
  return [
    { street: parkStreet, vehicles: createBoulevardVehicles(parkStreet.direction, 0), turning: null, turnId: null, nextTurnAt: 14 },
    { street: cityStreet, vehicles: createBoulevardVehicles(cityStreet.direction, 1), turning: null, turnId: null, nextTurnAt: 0 },
  ];
}

export function vehicleX({ direction, distance }: Vehicle) {
  return direction * (distance - STREET_END);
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

function extraHalfLength(vehicle: Vehicle) {
  return vehicle.kind === 'bus' ? BUS_HALF_LENGTH - LONGEST_CAR_HALF_LENGTH : 0;
}

function distanceToSignalStop(vehicle: Vehicle, signal: Signal) {
  const stopLine = STREET_END + vehicle.direction * CROSSING_X - 1.35 - extraHalfLength(vehicle);
  const distanceToLine = stopLine - vehicle.distance;
  const onApproach = distanceToLine >= -DISTANCE_EPSILON;
  if (!onApproach) return Infinity;

  const brakingDistance = vehicle.speed ** 2 / (2 * BRAKING);
  const canStopOnAmber = signal === 'amber' && brakingDistance <= distanceToLine;
  return signal === 'red' || canStopOnAmber ? Math.max(0, distanceToLine) : Infinity;
}

function distanceToBusStop(bus: Bus, time: number) {
  if (bus.visit.phase === 'approaching') return BUS_STOP_DISTANCE - bus.distance;
  if (bus.visit.phase === 'stopped' && time < bus.visit.departAt) return 0;
  return Infinity;
}

function updateBusVisit(bus: Bus, time: number, wrapped: boolean): Bus {
  if (wrapped) return { ...bus, visit: { phase: 'approaching' } };
  if (bus.visit.phase === 'approaching' && bus.distance >= BUS_STOP_DISTANCE - DISTANCE_EPSILON) {
    return {
      ...bus, distance: BUS_STOP_DISTANCE, speed: 0, braking: true,
      visit: { phase: 'stopped', departAt: time + BUS_STOP.dwellSeconds },
    };
  }
  if (bus.visit.phase === 'stopped') {
    return time < bus.visit.departAt ? { ...bus, braking: true } : { ...bus, visit: { phase: 'departed' } };
  }
  return bus;
}

function advanceBoulevardLane(
  vehicles: readonly Vehicle[],
  { signal, grip, delta, time }: TrafficFrame,
  { turnId, occupiedAt }: { turnId: number | null; occupiedAt?: number },
) {
  const ordered = [...vehicles].sort((a, b) => a.distance - b.distance);
  return ordered.map((vehicle, index) => {
    const leader = ordered[(index + 1) % ordered.length];
    const clearance = CAR_CLEARANCE + extraHalfLength(vehicle);
    const gap = MathUtils.euclideanModulo(leader.distance - vehicle.distance, STREET_LENGTH) - clearance - extraHalfLength(leader);
    const distanceToStop = distanceToSignalStop(vehicle, signal);
    const busStopLimit = vehicle.kind === 'bus' ? distanceToBusStop(vehicle, time) : Infinity;
    const gapToJunction = occupiedAt === undefined ? Infinity
      : MathUtils.euclideanModulo(occupiedAt - vehicle.distance, STREET_LENGTH) - clearance;
    const room = Math.max(0, Math.min(gap, distanceToStop, busStopLimit, gapToJunction));
    const cruise = turnId === vehicle.id ? TURN_SPEED : vehicle.cruiseSpeed;
    const { travel, speed, needsBraking } = getCarMotion(vehicle.speed, { cruiseSpeed: cruise * grip, room, delta });
    const nextDistance = vehicle.distance + travel;
    const wrapped = nextDistance >= STREET_LENGTH;
    const next: Vehicle = {
      ...vehicle,
      distance: wrapped ? nextDistance - STREET_LENGTH : nextDistance,
      speed,
      braking: needsBraking || distanceToStop < 0.12,
    };
    return next.kind === 'bus' ? updateBusVisit(next, time, wrapped) : next;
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

function canReenterBoulevard(vehicles: readonly Vehicle[]) {
  // The boulevard loops, so a car can be approaching the entry from either end.
  return vehicles.every((vehicle) => {
    const clearance = ENTRY_CLEARANCE + extraHalfLength(vehicle);
    return vehicle.distance > clearance && vehicle.distance < STREET_LENGTH - clearance;
  });
}

function advanceJunctionLane(traffic: LaneTraffic, frame: TrafficFrame): LaneTraffic {
  const { time, grip, daylight } = frame;
  const { street, nextTurnAt } = traffic;
  const entry = STREET_END + street.startX * street.direction;
  let { vehicles, turning, turnId } = traffic;

  if (turning && hasReachedSideStreetEnd(turning, street) && canReenterBoulevard(vehicles)) {
    vehicles = [...vehicles, { ...turning.car, distance: 0, speed: 1.3 * grip, braking: false }];
    turning = null;
  }

  if (turning) {
    turning = advanceTurningCar(turning, street, frame);
  } else if (turnId === null && time >= nextTurnAt) {
    const approaching = vehicles.find(({ kind, distance }) =>
      kind === 'car' && distance >= entry - APPROACH_DISTANCE && distance <= entry,
    );
    turnId = approaching?.id ?? null;
  }

  const occupiesJunction = turning !== null && turning.distance < street.crossing.boulevardClearAt;
  const nextVehicles = advanceBoulevardLane(vehicles, frame, { turnId, occupiedAt: occupiesJunction ? entry : undefined });
  const leaving = turnId === null ? undefined : nextVehicles.find(({ id, distance }) => id === turnId && distance >= entry);
  if (leaving?.kind === 'car') {
    return {
      street,
      vehicles: nextVehicles.filter(({ id }) => id !== turnId),
      turning: { car: leaving, distance: leaving.distance - entry },
      nextTurnAt: time + MathUtils.lerp(34, 11, daylight) + (1 - grip) * 9,
      turnId: null,
    };
  }
  return { street, vehicles: nextVehicles, turning, turnId, nextTurnAt };
}

export function advanceCityTraffic(traffic: readonly LaneTraffic[], frame: TrafficFrame): LaneTraffic[] {
  return traffic.map((lane) => advanceJunctionLane(lane, frame));
}
