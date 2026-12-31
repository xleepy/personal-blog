import { MathUtils } from 'three';
import { pedestrianActivity, type Season } from './appearance';
import { advanceInteractions, createSocialLife, stoppedToTalk, type SocialLife } from './interactions';
import { advancePavementYields, type PavementYield } from './pavementYield';
import { advanceMarket, createMarket, needsDelivery, type MarketState } from './market';
import { placeResidents, type Passer } from './pedestrianSpacing';
import { faceResidents, type VisibleResident } from './residentMotion';
import { advanceParkLife, createParkLife, type ParkLife } from './parkLife';
import { PARK_WALKERS } from './parkRoutes';
import { getParkVisitors, type ParkVisitor } from './parkVisitors';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { getSidewalkActivity, type SidewalkWalker } from './sidewalkActivity';
import { advanceSnow, type SnowConditions } from './snow';
import { advanceRoadWetness, type RoadWeather, type RoadWetness } from './roadWetness';
import { advancePuddleRain, type PuddleRain } from './roadPuddles';
import { commuting } from './routines';
import { walkRoundTrip, streetDepth, streetSignal, type Signal } from './street';
import {
  advanceCityTraffic,
  applyPassengerVisit,
  createCityTraffic,
  findBus,
  getSidewalkCrossings,
  type LaneTraffic,
} from './traffic';
import { advanceResidents, createResidents, type Resident } from './residents';

export const INITIAL_TRAFFIC_SECONDS = 5;
const TICKS_PER_SECOND = 60;
const MAX_FRAME_SECONDS = 0.10;
const MANUAL_STEP_SECONDS = 0.10;
const UMBRELLA_SECONDS = 2;

export type StreetSimulation = {
  raining: boolean;
  benchesDryAt: number;
  market: MarketState;
  umbrellaOpen: number;
  snowCover: number | null;
  snowSource: string | null;
  roadWetness: RoadWetness | null;
  puddleRain: PuddleRain | null;
  trafficSeconds: number;
  walkingSeconds: number;
  traffic: readonly LaneTraffic[];
  sidewalkWalkers: readonly SidewalkWalker[];
  parkWalkers: readonly number[];
  parkVisitors: readonly ParkVisitor[];
  parkLife: ParkLife;
  sideStreetWalkers: readonly number[];
  fraction: number;
  initialized: boolean;
  seed: number;
  residents: readonly Resident[];
  social: SocialLife;
  walkingResidents: readonly VisibleResident[];
  pavementYields: readonly PavementYield[];
  signal: Signal;
};

type StreetStart = Partial<Pick<
  StreetConditions,
  'daylight' | 'parkActivity' | 'raining' | 'grip' | 'snow' | 'solarHour' | 'localHour' | 'localDay' | 'weekend'
>>;

export function createStreetSimulation(seed = 0, {
  daylight = 1,
  parkActivity = 1,
  raining = false,
  grip = 1,
  snow,
  solarHour = 12,
  localHour = solarHour,
  localDay,
  weekend = false,
}: StreetStart = {}): StreetSimulation {
  const snowCover = snow ? advanceSnow(null, snow, 0) : null;
  const density = trafficDensity(localHour, daylight, weekend);
  const bicycleAllowed = canCycle({ daylight, raining, grip, snowCover });
  return {
    raining,
    benchesDryAt: 0,
    market: createMarket(),
    umbrellaOpen: raining ? 1 : 0,
    snowCover,
    snowSource: snow?.source ?? null,
    roadWetness: null,
    puddleRain: null,

    trafficSeconds: INITIAL_TRAFFIC_SECONDS,
    walkingSeconds: 0,
    traffic: createCityTraffic({ seed, density, daylight, bicycleAllowed, grip }),
    sidewalkWalkers: [],
    parkWalkers: [],
    parkVisitors: [],
    parkLife: createParkLife(),
    sideStreetWalkers: [],
    fraction: 0,
    initialized: false,

    seed,
    social: createSocialLife(),
    residents: createResidents({
      seed, time: INITIAL_TRAFFIC_SECONDS, daylight, parkActivity, localHour, weekend, localDay,
    }),
    walkingResidents: [],
    pavementYields: [],
    signal: streetSignal(INITIAL_TRAFFIC_SECONDS),
  };
}

