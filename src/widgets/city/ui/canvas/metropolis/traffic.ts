import { MathUtils } from 'three';
import { preference } from './choices';
import { advanceDelivery, type DeliveryFrame, type DeliveryVisit } from './courier';
import type { Resident } from './residents';
import { cityDelivery, cityStreet, parkStreet, type SideStreet } from './sideStreet';
import type { SidewalkWalker } from './sidewalkActivity';
import {
  CROSSING_X, LONGEST_CAR_HALF_LENGTH, STREET_END, STREET_LENGTH, boulevardVehiclePose, redSecondsLeft,
  type Direction, type Signal,
} from './street';
import { TAXI_STOP_DISTANCE, taxiPose, taxiVisit, type TaxiVisit } from './taxi';
import { BUS_HALF_LENGTH, BUS_STOP_DISTANCE, openBusDoors, type BusVisit } from './transit';

export const CAR_CLEARANCE = 1.65;
const APPROACH_DISTANCE = 4.7;
const DELIVERY_APPROACH_DISTANCE = APPROACH_DISTANCE + 2 * CAR_CLEARANCE;
const TURN_SPEED = 1.48;
const ENTRY_CLEARANCE = CAR_CLEARANCE + 0.16;
const DISTANCE_EPSILON = 1e-8;

const BRAKING = 2.9;
const BRAKE_LIGHT_DECELERATION = 0.1;
const ACCELERATION = 1.45;

const INITIAL_POSITIONS = {
  1: [-28, -20, -12, -4, 'bus', 25],
  [-1]: [-28, -20, -12, -4, 8, 25],
} as const;
export const CITY_VEHICLE_COUNT = INITIAL_POSITIONS[1].length + INITIAL_POSITIONS[-1].length;
const BICYCLE_SLOT_ID = CITY_VEHICLE_COUNT - 1;
const TAXI_SLOT_ID = 7;
const BICYCLE_CRUISE = 1.85;
const CAR_BODIES = [
  'sedan', 'compact', 'wagon', 'sedan', 'sedan', 'compact',
  'wagon', 'sedan', 'compact', 'wagon', 'van', 'sedan',
] as const;

type MovingVehicle = {
  id: number;
  direction: Direction;
  distance: number;
  speed: number;
  cruiseSpeed: number;
  braking: boolean;
  stopOnAmber?: boolean;
};

export type CarBody = typeof CAR_BODIES[number];
type PrivateVehicle = MovingVehicle & { paint: number; trip: number; body?: CarBody };
type CarRoute = 'straight' | 'turn' | 'delivery';
export type Car = PrivateVehicle & { kind: 'car'; route: CarRoute | null; taxi?: TaxiVisit };
export type Bicycle = PrivateVehicle & { kind: 'bicycle'; route: null };
export type Bus = MovingVehicle & { kind: 'bus'; visit: BusVisit; roadGrip: number };
export type Vehicle = Car | Bicycle | Bus;

type TurningCar = { car: Car; distance: number; delivery?: DeliveryVisit };
export type LaneTraffic = {
  street: SideStreet;
  vehicles: Vehicle[];
  turning: TurningCar | null;
  parked: Car[];
};

type TrafficStart = { seed: number; density: number; daylight: number; bicycleAllowed: boolean; grip?: number };

type TrafficFrame = TrafficStart & DeliveryFrame & {
  signal: Signal;
  deliveryRequested: boolean;
  time: number;
  grip: number;
  sidewalkWalkers: readonly SidewalkWalker[];
  residents: readonly Resident[];
  crossingBusy: Readonly<Record<Direction, boolean>>;
};

export type SidewalkCrossing = {
  x: number;
  crossingSeconds: number;
  turnCommitted: boolean;
};

