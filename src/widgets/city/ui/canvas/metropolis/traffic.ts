import { MathUtils } from 'three';
import { preference } from './choices';
import { cityDelivery, cityStreet, parkStreet, type SideStreet } from './sideStreet';
import { CROSSING_X, LONGEST_CAR_HALF_LENGTH, STREET_END, STREET_LENGTH, type Direction, type Signal } from './street';
import { BUS_HALF_LENGTH, BUS_STOP_DISTANCE, openBusDoors, type BusVisit } from './transit';

export const CAR_CLEARANCE = 1.65;
const APPROACH_DISTANCE = 4.7;
const TURN_SPEED = 1.48;
const ENTRY_CLEARANCE = CAR_CLEARANCE + 0.16;
const DELIVERY_DWELL_SECONDS = 7;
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
export type Car = PrivateVehicle & { kind: 'car'; route: CarRoute | null };
export type Bicycle = PrivateVehicle & { kind: 'bicycle'; route: null };
export type Bus = MovingVehicle & { kind: 'bus'; visit: BusVisit };
export type Vehicle = Car | Bicycle | Bus;

type DeliveryVisit =
  | { phase: 'approaching' }
  | { phase: 'unloading'; departAt: number }
  | { phase: 'departed' };

type TurningCar = { car: Car; distance: number; delivery?: DeliveryVisit };
export type LaneTraffic = {
  street: SideStreet;
  vehicles: Vehicle[];
  turning: TurningCar | null;
  parked: Car[];
};