export type SunlightAt = (seconds: number) => {
  solarHour: number;
  localDay?: number;
  localHour?: number;
  weekend: boolean;
  daylight: number;
};

type StreetConditions = {
  raining: boolean;
  seekShelter?: boolean;
  hot?: boolean;
  downpour?: boolean;
  snowing?: boolean;
  season?: Season;
  holidaySeason?: boolean;
  reducedMotion: boolean;
  speed?: number;
  snow?: SnowConditions;
  roadWeather?: RoadWeather;
  grip: number;
  daylight: number;
  parkActivity: number;
  solarHour: number;
  localDay?: number;
  localHour?: number;
  weekend?: boolean;
  sunlightAt?: SunlightAt;
};

type StreetFrame = StreetConditions & { delta: number };
type StreetPlaybackFrame = StreetFrame & { seed?: number; steps: number };

export function isStreetPaused({ speed, reducedMotion }: Pick<StreetConditions, 'speed' | 'reducedMotion'>) {
  return speed === 0 || reducedMotion;
}

export function createStreetPlayback() {
  let simulation: StreetSimulation | undefined;
  // The debug panel can queue steps before the renderer mounts.
  let consumedSteps = 0;

  return function advancePlayback({ seed, steps, ...conditions }: StreetPlaybackFrame) {
    const previous = simulation ?? createStreetSimulation(
      seed ?? Math.floor(Math.random() * 1_000_000),
      conditions,
    );
    let frame = advanceStreetSimulation(previous, conditions);
    // Apply each requested step once, after the normal frame and even in reduced motion.
    while (consumedSteps < steps) {
      frame = advanceStreetSimulation(frame, {
        ...conditions,
        delta: MANUAL_STEP_SECONDS,
        speed: 1,
        reducedMotion: false,
      });
      consumedSteps++;
    }
    simulation = frame;

    const elapsed = frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS;
    const clockInterval = conditions.sunlightAt ? 0.1 : 1;
    const sampledTime = Math.floor((elapsed + 1e-9) / clockInterval) * clockInterval;
    const clockSeconds = isStreetPaused(conditions) ? elapsed : sampledTime;
    const displaySeconds = Number(clockSeconds.toFixed(3));
    return { frame, elapsed, displaySeconds };
  };
}

export function advanceStreetSimulation(previous: StreetSimulation, frame: StreetFrame): StreetSimulation {
  // Carry partial ticks across frames and pauses. Discard wall time spent in a suspended tab.
  const speed = frame.reducedMotion ? 0 : frame.speed ?? 1;
  const elapsed = MathUtils.clamp(frame.delta, 0, MAX_FRAME_SECONDS) * speed;
  const ticks = previous.fraction + elapsed * TICKS_PER_SECOND;
  const steps = Math.floor(ticks + 1e-9);
  const fraction = ticks - steps < 1e-9 ? 0 : ticks - steps;

  let current = previous;
  if (!previous.initialized || !steps) {
    current = advanceStreetStep(previous, 0, frame);
  }

  for (let i = 0; i < steps; i++) {
    const tick = Math.round((current.trafficSeconds - INITIAL_TRAFFIC_SECONDS) * TICKS_PER_SECOND) + 1;
    const sunlight = frame.sunlightAt?.(tick / TICKS_PER_SECOND);
    const conditions = sunlight ? { ...frame, ...sunlight } : frame;
    current = advanceStreetStep(current, 1 / TICKS_PER_SECOND, conditions);
  }

  const puddleRain = advancePuddleRain(previous.puddleRain, frame.roadWeather, {
    previousSeconds: previous.trafficSeconds,
    seconds: current.trafficSeconds,
    reducedMotion: frame.reducedMotion,
  });
  return { ...current, fraction, puddleRain };
}

// Change attendance at route stops, without interrupting an ongoing walk.
function activeWalks<Walk>(
  paths: readonly Walk[],
  previous: readonly number[],
  count: number,
  initial: boolean,
  canChangeAttendance: (path: Walk) => boolean,
) {
  return paths.flatMap((path, index) => {
    const active = previous.includes(index);
    const wanted = index < count;
    const change = initial || (active !== wanted && canChangeAttendance(path));
    const visible = change ? wanted : active;
    return visible ? [index] : [];
  });
}