function createBoulevardVehicles(direction: Direction, laneIndex: number, start: TrafficStart): (Car | Bus)[] {
  const firstId = laneIndex === 0 ? 0 : INITIAL_POSITIONS[parkStreet.direction].length;
  return INITIAL_POSITIONS[direction].map((position, index) => {
    const id = firstId + index;
    if (position === 'bus') {
      // The four gaps between the initial cars are eight units apart.
      // A night bus can also start behind the last car.
      const gap = start.seed % 4 + Number(start.daylight < 0.5);
      return {
        kind: 'bus',
        id,
        direction,
        distance: BUS_STOP_DISTANCE - 2.9 - gap * 8,
        speed: 2.05,
        cruiseSpeed: 2.5,
        roadGrip: start.grip ?? 1,
        braking: false,
        visit: { phase: 'approaching' },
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
      trip: 0,
      route: null,
      paint: (index + laneIndex * 3) % 6,
      body: CAR_BODIES[id],
    };
  });
}

// The bus always runs. In bad weather the bicycle slot is a spare car.
const CITY_CARS = [TAXI_SLOT_ID, 9, 10, 8, 6];
const FLEET_ORDER = {
  1: [2, 5, 3, 0, 1],
  [-1]: [...CITY_CARS, BICYCLE_SLOT_ID],
};
const CYCLING_ORDER = [BICYCLE_SLOT_ID, ...CITY_CARS];

function desiredVehicleIds(direction: Direction, { density, bicycleAllowed }: TrafficStart) {
  const cycling = direction === cityStreet.direction && bicycleAllowed;
  const order = cycling ? CYCLING_ORDER : FLEET_ORDER[direction];
  return order.slice(0, Math.round(order.length * density));
}

export function createCityTraffic(start: TrafficStart = {
  seed: 0, density: 1, daylight: 1, bicycleAllowed: false,
}): LaneTraffic[] {
  return [parkStreet, cityStreet].map((street, laneIndex) => {
    const { direction } = street;
    const active = desiredVehicleIds(direction, start);
    const vehicles: Vehicle[] = [];
    const parked: Car[] = [];
    for (const vehicle of createBoulevardVehicles(direction, laneIndex, start)) {
      if (vehicle.kind === 'bus') {
        vehicles.push(vehicle);
      } else if (active.includes(vehicle.id)) {
        vehicles.push(beginBoulevardLap(vehicle, start));
      } else {
        parked.push(vehicle);
      }
    }
    return { street, vehicles, turning: null, parked };
  });
}

export function vehicleX({ direction, distance }: Vehicle) {
  return direction * (distance - STREET_END);
}

export function vehiclePose(vehicle: Vehicle) {
  const x = vehicleX(vehicle);
  if (vehicle.kind === 'car' && vehicle.taxi) {
    return taxiPose(x);
  }
  return boulevardVehiclePose(x, vehicle.direction);
}

export function carBody(car: Car): CarBody {
  return car.body ?? (car.paint === 2 ? 'van' : 'sedan');
}

export function signalsTurn(vehicle: Vehicle) {
  return vehicle.kind === 'car' && (vehicle.route === 'turn' || vehicle.route === 'delivery');
}

function hasReachedSideStreetEnd(turning: TurningCar, street: SideStreet) {
  return turning.distance >= street.length - DISTANCE_EPSILON;
}

export function getCarOnSideStreet({ street, turning }: LaneTraffic) {
  if (!turning || hasReachedSideStreetEnd(turning, street)) {
    return null;
  }
  const pose = turning.delivery ? cityDelivery.poseAt(turning.distance) : street.poseAt(turning.distance);
  return { ...turning, pose };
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
}, style = 1) {
  const braking = BRAKING * style;
  // Leave room to brake after this tick, including the distance travelled in it.
  const halfTick = braking * delta / 2;
  const safeSpeed = Math.sqrt(2 * braking * room + halfTick ** 2) - halfTick;
  const target = Math.min(cruiseSpeed, safeSpeed);

  const nextSpeed = speed + MathUtils.clamp(target - speed, -braking * delta, ACCELERATION * style * delta);
  const travel = Math.min(room, nextSpeed * delta);
  const actualSpeed = travel / delta;
  const deceleration = (speed - actualSpeed) / delta;
  return { travel, speed: actualSpeed, needsBraking: deceleration > BRAKE_LIGHT_DECELERATION };
}

function extraHalfLength(vehicle: Vehicle) {
  return vehicle.kind === 'bus' ? BUS_HALF_LENGTH - LONGEST_CAR_HALF_LENGTH : 0;
}

