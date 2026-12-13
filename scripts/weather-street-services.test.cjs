/* eslint-disable @typescript-eslint/no-require-imports -- Exercise services through the production city clock. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas: load } = require('./load-source.cjs');

const { advanceStreetSimulation, createStreetSimulation, INITIAL_TRAFFIC_SECONDS } = load('metropolis/streetSimulation.ts');
const { CAR_CLEARANCE, CITY_VEHICLE_COUNT, findBus, vehiclePose } = load('metropolis/traffic.ts');
const { SIDE_STREET_WALKS, sideStreetWalkerPose } = load('metropolis/sideStreetWalkers.ts');
const { streetDepth, STREET_HALF_WIDTH, WALKERS, walkerPose } = load('metropolis/street.ts');
const { storefrontSite } = load('metropolis/buildings.ts');
const { advanceDelivery, courierPose, deliveryLanding } = load('metropolis/courier.ts');
const { getCityAppearance } = load('metropolis/appearance.ts');
const { taxiPassengerPose, taxiVisit, TAXI_STOP_DISTANCE } = load('metropolis/taxi.ts');
const { drawStreetServices, SERVICE_PEDESTRIANS, PARCEL_PARTS } = load('metropolis/streetServices.ts');
const { WALKER_PARTS } = load('metropolis/walkerModel.ts');

const day = {
  delta: 1 / 24, solarHour: 12, daylight: 1, grip: 1, parkActivity: 1,
  reducedMotion: false, weekend: true, raining: false,
  snow: { source: 'Prague', initial: 0, changePerSecond: 0, override: null },
};

test('the first paused frame has local traffic density and a repeatable bus approach', () => {
  const night = { ...day, localHour: 3, daylight: 0 };
  const rush = { ...day, localHour: 8, weekend: false };
  for (const [conditions, expected] of [[night, 4], [day, 8], [rush, 12]]) {
    const arrivals = new Set();
    for (let seed = 0; seed < 4; seed++) {
      const start = createStreetSimulation(seed, conditions);
      const frame = advanceStreetSimulation(start, { ...conditions, reducedMotion: true });
      const active = frame.traffic.flatMap((lane) => lane.vehicles);
      const parked = frame.traffic.flatMap((lane) => lane.parked);
      assert.equal(active.length, expected);
      assert.equal(active.length + parked.length, CITY_VEHICLE_COUNT);
      assert.equal(new Set([...active, ...parked].map((car) => car.id)).size, CITY_VEHICLE_COUNT);
      const bus = findBus(frame.traffic);
      assert.equal(bus.distance, findBus(createStreetSimulation(seed, conditions).traffic).distance);
      arrivals.add(bus.distance);
      for (const car of active) {
        if (car.direction === bus.direction && car !== bus) {
          assert.ok(Math.abs(car.distance - bus.distance) >= CAR_CLEARANCE + 0.59);
        }
      }
    }
    assert.equal(arrivals.size, 4);
  }
});

test('after rush hour the same vehicles stay in service regardless of who finished a lap first', () => {
  const rush = { ...day, delta: 0.1, weekend: false, localHour: 9.99 };
  const offPeak = { ...rush, localHour: 10 };
  const parkedIds = (frame) => Array.from(frame.traffic, (lane) => Array.from(lane.parked, (car) => car.id));
  const expected = parkedIds(createStreetSimulation(42, offPeak));
  assert.deepEqual(expected, [[1], [6]]);
  for (const rushSeconds of [30, 35]) {
    let frame = createStreetSimulation(42, rush);
    for (let i = 0; i < rushSeconds * 10; i++) {
      frame = advanceStreetSimulation(frame, rush);
    }
    const seen = new Set();
    for (let i = 0; i < 1200 && seen.size < 2; i++) {
      frame = advanceStreetSimulation(frame, offPeak);
      const { vehicles, turning, parked } = frame.traffic[1];
      assert.ok(parked.every((car) => car.id === 6));
      if (vehicles.some((car) => car.taxi?.phase === 'stopped')) {
        seen.add('taxi');
      }
      if (turning?.delivery?.phase === 'unloading') {
        seen.add('van');
      }
    }
    assert.deepEqual(parkedIds(frame), expected);
    assert.deepEqual(seen, new Set(['taxi', 'van']));
  }
});

test('traffic returning after a quiet night includes the daytime delivery and bicycle', () => {
  const night = { ...day, localHour: 3, daylight: 0 };
  let frame = createStreetSimulation(42, night);
  frame = advanceStreetSimulation(frame, night);
  assert.ok(frame.traffic[1].parked.some((car) => car.body === 'van'));
  const seen = new Set();
  for (let step = 0; step < 150 && seen.size < 3; step++) {
    frame = advanceStreetSimulation(frame, { ...day, speed: 8, delta: 0.1 });
    const { vehicles, turning } = frame.traffic[1];
    if (vehicles.some((car) => car.kind === 'bicycle')) {
      seen.add('bicycle');
    }
    if (vehicles.some((car) => car.taxi?.phase === 'stopped')) {
      seen.add('taxi');
    }
    if (turning?.delivery?.phase === 'unloading') {
      seen.add('van');
    }
  }
  assert.deepEqual(seen, new Set(['taxi', 'van', 'bicycle']));
});

function assertServiceParts(frame) {
  let parts = 0;
  let shadows = 0;
  drawStreetServices(frame.traffic, frame.trafficSeconds, {
    outfit: 'coat',
    reducedMotion: false,
    place: () => () => {
      parts++;
    },
    shadow: () => () => {
      shadows++;
    },
  });
  assert.ok(parts <= SERVICE_PEDESTRIANS * WALKER_PARTS + PARCEL_PARTS);
  const { turning, vehicles } = frame.traffic[1];
  const hasPassenger = vehicles.some((car) => car.taxi && taxiPassengerPose(car.taxi, frame.trafficSeconds));
  const unloading = turning?.delivery?.phase === 'unloading';
  assert.equal(shadows, Number(hasPassenger) + Number(unloading));
}

test('a taxi passenger and a courier wait until passing pedestrians clear their route', () => {
  const walker = WALKERS[1];
  const lobby = storefrontSite(6);
  const passing = { walker, sidewalkOffset: -1.69, time: -5.7 };
  const start = taxiVisit(0, 0, [], 1);
  const wouldMeet = taxiPassengerPose(start, 3.75);
  const passer = walkerPose(walker, passing.time + 3.75);
  assert.ok(Math.abs(passer.x - lobby.door) < 0.3);
  assert.ok(Math.abs(wouldMeet.z - streetDepth(lobby.door) - passing.sidewalkOffset) < 0.3);
  assert.equal(taxiVisit(0, 0, [passing], 1).phase, 'approaching');
  assert.equal(taxiVisit(0, 2, [{ ...passing, time: passing.time + 2 }], 1).phase, 'stopped');

  const crossing = { walkingSeconds: 25.4, walkingRate: 1, delta: 1 / 60, sideStreetWalkers: [0, 2] };
  const courier = courierPose(1.65);
  const pose = sideStreetWalkerPose(SIDE_STREET_WALKS[2], crossing.walkingSeconds + 1.65);
  assert.ok(Math.hypot(courier.x - pose.x, courier.z - pose.z) < 0.10);
  const waiting = { phase: 'waiting' };
  assert.equal(advanceDelivery(waiting, crossing).phase, 'waiting');
  assert.equal(advanceDelivery(waiting, { ...crossing, sideStreetWalkers: [0] }).phase, 'unloading');
  assert.equal(advanceDelivery(waiting, { ...crossing, walkingSeconds: 29.9 }).phase, 'unloading');
});

test('fog during a delivery delays the return until the pedestrian has passed', () => {
  const night = { ...day, localHour: 3, daylight: 0, delta: 0.1 };
  const noon = { ...day, localHour: 12, delta: 0.1 };
  const fog = getCityAppearance({ month: 5, latitude: 50, temperature: 21, condition: 'fog', precipitation: 'none' });
  let frame = createStreetSimulation(42, night);
  for (let i = 0; i < 170; i++) {
    frame = advanceStreetSimulation(frame, night);
  }
  for (let i = 0; i < 471; i++) {
    frame = advanceStreetSimulation(frame, noon);
  }
  const start = frame.traffic[1].turning.delivery;
  assert.equal(start.phase, 'unloading');
  assert.ok(courierPose(start.elapsed).carrying);
  let waited = false;
  let departed = false;
  for (let i = 0; i < 60 * 12; i++) {
    const previous = frame.traffic[1].turning.delivery;
    frame = advanceStreetSimulation(frame, { ...noon, ...fog, delta: 1 / 60 });
    const { car, delivery } = frame.traffic[1].turning;
    if (delivery.phase === 'departed') {
      departed = true;
      break;
    }
    assert.equal(car.speed, 0);
    const courier = courierPose(delivery.elapsed);
    waited ||= !courier.carrying && delivery.elapsed === previous.elapsed;
    assert.ok(frame.sideStreetWalkers.includes(2));
    const passing = sideStreetWalkerPose(SIDE_STREET_WALKS[2], frame.walkingSeconds);
    assert.ok(Math.hypot(courier.x - passing.x, courier.z - passing.z) > 0.22);
  }
  assert.ok(waited && departed);
});

test('taxi visits alternate between the lobby and the rear door, with no passenger in moving traffic', (t) => {
  const lobby = storefrontSite(6);
  const journeys = new Map();
  let frame = createStreetSimulation(42, day);
  for (let step = 0; step < 24 * 120; step++) {
    frame = advanceStreetSimulation(frame, day);
    const lane = frame.traffic[1];
    const taxi = lane.vehicles.find((vehicle) => vehicle.taxi);
    if (!taxi) {
      continue;
    }
    const { x, z } = vehiclePose(taxi);
    assert.ok(streetDepth(x) - z + 0.24 < STREET_HALF_WIDTH);
    const passenger = taxiPassengerPose(taxi.taxi, frame.trafficSeconds);
    if (taxi.taxi.phase !== 'stopped') {
      assert.equal(passenger, null);
      if (journeys.size === 2) {
        break;
      }
      continue;
    }
    assert.equal(taxi.speed, 0);
    assert.equal(taxi.distance, TAXI_STOP_DISTANCE);
    assert.ok(taxi.braking);
    if (!passenger) {
      continue;
    }
    assertServiceParts(frame);
    assert.equal(passenger.x, lobby.door);
    assert.ok(passenger.z >= lobby.front - 1e-8 && passenger.z < z);
    for (const walker of frame.sidewalkWalkers) {
      const dx = passenger.x - walker.pose.x;
      const dz = passenger.z - streetDepth(walker.pose.x) - walker.sidewalkOffset;
      assert.ok(Math.hypot(dx, dz) > 0.22, 'room to cross both sidewalk lanes');
    }
    const { fare } = taxi.taxi;
    if (!journeys.has(fare)) {
      t.diagnostic(`${fare} begins at ${(frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS).toFixed(2)}s`);
      journeys.set(fare, []);
    }
    journeys.get(fare).push(passenger);
  }
  assert.deepEqual([...journeys.keys()], ['pickup', 'dropoff']);
  const pickup = journeys.get('pickup');
  const dropoff = journeys.get('dropoff');
  assert.ok(pickup[0].z < lobby.front + 0.01 && pickup.at(-1).sit > 0.98);
  assert.ok(dropoff[0].sit > 0.98 && dropoff.at(-1).z < lobby.front + 0.01);
  for (const journey of journeys.values()) {
    assert.ok(journey.some((person) => person.stride > 0.95));
    for (const [index, person] of journey.slice(1).entries()) {
      assert.ok(Math.abs(person.z - journey[index].z) < 0.05);
    }
  }
});

test('the courier takes the box to the building and returns empty-handed before the van leaves', (t) => {
  let frame = createStreetSimulation(42, day);
  const walk = [];
  let departed = false;
  for (let step = 0; step < 24 * 60; step++) {
    frame = advanceStreetSimulation(frame, day);
    const turning = frame.traffic[1].turning;
    if (turning?.delivery?.phase === 'departed') {
      departed = true;
      break;
    }
    if (turning?.delivery?.phase !== 'unloading') {
      continue;
    }
    assert.equal(turning.car.speed, 0);
    const courier = courierPose(turning.delivery.elapsed);
    if (!walk.length) {
      t.diagnostic(`unloading begins at ${(frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS).toFixed(2)}s`);
      const pause = advanceStreetSimulation(frame, { ...day, reducedMotion: true });
      assert.equal(pause.trafficSeconds, frame.trafficSeconds);
      assert.equal(pause.traffic, frame.traffic);
    }
    assertServiceParts(frame);
    for (const index of frame.sideStreetWalkers) {
      const walker = sideStreetWalkerPose(SIDE_STREET_WALKS[index], frame.walkingSeconds);
      assert.ok(Math.hypot(courier.x - walker.x, courier.z - walker.z) > 0.22);
    }
    walk.push(courier);
  }
  assert.ok(departed && walk.length > 150);
  const delivered = walk.find((pose) => !pose.carrying);
  assert.ok(delivered.x > walk[0].x + 1);
  assert.ok(Math.abs(delivered.parcel.x - storefrontSite(0).left) < deliveryLanding.width / 2);
  assert.ok(Math.abs(delivered.parcel.height - deliveryLanding.height - 0.067) < 1e-8);
  assert.ok(walk.some((pose) => pose.carrying && pose.stride > 0.95 && pose.parcel.height > 0.24));
  assert.ok(walk.some((pose) => !pose.carrying && pose.stride > 0.95 && pose.heading === Math.PI));
  assert.ok(Math.abs(walk.at(-1).x - walk[0].x) < 0.01);
  for (const [index, pose] of walk.slice(1).entries()) {
    assert.ok(Math.abs(pose.x - walk[index].x) < 0.05);
    assert.ok(Math.abs(pose.heading - walk[index].heading) < 0.4);
  }
});