function advanceUmbrellas(previous: StreetSimulation, step: number, { raining, speed, reducedMotion }: StreetConditions) {
  // Freeze a fold on pause, but show a newly selected forecast on the single redraw.
  const changedWhilePaused = speed === 0 && raining !== previous.raining;
  if (reducedMotion || changedWhilePaused) {
    return raining ? 1 : 0;
  }
  const amount = step / UMBRELLA_SECONDS;
  const change = raining ? amount : -amount;
  return MathUtils.clamp(previous.umbrellaOpen + change, 0, 1);
}

function canCycle({ daylight, raining, grip, snowCover }: {
  daylight: number; raining: boolean; grip: number; snowCover: number | null;
}) {
  return daylight >= 0.6 && !raining && grip === 1 && snowCover === 0;
}

function trafficDensity(hour: number, daylight: number, weekend: boolean) {
  if (commuting(hour, weekend)) {
    return 1;
  }
  const night = hour < 5 ? 0.27 : 0.55;
  const day = weekend ? 0.68 : 0.82;
  return MathUtils.lerp(night, day, daylight);
}

function advanceStreetStep(previous: StreetSimulation, step: number, conditions: StreetConditions): StreetSimulation {
  const { daylight, solarHour, localDay, localHour = solarHour, snow, raining, weekend = false } = conditions;
  const umbrellaOpen = advanceUmbrellas(previous, step, conditions);

  const snowSource = snow?.source ?? previous.snowSource;
  const priorCover = snowSource === previous.snowSource ? previous.snowCover : null;
  const snowCover = snow ? advanceSnow(priorCover, snow, step) : priorCover;
  const roadWetness = advanceRoadWetness(previous.roadWetness, conditions.roadWeather, {
    seconds: step, reducedMotion: conditions.reducedMotion,
  });
  const changedLocation = roadWetness?.source !== previous.roadWetness?.source;
  const dryAt = changedLocation ? 0 : previous.benchesDryAt;
  const benchesDryAt = raining ? previous.trafficSeconds + step + 18 : dryAt;

  const cover = snowCover ?? 0;
  const grip = conditions.grip * (1 - 0.25 * cover);
  const parkActivity = conditions.parkActivity * (1 - 0.35 * cover);
  const rushForCover = conditions.downpour ? 1.28 : 1;
  const walkingRate = (0.7 + grip * 0.3) * rushForCover;

  const trafficSeconds = Math.round((previous.trafficSeconds + step) * TICKS_PER_SECOND) / TICKS_PER_SECOND;
  const benchesWet = trafficSeconds < benchesDryAt;
  const walkingSeconds = previous.walkingSeconds + step * walkingRate;
  const parkConditions = {
    seed: previous.seed,
    time: walkingSeconds,
    daylight,
    benchesWet,
    localHour,
    weekend,
    parkActivity,
    raining,
    season: conditions.season,
    holidaySeason: conditions.holidaySeason,
    snowing: conditions.snowing,
    snowCover,
  };
  if (!step && previous.initialized) {
    const parkLife = advanceParkLife(previous.parkLife, {
      ...parkConditions, residents: previous.residents, visitors: previous.parkVisitors, social: previous.social,
    });
    return { ...previous, raining, umbrellaOpen, snowCover, snowSource, roadWetness, benchesDryAt, parkLife };
  }
  const signal = streetSignal(trafficSeconds);

  // Give cars the crossings requested this frame, using the turn state before they move.
  const { walkers: sidewalkWalkers, crossingBusy } = getSidewalkActivity({
    previousWalkers: previous.sidewalkWalkers,
    crossings: getSidewalkCrossings(previous.traffic, grip),
    time: walkingSeconds,
    delta: step,
    initial: !previous.initialized,
    walkingRate,
    daylight,
    localHour,
    parkActivity,
    downpour: conditions.downpour,
    wetness: roadWetness?.amount,
  });

  const attendance = pedestrianActivity(daylight, localHour);
  const streetActivity = attendance * MathUtils.lerp(0.78, 1, parkActivity);
  const sideStreetWalkerCount = Math.round(SIDE_STREET_WALKS.length * streetActivity);
  const sideStreetWalkers = activeWalks(
    SIDE_STREET_WALKS,
    previous.sideStreetWalkers,
    sideStreetWalkerCount,
    !previous.initialized,
    (walk) => step > 0 && sideStreetWalkerPose(walk, walkingSeconds).stride === 0,
  );

  const { seed } = previous;
  let { traffic, residents, social, pavementYields, market } = previous;
  let movedBus;
  if (step > 0) {
    // Walkers predict from the start of the tick. Boarding uses the doors after movement.
    const bus = findBus(traffic);
    const residentConditions = {
      seed,
      time: trafficSeconds,
      delta: step,
      localDay,
      localHour,
      weekend,
      daylight,
      parkActivity,
      walkingRate,
      seekShelter: conditions.seekShelter,
      hot: conditions.hot,
      benchesWet,
      market,
      social,
      sidewalkWalkers,
      traffic,
      bus,
    };

    const density = trafficDensity(localHour, daylight, weekend);
    const bicycleAllowed = canCycle({ daylight, raining, grip, snowCover });
    traffic = advanceCityTraffic(traffic, {
      signal,
      residents,
      deliveryRequested: needsDelivery(market),
      delta: step,
      time: trafficSeconds,
      grip,
      daylight,
      crossingBusy,
      seed,
      density,
      bicycleAllowed,
      sideStreetWalkers,
      sidewalkWalkers,
      walkingSeconds,
      walkingRate,
    });
    movedBus = findBus(traffic);

    const chatting = stoppedToTalk(previous.social.active, trafficSeconds);
    pavementYields = advancePavementYields({
      previous: pavementYields,
      people: residents,
      walking: previous.walkingResidents,
      chatting,
      time: trafficSeconds,
    });
    const waiting = pavementYields.map(({ waiter }) => waiter);
    const { people, visit } = advanceResidents(
      residents,
      { ...residentConditions, movedTraffic: traffic },
      movedBus.visit,
      [...chatting, ...waiting],
    );
    traffic = applyPassengerVisit(traffic, movedBus, visit);
    const services = advanceMarket(market, people, { time: trafficSeconds, localHour, delta: step, traffic });
    residents = services.people;
    market = services.market;
  }

  const passing: Passer[] = sidewalkWalkers.map(({ pose, sidewalkOffset }) => ({
    x: pose.x,
    z: streetDepth(pose.x) + sidewalkOffset,
  }));
  const parkVisitors = getParkVisitors(previous.parkVisitors, attendance * parkActivity, walkingSeconds, seed);
  const parkLife = advanceParkLife(previous.parkLife, { ...parkConditions, residents, visitors: parkVisitors, social });
  passing.push(...parkLife.people);
  for (const { pose, dog } of parkVisitors) {
    passing.push({ x: pose.x, z: pose.z, dog });
  }
  for (const index of sideStreetWalkers) {
    const walk = SIDE_STREET_WALKS[index];
    if (walk.route === 'boulevard') {
      passing.push(sideStreetWalkerPose(walk, walkingSeconds));
    }
  }
  const walkers = placeResidents(residents, passing, previous.walkingResidents, step, {
    plans: pavementYields,
    time: trafficSeconds,
  });

  if (movedBus) {
    social = advanceInteractions(social, residents, walkers, {
      seed,
      time: trafficSeconds,
      localHour,
      localDay,
      daylight,
      weekend,
      parkActivity,
      raining,
      benchesWet,
      bus: movedBus,
      pavementBusy: pavementYields.flatMap(({ passer, waiter }) => [passer, waiter]),
      checkNearby: Math.floor(trafficSeconds * 2) !== Math.floor(previous.trafficSeconds * 2),
    });
  }

  const walkingResidents = faceResidents(walkers, previous.walkingResidents, {
    active: social.active, time: trafficSeconds, delta: step, umbrellaOpen,
  });
  const parkWalkerCount = Math.round(PARK_WALKERS.length * attendance * parkActivity);
  return {
    raining,
    umbrellaOpen,
    snowCover,
    snowSource,
    roadWetness,
    benchesDryAt,
    market,
    puddleRain: previous.puddleRain,

    trafficSeconds,
    walkingSeconds,
    traffic,
    sidewalkWalkers,
    parkVisitors,
    parkLife,
    parkWalkers: activeWalks(
      PARK_WALKERS,
      previous.parkWalkers,
      parkWalkerCount,
      !previous.initialized,
      (walk) => step > 0 && walkRoundTrip(walk, walkingSeconds).stride === 0,
    ),
    sideStreetWalkers,
    fraction: previous.fraction,
    initialized: true,

    seed,
    residents,
    walkingResidents,
    pavementYields,
    social,
    signal,
  };
}