// Drivers and pedestrians must agree on exactly where a car can still stop.
function distanceToStopLine(vehicle: Vehicle) {
  const stopLine = STREET_END + vehicle.direction * CROSSING_X - 1.35 - extraHalfLength(vehicle);
  return stopLine - vehicle.distance;
}

function isBeforeStopLine(distanceToLine: number) {
  return distanceToLine >= -DISTANCE_EPSILON;
}

// Account for the time lost accelerating from rest and braking at the stop.
// On a short approach the bus starts braking before it reaches cruising speed.
function busTravelSeconds(distance: number, speed: number, cruise: number) {
  const peak = Math.sqrt((2 * distance + speed ** 2 / ACCELERATION) / (1 / ACCELERATION + 1 / BRAKING));
  const fastest = Math.min(peak, cruise);
  const accelerating = Math.max(0, fastest - speed) / ACCELERATION;
  const braking = fastest / BRAKING;
  const ramps = (speed + fastest) * accelerating / 2 + fastest * braking / 2;
  return accelerating + braking + Math.max(0, distance - ramps) / fastest;
}

export function secondsToStop(bus: Bus, time: number) {
  if (bus.visit.phase !== 'approaching') {
    return Infinity;
  }
  const distance = BUS_STOP_DISTANCE - bus.distance;
  if (distance <= DISTANCE_EPSILON) {
    return 0;
  }
  const cruise = bus.cruiseSpeed * bus.roadGrip;
  const freeTravel = busTravelSeconds(distance, bus.speed, cruise);
  const red = redSecondsLeft(time);
  const toLine = distanceToStopLine(bus);
  if (!red || !isBeforeStopLine(toLine)) {
    return freeTravel;
  }
  // A red light in the distance may be green by the time the bus reaches it.
  const afterGreen = busTravelSeconds(distance - toLine, 0, cruise);
  return Math.max(freeTravel, red + afterGreen);
}

function shouldStopOnAmber(vehicle: Vehicle, distance: number, style: number, delta: number) {
  if (vehicle.stopOnAmber !== undefined) {
    return vehicle.stopOnAmber;
  }
  const brakingDistance = vehicle.speed ** 2 / (2 * BRAKING * style) + vehicle.speed * delta;
  return brakingDistance <= distance;
}

function distanceToVisit(vehicle: Vehicle, time: number) {
  if (vehicle.kind === 'bicycle') {
    return Infinity;
  }
  const visit = vehicle.kind === 'bus' ? vehicle.visit : vehicle.taxi;
  if (visit?.phase === 'approaching') {
    const stop = vehicle.kind === 'bus' ? BUS_STOP_DISTANCE : TAXI_STOP_DISTANCE;
    return stop - vehicle.distance;
  }
  return visit?.phase === 'stopped' && time < visit.departAt ? 0 : Infinity;
}

function updateTaxiVisit(car: Car, frame: TrafficFrame): Car {
  const { taxi } = car;
  if (taxi?.phase === 'stopped') {
    if (frame.time >= taxi.departAt) {
      return { ...car, taxi: { phase: 'departed' } };
    }
    return { ...car, braking: true };
  }
  if (taxi?.phase !== 'approaching' || car.distance < TAXI_STOP_DISTANCE - DISTANCE_EPSILON) {
    return car;
  }
  const visit = taxiVisit(car.trip, frame.time, frame.sidewalkWalkers, frame.walkingRate, frame.residents);
  return { ...car, distance: TAXI_STOP_DISTANCE, speed: 0, braking: true, taxi: visit };
}

function updateBusVisit(bus: Bus, wrapped: boolean, { time }: TrafficFrame): Bus {
  if (wrapped) {
    return { ...bus, visit: { phase: 'approaching' } };
  }
  if (bus.visit.phase === 'approaching' && bus.distance >= BUS_STOP_DISTANCE - DISTANCE_EPSILON) {
    return {
      ...bus,
      distance: BUS_STOP_DISTANCE,
      speed: 0,
      braking: true,
      visit: openBusDoors(time),
    };
  }
  if (bus.visit.phase === 'stopped') {
    if (time < bus.visit.departAt) {
      return { ...bus, braking: true };
    }

    return { ...bus, visit: { phase: 'departed' } };
  }
  return bus;
}

