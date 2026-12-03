import { MathUtils } from 'three';
import { PARK_WALKERS } from './parkRoutes';
import { SIDE_STREET_WALKS } from './sideStreetWalkers';
import { getSidewalkActivity, type SidewalkWalker } from './sidewalkActivity';
import { streetSignal, type Signal } from './street';
import { advanceCityTraffic, createCityTraffic, getSidewalkCrossings, type LaneTraffic } from './traffic';
import { BUS_STOP, getBusStopPassengers, type BusStopPassenger } from './transit';

const INITIAL_TRAFFIC_SECONDS = 5;
const MAX_FRAME_SECONDS = 0.10;

export type StreetSimulation = {
  trafficSeconds: number;
  walkingSeconds: number;
  traffic: readonly LaneTraffic[];
  sidewalkWalkers: readonly SidewalkWalker[];
  parkWalkerCount: number;
  sideStreetWalkerCount: number;
  busStopPassengers: readonly BusStopPassenger[];
  signal: Signal;
};

export function createStreetSimulation(): StreetSimulation {
  return {
    trafficSeconds: INITIAL_TRAFFIC_SECONDS,
    walkingSeconds: 0,
    traffic: createCityTraffic(),
    sidewalkWalkers: [],
    parkWalkerCount: 0,
    sideStreetWalkerCount: 0,
    busStopPassengers: [],
    signal: streetSignal(INITIAL_TRAFFIC_SECONDS),
  };
}

export function advanceStreetSimulation(previous: StreetSimulation, { delta, reducedMotion, grip, daylight, parkActivity }: {
  delta: number;
  reducedMotion: boolean;
  grip: number;
  daylight: number;
  parkActivity: number;
}): StreetSimulation {
  // A resumed tab may receive a large delta. A paused scene still redraws when the weather changes.
  const step = reducedMotion ? 0 : MathUtils.clamp(delta, 0, MAX_FRAME_SECONDS);
  const walkingRate = 0.7 + grip * 0.3;
  const trafficSeconds = previous.trafficSeconds + step;
  const walkingSeconds = previous.walkingSeconds + step * walkingRate;
  const signal = streetSignal(trafficSeconds);

  // Give cars the crossings requested this frame, using the turn state before they move.
  const { walkers: sidewalkWalkers, crossingBusy } = getSidewalkActivity({
    previousWalkers: previous.sidewalkWalkers,
    crossings: getSidewalkCrossings(previous.traffic, grip),
    time: walkingSeconds,
    walkingRate,
    daylight,
    parkActivity,
  });
  const traffic = step > 0
    ? advanceCityTraffic(previous.traffic, { signal, delta: step, time: trafficSeconds, grip, daylight, crossingBusy })
    : previous.traffic;
  const stopLane = traffic.find(({ street }) => street.direction === BUS_STOP.direction);
  const bus = stopLane?.vehicles.find((vehicle) => vehicle.kind === 'bus');
  const busStopPassengers = bus ? getBusStopPassengers(bus.visit, trafficSeconds) : [];
  const parkWalkerCount = Math.round(PARK_WALKERS.length * MathUtils.lerp(0.38, 1, daylight) * parkActivity);
  const streetActivity = MathUtils.lerp(0.62, 1, daylight) * MathUtils.lerp(0.78, 1, parkActivity);
  const sideStreetWalkerCount = Math.round(SIDE_STREET_WALKS.length * streetActivity);
  return { trafficSeconds, walkingSeconds, traffic, sidewalkWalkers, parkWalkerCount, sideStreetWalkerCount, busStopPassengers, signal };
}