type TrafficFrame = {
  signal: Signal;
  delta: number;
  time: number;
  grip: number;
  daylight: number;
  seed: number;
  density?: number;
  bicycleAllowed?: boolean;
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
        kind: 'bus',
        id,
        direction,
        distance: BUS_STOP_DISTANCE - 2.9,
        speed: 2.05,
        cruiseSpeed: 2.5,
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

export function createCityTraffic(): LaneTraffic[] {
  return [
    { street: parkStreet, vehicles: createBoulevardVehicles(parkStreet.direction, 0), turning: null, parked: [] },
    { street: cityStreet, vehicles: createBoulevardVehicles(cityStreet.direction, 1), turning: null, parked: [] },
  ];
}

export function vehicleX({ direction, distance }: Vehicle) {
  return direction * (distance - STREET_END);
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

function shouldStopOnAmber(vehicle: Vehicle, distance: number, style: number, delta: number) {
  if (vehicle.stopOnAmber !== undefined) {
    return vehicle.stopOnAmber;
  }
  const brakingDistance = vehicle.speed ** 2 / (2 * BRAKING * style) + vehicle.speed * delta;
  return brakingDistance <= distance;
}

function distanceToBusStop(bus: Bus, time: number) {
  if (bus.visit.phase === 'approaching') {
    return BUS_STOP_DISTANCE - bus.distance;
  }
  if (bus.visit.phase === 'stopped' && time < bus.visit.departAt) {
    return 0;
  }
  return Infinity;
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

function beginBoulevardLap(vehicle: Car | Bicycle, { bicycleAllowed }: TrafficFrame): Car | Bicycle {
  if (vehicle.id === BICYCLE_SLOT_ID && bicycleAllowed) {
    return { ...vehicle, kind: 'bicycle', route: null, speed: Math.min(vehicle.speed, BICYCLE_CRUISE) };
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

    const busStopLimit = vehicle.kind === 'bus' ? distanceToBusStop(vehicle, time) : Infinity;
    const gapToJunction = distanceToObstacle(vehicle, occupiedAt, clearance);
    const room = Math.max(0, Math.min(gapToLeader, distanceToStop, busStopLimit, gapToJunction));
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
      return updateBusVisit(next, wrapped, frame);
    }

    return wrapped ? beginBoulevardLap({ ...next, trip: next.trip + 1 }, frame) : next;
  });
}

function advanceTurningCar(
  turning: TurningCar,
  street: SideStreet,
  { grip, crossingBusy, delta, time }: TrafficFrame,
): TurningCar {
  const { car, distance, delivery } = turning;
  const { yieldAt, clearAt } = street.crossing;
  if (delivery?.phase === 'unloading' && time < delivery.departAt) {
    return turning;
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
      delivery: { phase: 'unloading', departAt: time + DELIVERY_DWELL_SECONDS },
    };
  }
  const next = {
    car: { ...car, speed, braking: needsBraking || atYieldLine },
    distance: nextDistance,
  };
  const nextDelivery: DeliveryVisit | undefined = delivery?.phase === 'unloading' ? { phase: 'departed' } : delivery;
  return nextDelivery ? { ...next, delivery: nextDelivery } : next;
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

function chooseRoute(car: Car, vehicles: readonly Vehicle[], entry: number, frame: TrafficFrame): CarRoute {
  const deliveryDue = car.body === 'van' && car.direction === cityStreet.direction && car.trip % 2 === 0;
  if (deliveryDue && frame.daylight >= 0.5) {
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

function advanceJunctionLane(traffic: LaneTraffic, frame: TrafficFrame): LaneTraffic {
  const { street } = traffic;
  const parked = [...traffic.parked];
  const fleet = INITIAL_POSITIONS[street.direction].length - Number(street.direction === 1);
  const desired = Math.round(fleet * (frame.density ?? 1));
  const entry = STREET_END + street.startX * street.direction;

  let { vehicles, turning } = traffic;
  if (turning && hasReachedSideStreetEnd(turning, street) && canReenterBoulevard(vehicles)) {
    const { car } = turning;
    const returning = beginBoulevardLap({
      ...car,
      distance: 0,
      speed: 1.3 * frame.grip,
      braking: false,
      trip: car.trip + 1,
    }, frame);
    vehicles = [...vehicles, returning];
    turning = null;
  }

  const bicycleCanRide = frame.bicycleAllowed && desired > 0;
  const bicycleIndex = bicycleCanRide ? parked.findIndex(({ id }) => id === BICYCLE_SLOT_ID) : -1;
  const shouldAdmit = fleet - parked.length < desired || bicycleIndex >= 0;
  if (shouldAdmit && canReenterBoulevard(vehicles)) {
    const [car] = parked.splice(Math.max(0, bicycleIndex), 1);
    if (car) {
      const returning = beginBoulevardLap({ ...car, distance: 0, speed: 1.3 * frame.grip }, frame);
      vehicles = [...vehicles, returning];
    }
  }

  if (turning) {
    turning = advanceTurningCar(turning, street, frame);
  }

  // Only one car can use the branch at a time. Commit to either route on approach.
  let reserved = turning !== null || vehicles.some(signalsTurn);
  const approaching = [...vehicles].sort((a, b) => a.distance - b.distance);
  for (let i = approaching.length - 1; i >= 0; i--) {
    const car = approaching[i];
    if (car.kind !== 'car' || car.route) {
      continue;
    }

    if (car.distance < entry - APPROACH_DISTANCE || car.distance > entry) {
      continue;
    }

    const route = reserved ? 'straight' : chooseRoute(car, vehicles, entry, frame);
    if (route !== 'straight') {
      reserved = true;
    }
    approaching[i] = { ...car, route };
  }

  const occupiesJunction = turning && turning.distance < street.crossing.boulevardClearAt;
  const junctionStop = occupiesJunction ? entry : undefined;

  // Retire only at the far end of a lap, outside the visible district.
  const nextVehicles = advanceBoulevardLane(approaching, frame, junctionStop).filter((vehicle, i) => {
    const keepBicycle = vehicle.kind === 'bicycle' && bicycleCanRide;
    const finishedLap = vehicle.distance < approaching[i].distance;
    const excessTraffic = fleet - parked.length > desired;
    const canPark = vehicle.kind !== 'bus' && !keepBicycle && finishedLap && excessTraffic;
    if (!canPark) {
      return true;
    }
    parked.push({ ...vehicle, kind: 'car', route: null });
    return false;
  });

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
