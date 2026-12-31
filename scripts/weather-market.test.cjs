/* eslint-disable @typescript-eslint/no-require-imports -- Exercise services through the production city clock. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { residentAction } = loadCanvas('metropolis/residentMotion');
const { hasShoppingBag, isAtStall } = loadCanvas('metropolis/market');
const { occupiedApartments } = loadCanvas('metropolis/residents');
const { market } = loadCanvas('metropolis/residentRoutes');
const { drawStreetServices, MARKET_PARTS } = loadCanvas('metropolis/streetServices');
const { taxiPassengerPose } = loadCanvas('metropolis/taxi');
const { findBus, secondsToStop } = loadCanvas('metropolis/traffic');
const { tiredOfWaiting } = loadCanvas('metropolis/busStop');
const { STREET_END, CROSSING_X, LONGEST_CAR_HALF_LENGTH } = loadCanvas('metropolis/street');
const { BUS_HALF_LENGTH } = loadCanvas('metropolis/transit');

const day = {
  daylight: 1, localHour: 12, solarHour: 12, localDay: 100, delta: 1 / 60,
  weekend: true, raining: false, grip: 1, parkActivity: 1, reducedMotion: false,
  snow: { source: 'Prague', initial: 0, changePerSecond: 0, override: null },
};

function stallParts(frame) {
  const parts = [];
  drawStreetServices(frame.traffic, frame.trafficSeconds, {
    outfit: 'shirt', reducedMotion: false, market: frame.market, shadow: () => () => {},
    place: (actor) => (position, size, color) => {
      if (actor.x === market.shopCenter && actor.z === market.front) {
        parts.push({ position, size, color });
      }
    },
  });
  assert.ok(parts.length <= MARKET_PARTS);
  return parts;
}

test('one local shopkeeper opens the shutter and puts out the fruit after the van unloads', () => {
  let frame = createStreetSimulation(42, day);
  const sellers = frame.residents.filter(({ routine }) => routine.marketSeller);
  assert.equal(sellers.length, 1);
  assert.equal(sellers[0].routine.occupation, 'shopkeeper');
  const closed = stallParts(frame);
  let lifting = false;
  let unloading = false;
  let placing = false;
  for (let tick = 0; tick < 60 * 45; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const { opening, display, lastDeliveryTrip } = frame.market;
    const seller = frame.residents[sellers[0].id];
    if (opening > 0) {
      assert.ok(isAtStall(seller));
    }
    if (!lifting && opening > 0.4 && opening < 1) {
      assert.ok(stallParts(frame)[0].size[1] < closed[0].size[1]);
      lifting = true;
    }
    unloading ||= frame.traffic[1].turning?.delivery?.phase === 'unloading';
    if (lastDeliveryTrip === null) {
      assert.ok(display <= 1, 'only the stock left from yesterday is available');
      continue;
    }
    assert.ok(unloading);
    if (!placing && display > 1.4 && display < 1.6) {
      const [first, second] = stallParts(frame).filter(({ size }) => size[0] > 0.1);
      assert.ok(second.position[1] > first.position[1]);
      assert.ok(seller.activity.arranging > 0.8);
      const paused = advanceStreetSimulation(frame, { ...day, delta: 60, reducedMotion: true });
      assert.equal(paused.market, frame.market);
      assert.deepEqual(stallParts(paused), stallParts(frame));
      placing = true;
    }
    if (display === 3) {
      const displayParts = stallParts(frame);
      const fruit = displayParts.filter(({ size }) => size[0] < 0.1);
      const trays = displayParts.filter(({ size }) => size[0] > 0.1);
      assert.equal(new Set(fruit.map(({ color }) => color)).size, 3);
      assert.equal(trays.length, 3);
      assert.equal(new Set(trays.map((tray) => tray.position[0])).size, 3);
      assert.ok(lifting && placing);
      return;
    }
  }
  assert.fail('the courier did not supply the stall');
});

test('the seller serves the queue before closing and customers deliver the fruit to a household', () => {
  let frame = createStreetSimulation(9, day);
  const seller = frame.residents.find(({ routine }) => routine.marketSeller);
  const orders = [];
  const browsing = new Set();
  const completed = [];
  let queued;
  let closing = false;
  for (let tick = 0; tick < 60 * 70; tick++) {
    const before = frame;
    const localHour = queued === undefined ? 12 : 18;
    frame = advanceStreetSimulation(before, { ...day, localHour });
    const waiters = frame.residents.filter(({ activity }) => activity.kind === 'marketQueue');
    assert.ok(waiters.length <= 1);
    const waiting = waiters[0];
    if (waiting && waiting.distance > 0 && !waiting.stride && !waiting.activity.called) {
      queued = waiting.id;
    }
    for (const person of frame.residents) {
      const { id, activity } = person;
      const hadBag = hasShoppingBag(before.residents[id]);
      const action = residentAction(person, frame.trafficSeconds);
      if (activity.kind === 'local' && action?.browsing > 0.4) {
        browsing.add(id);
      }
      if (!hadBag && hasShoppingBag(person)) {
        assert.ok(browsing.has(id));
        assert.ok(action.shoppingBag);
        assert.equal(frame.market.supply, before.market.supply - 1);
        assert.equal(frame.market.opening, 1);
        assert.ok(isAtStall(frame.residents[seller.id]));
        orders.push(id);
      }
      if (hadBag && !hasShoppingBag(person)) {
        if (activity.kind === 'visit') {
          assert.equal(activity.phase, 'welcome');
          const host = frame.residents[activity.hostId];
          assert.equal(host.activity.kind, 'home');
          assert.equal(host.activity.guestId, id);
          assert.ok(host.activity.welcoming);
          assert.ok(host.activity.hasFruit);
        } else {
          assert.equal(activity.kind, 'home');
          assert.ok(activity.hasFruit);
        }
        completed.push(id);
      }
    }
    if (frame.market.opening < before.market.opening) {
      assert.equal(frame.market.display, 0);
      assert.equal(orders[1], queued);
      closing = true;
    }
    if (closing && frame.residents[seller.id].activity.kind === 'home') {
      assert.equal(frame.market.opening, 0);
      assert.equal(orders.length, 2);
      assert.deepEqual(completed, orders);
      return;
    }
  }
  assert.fail('expected a waiting customer and a completed closing shift');
});

test('a night worker gets out of the taxi once, walks home and turns on the light', () => {
  const morning = { ...day, localHour: 6.6, solarHour: 6.6, daylight: 0 };
  let frame = createStreetSimulation(0, morning);
  const worker = frame.residents.find(({ routine }) => routine.occupation === 'night');
  assert.ok(worker.activity.byTaxi);
  let lastPose;
  let gotOut = false;
  for (let tick = 0; tick < 60 * 100; tick++) {
    frame = advanceStreetSimulation(frame, morning);
    const { activity } = frame.residents[worker.id];
    const occupied = occupiedApartments(frame.residents, frame.trafficSeconds, morning.localHour, morning.weekend);
    if (activity.kind === 'home') {
      assert.ok(occupied & (1 << worker.id));
      assert.ok(gotOut && lastPose);
      return;
    }
    assert.equal(occupied & (1 << worker.id), 0);
    if (activity.kind === 'away') {
      assert.ok(!gotOut);
      continue;
    }
    assert.equal(activity.kind, 'taxiHome');
    const [walker] = frame.walkingResidents.filter(({ id }) => id === worker.id);
    assert.ok(walker);
    if (!gotOut) {
      const car = frame.traffic[1].vehicles.find(({ taxi }) => taxi?.residentId === worker.id);
      assert.equal(car.speed, 0);
      assert.equal(car.taxi.fare, 'dropoff');
      assert.equal(taxiPassengerPose(car.taxi, frame.trafficSeconds), null, 'no anonymous duplicate');
      assert.equal(walker.pose.sit, 1);
      gotOut = true;
    }
    if (lastPose) {
      assert.ok(Math.hypot(walker.pose.x - lastPose.x, walker.pose.z - lastPose.z) < 0.05);
    }
    lastPose = walker.pose;
  }
  assert.fail('the night worker did not reach home');
});

function arrivalFromRedLight(grip) {
  const initial = createStreetSimulation(9, day);
  const [lane, opposite] = initial.traffic;
  const overhang = BUS_HALF_LENGTH - LONGEST_CAR_HALF_LENGTH;
  const distance = STREET_END + CROSSING_X - 1.35 - overhang;
  const bus = { ...findBus(initial.traffic), speed: 0, distance, roadGrip: grip };
  const traffic = [{ ...lane, vehicles: [bus], parked: [] }, opposite];
  let frame = { ...initial, traffic, trafficSeconds: 10, residents: [] };
  const eta = secondsToStop(bus, frame.trafficSeconds);
  for (let tick = 0; tick < 60 * 20; tick++) {
    frame = advanceStreetSimulation(frame, { ...day, grip });
    const moved = findBus(frame.traffic);
    const elapsed = frame.trafficSeconds - 10;
    if (frame.trafficSeconds < 19) {
      assert.equal(moved.speed, 0);
      assert.ok(Math.abs(secondsToStop(moved, frame.trafficSeconds) - eta + elapsed) < 1e-8);
    }
    if (moved.visit.phase === 'stopped') {
      assert.ok(Math.abs(eta - elapsed) < 0.1);
      return eta;
    }
  }
  assert.fail('bus did not reach the stop');
}

test('the bus forecast counts down a red light and allows for grip, acceleration and braking', () => {
  const dry = arrivalFromRedLight(1);
  const wet = arrivalFromRedLight(0.65);
  assert.ok(wet > dry);
});

test('patience remains a personal trait across errands and rain shortens the wait', () => {
  const { residents, traffic } = createStreetSimulation(42, day);
  const bus = { ...findBus(traffic), visit: { phase: 'departed' } };
  const conditions = { ...day, seed: 42, time: 50, bus };
  const resident = residents[9];
  assert.ok(resident.routine.patience > 0.9);
  for (let trip = 0; trip < 6; trip++) {
    const patient = { ...resident, purpose: 'errands', trip };
    const impatient = { ...patient, routine: { ...patient.routine, patience: 0.1 } };
    assert.equal(tiredOfWaiting(patient, 0, conditions), false);
    assert.equal(tiredOfWaiting(impatient, 0, conditions), true);
    assert.equal(tiredOfWaiting(patient, 0, { ...conditions, parkActivity: 0.52 }), true);
  }
});