function distanceToObstacle(vehicle: Vehicle, obstacle: number | undefined, clearance: number) {
  if (obstacle === undefined) {
    return Infinity;
  }
  return MathUtils.euclideanModulo(obstacle - vehicle.distance, STREET_LENGTH) - clearance;
}

function beginBoulevardLap(vehicle: Car | Bicycle, { bicycleAllowed }: TrafficStart): Car | Bicycle {
  if (vehicle.id === BICYCLE_SLOT_ID && bicycleAllowed) {
    return { ...vehicle, kind: 'bicycle', route: null, speed: Math.min(vehicle.speed, BICYCLE_CRUISE) };
  }
  if (vehicle.id === TAXI_SLOT_ID) {
    return { ...vehicle, kind: 'car', route: null, taxi: { phase: 'approaching' } };
  }
  return { ...vehicle, kind: 'car', route: null };
}

function boulevardCruiseSpeed(vehicle: Vehicle) {
  if (vehicle.kind === 'bicycle') {
    return BICYCLE_CRUISE;
  }
  return signalsTurn(vehicle) ? TURN_SPEED : vehicle.cruiseSpeed;
}

function advanceBoulevardLane(
  vehicles: readonly Vehicle[],
  frame: TrafficFrame,
  occupiedAt?: number,
) {
  const { signal, grip, delta, time } = frame;
  return vehicles.map((vehicle, index) => {
    const leader = vehicles[(index + 1) % vehicles.length];
    const style = vehicle.kind === 'car' ? 0.85 + 0.3 * preference(frame.seed, vehicle.id, 0, 'impatience') : 1;
    const clearance = CAR_CLEARANCE + extraHalfLength(vehicle) + Math.max(0, 1 - style);
    const leaderPosition = leader === vehicle ? undefined : leader.distance;
    const gapToLeader = distanceToObstacle(vehicle, leaderPosition, clearance + extraHalfLength(leader));

    const distanceToLine = distanceToStopLine(vehicle);
    const stopOnAmber = signal === 'amber' ? shouldStopOnAmber(vehicle, distanceToLine, style, delta) : undefined;
    const mustStop = isBeforeStopLine(distanceToLine) && (signal === 'red' || stopOnAmber);
    const distanceToStop = mustStop ? Math.max(0, distanceToLine) : Infinity;

    const visitLimit = distanceToVisit(vehicle, time);
    const gapToJunction = distanceToObstacle(vehicle, occupiedAt, clearance);
    const room = Math.max(0, Math.min(gapToLeader, distanceToStop, visitLimit, gapToJunction));
    const cruise = boulevardCruiseSpeed(vehicle);
    const { travel, speed, needsBraking } = getCarMotion(vehicle.speed, {
      cruiseSpeed: cruise * grip,
      room,
      delta,
    }, style);

    const nextDistance = vehicle.distance + travel;
    const wrapped = nextDistance >= STREET_LENGTH;
    const next: Vehicle = {
      ...vehicle,
      distance: wrapped ? nextDistance - STREET_LENGTH : nextDistance,
      speed,
      stopOnAmber,
      braking: needsBraking || distanceToStop < 0.12,
    };
    if (next.kind === 'bus') {
      // The stop's forecast needs the road conditions even while the bus is stationary.
      next.roadGrip = grip;
      return updateBusVisit(next, wrapped, frame);
    }

    if (wrapped) {
      return beginBoulevardLap({ ...next, trip: next.trip + 1 }, frame);
    }
    return next.kind === 'car' && next.taxi ? updateTaxiVisit(next, frame) : next;
  });
}

function advanceTurningCar(turning: TurningCar, street: SideStreet, frame: TrafficFrame): TurningCar {
  const { grip, crossingBusy, delta } = frame;
  const { car, distance } = turning;
  let { delivery } = turning;
  const { yieldAt, clearAt } = street.crossing;
  if (delivery?.phase === 'waiting' || delivery?.phase === 'unloading') {
    delivery = advanceDelivery(delivery, frame);
    if (delivery.phase !== 'departed') {
      return { ...turning, delivery };
    }
  }

  const waitingForPedestrian = crossingBusy[street.direction] && distance <= yieldAt;
  const approachingDelivery = delivery?.phase === 'approaching';
  const destination = approachingDelivery ? cityDelivery.stopDistance : street.length;
  const limit = waitingForPedestrian ? yieldAt : destination;
  const room = Math.max(0, limit - distance);
  const cruise = distance < clearAt + 0.5 ? TURN_SPEED : Math.min(car.cruiseSpeed, 2.30);
  const { travel, speed, needsBraking } = getCarMotion(car.speed, { cruiseSpeed: cruise * grip, room, delta });
  const atYieldLine = waitingForPedestrian && room < 0.12;
  const nextDistance = distance + travel;

  if (approachingDelivery && nextDistance >= destination - DISTANCE_EPSILON) {
    return {
      car: { ...car, speed: 0, braking: true },
      distance: destination,
      delivery: { phase: 'waiting' },
    };
  }
  const next = {
    car: { ...car, speed, braking: needsBraking || atYieldLine },
    distance: nextDistance,
  };
  return delivery ? { ...next, delivery } : next;
}

function canReenterBoulevard(vehicles: readonly Vehicle[]) {
  // The boulevard loops, so a car can be approaching the entry from either end.
  return vehicles.every((vehicle) => {
    const clearance = ENTRY_CLEARANCE + extraHalfLength(vehicle);
    return vehicle.distance > clearance && vehicle.distance < STREET_LENGTH - clearance;
  });
}

export function boulevardCrossingClear(traffic: readonly LaneTraffic[]) {
  return traffic.every(({ vehicles }) => vehicles.every((vehicle) => {
    const halfLength = LONGEST_CAR_HALF_LENGTH + extraHalfLength(vehicle);
    const beyondCentre = (vehicleX(vehicle) - CROSSING_X) * vehicle.direction;
    return isBeforeStopLine(distanceToStopLine(vehicle)) || beyondCentre > halfLength + 0.52;
  }));
}

function chooseRoute(
  car: Car, vehicles: readonly Vehicle[], entry: number, reserved: boolean, frame: TrafficFrame,
): CarRoute | undefined {
  const remaining = entry - car.distance;
  if (remaining < 0 || remaining > DELIVERY_APPROACH_DISTANCE) {
    return;
  }
  // A low-stock request can bring the van in ahead of its regular district deliveries.
  // Signal earlier without taking a turn that another driver has already committed to.
  const deliveryVan = car.body === 'van' && car.direction === cityStreet.direction && frame.daylight >= 0.5;
  if (!reserved && deliveryVan && frame.deliveryRequested) {
    return 'delivery';
  }
  if (remaining > APPROACH_DISTANCE) {
    return;
  }
  if (reserved) {
    return 'straight';
  }
  if (deliveryVan && car.trip % 2 === 0) {
    return 'delivery';
  }
  const congestion = vehicles.filter((other) =>
    other.distance > entry && other.distance < entry + 19 && other.speed < 0.9,
  ).length;
  const prefersBranch = preference(frame.seed, car.id, car.trip, 'route');
  const impatience = preference(frame.seed, car.id, 0, 'impatience');
  const turnChance = 0.24 + frame.daylight * 0.13 - (1 - frame.grip) * 0.12
    + Math.min(0.42, congestion * impatience * 0.24);
  return prefersBranch < turnChance ? 'turn' : 'straight';
}

function takeParkedCar(parked: Car[], desired: readonly number[]) {
  for (const id of desired) {
    const index = parked.findIndex((car) => car.id === id);
    if (index >= 0) {
      return parked.splice(index, 1)[0];
    }
  }
}

// A returning driver has priority over the next car on the waiting list.
function enterBoulevard(traffic: LaneTraffic, desired: readonly number[], frame: TrafficFrame) {
  const { turning, street } = traffic;
  const lane = { vehicles: [...traffic.vehicles], parked: [...traffic.parked], turning };
  const finishedTurn = turning && hasReachedSideStreetEnd(turning, street);
  const hasCandidate = finishedTurn || lane.parked.length > 0;
  if (!hasCandidate || !canReenterBoulevard(lane.vehicles)) {
    return lane;
  }

  let entering: Car | undefined;
  if (finishedTurn) {
    const { car } = turning;
    lane.turning = null;
    entering = { ...car, trip: car.trip + 1, route: null };
    if (!desired.includes(car.id)) {
      lane.parked.push(entering);
      return lane;
    }
  } else {
    entering = takeParkedCar(lane.parked, desired);
  }
  if (entering) {
    const start = { ...entering, distance: 0, speed: 1.3 * frame.grip, braking: false };
    lane.vehicles.push(beginBoulevardLap(start, frame));
  }
  return lane;
}

function advanceJunctionLane(traffic: LaneTraffic, frame: TrafficFrame): LaneTraffic {
  const { street } = traffic;
  const entry = STREET_END + street.startX * street.direction;
  const desired = desiredVehicleIds(street.direction, frame);
  const { vehicles, parked, turning: branch } = enterBoulevard(traffic, desired, frame);
  const turning = branch ? advanceTurningCar(branch, street, frame) : null;

  // Only one car can use the branch at a time. Commit to either route on approach.
  let reserved = turning !== null || vehicles.some(signalsTurn);
  const approaching = vehicles.sort((a, b) => a.distance - b.distance);
  for (let i = approaching.length - 1; i >= 0; i--) {
    const car = approaching[i];
    if (car.kind !== 'car' || car.route) {
      continue;
    }

    const route = chooseRoute(car, vehicles, entry, reserved, frame);
    if (!route) {
      continue;
    }

    if (route !== 'straight') {
      reserved = true;
    }
    approaching[i] = { ...car, route };
  }

  const occupiesJunction = turning && turning.distance < street.crossing.boulevardClearAt;
  const junctionStop = occupiesJunction ? entry : undefined;

  const nextVehicles: Vehicle[] = [];
  const moving = advanceBoulevardLane(approaching, frame, junctionStop);
  for (const [index, vehicle] of moving.entries()) {
    const finishedLap = vehicle.distance < approaching[index].distance;
    if (finishedLap && vehicle.kind !== 'bus' && !desired.includes(vehicle.id)) {
      parked.push({ ...vehicle, kind: 'car', route: null });
    } else {
      nextVehicles.push(vehicle);
    }
  }

  const leaving = nextVehicles.find((vehicle) => signalsTurn(vehicle) && vehicle.distance >= entry);
  if (leaving?.kind === 'car') {
    const distance = leaving.distance - entry;
    const delivery: DeliveryVisit | undefined = leaving.route === 'delivery' ? { phase: 'approaching' } : undefined;
    return {
      street,
      parked,
      vehicles: nextVehicles.filter(({ id }) => id !== leaving.id),
      turning: delivery ? { car: leaving, distance, delivery } : { car: leaving, distance },
    };
  }

  return { street, parked, vehicles: nextVehicles, turning };
}

export function advanceCityTraffic(traffic: readonly LaneTraffic[], frame: TrafficFrame): LaneTraffic[] {
  return traffic.map((lane) => advanceJunctionLane(lane, frame));
}

export function findBus(traffic: readonly LaneTraffic[]) {
  for (const lane of traffic) {
    const bus = lane.vehicles.find((vehicle) => vehicle.kind === 'bus');
    if (bus) {
      return bus;
    }
  }
  throw new Error('The city needs a bus on its route');
}

export function applyPassengerVisit(traffic: readonly LaneTraffic[], bus: Bus, visit: BusVisit) {
  if (visit === bus.visit) {
    return traffic;
  }
  return traffic.map((lane) => {
    if (lane.street.direction !== bus.direction) {
      return lane;
    }
    const vehicles = lane.vehicles.map((vehicle) => vehicle === bus ? { ...bus, visit } : vehicle);
    return { ...lane, vehicles };
  });
}
