/* eslint-disable @typescript-eslint/no-require-imports -- Exercise shopping through the production city clock. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { chooseLocalPlace, localResidentRoute, reservedLocalPlace } = loadCanvas('metropolis/localVisits');
const { hasShoppingBag } = loadCanvas('metropolis/market');
const { residentAction } = loadCanvas('metropolis/residentMotion');
const { drawStreetServices } = loadCanvas('metropolis/streetServices');
const { market, LOCAL_EXIT_CLEARANCE } = loadCanvas('metropolis/residentRoutes');
const { STREET_END } = loadCanvas('metropolis/street');

const day = {
  daylight: 1, solarHour: 12, localHour: 13, weekend: true, delta: 0.1,
  reducedMotion: false, parkActivity: 1, raining: false, grip: 1,
};

function stallColors(frame) {
  const colors = [];
  drawStreetServices([], frame.trafficSeconds, {
    market: frame.market,
    place: (actor) => (position, size, color) => {
      if (actor.x === market.shopCenter && actor.z === market.front) {
        colors.push(color);
      }
    },
  });
  return colors;
}

test('low stock prompts an early turn signal, without taking a reserved turn from another driver', () => {
  function vanRoute({ supply, trip, distanceToTurn, reserved }) {
    const frame = createStreetSimulation(531021, day);
    frame.market.supply = supply;
    const { vehicles, street } = frame.traffic[1];
    const entry = STREET_END + street.startX * street.direction;
    const van = vehicles.find((vehicle) => vehicle.body === 'van');
    van.trip = trip;
    van.distance = entry - distanceToTurn;
    if (reserved) {
      const leader = vehicles.find((vehicle) => vehicle.kind === 'car' && vehicle !== van && !vehicle.taxi);
      leader.distance = entry - 1;
      leader.route = 'turn';
    }
    const next = advanceStreetSimulation(frame, day);
    return next.traffic[1].vehicles.find(({ id }) => id === van.id).route;
  }
  assert.equal(vanRoute({ supply: 1, trip: 1, distanceToTurn: 7 }), 'delivery');
  assert.equal(vanRoute({ supply: 0, trip: 1, distanceToTurn: 4, reserved: true }), 'straight');
  assert.notEqual(vanRoute({ supply: 3, trip: 1, distanceToTurn: 4 }), 'delivery');
  assert.equal(vanRoute({ supply: 3, trip: 0, distanceToTurn: 4 }), 'delivery');
});

function emptyCounter(patience) {
  let frame = createStreetSimulation(42, day);
  for (let tick = 0; tick < 100; tick++) {
    frame = advanceStreetSimulation(frame, day);
    if (frame.market.opening === 1 && frame.traffic[1].turning?.delivery?.phase === 'unloading') {
      break;
    }
  }
  assert.equal(frame.market.opening, 1);
  assert.equal(frame.traffic[1].turning?.delivery?.phase, 'unloading');
  const buyer = frame.residents[9];
  const activity = { kind: 'local', place: 'market', restUntil: frame.trafficSeconds + 3 };
  const distance = localResidentRoute(buyer, activity).stopAt;
  const customer = {
    ...buyer, purpose: 'market', activity, distance, stride: 0, routine: { ...buyer.routine, patience },
  };
  const residents = frame.residents.map((person) => person === buyer ? customer : person);
  return { ...frame, residents, market: { ...frame.market, display: 0, supply: 0 } };
}

test('a patient buyer waits for the courier and takes just one tray after it is displayed', () => {
  let frame = emptyCounter(0.9);
  const sign = stallColors(frame);
  assert.equal(sign.length, 2);
  for (let tick = 0; tick < 40; tick++) {
    frame = advanceStreetSimulation(frame, day);
  }
  const buyer = frame.residents[9];
  assert.ok(residentAction(buyer, frame.trafficSeconds)?.waiting > 3);
  assert.equal(frame.market.supply, 0);
  const paused = advanceStreetSimulation(frame, { ...day, delta: 60, reducedMotion: true });
  assert.equal(paused.residents[9], buyer);
  for (let tick = 0; tick < 60; tick++) {
    const previous = frame;
    frame = advanceStreetSimulation(frame, day);
    if (hasShoppingBag(frame.residents[9])) {
      assert.ok(previous.market.display >= 1);
      assert.equal(frame.market.supply, 2);
      assert.ok(stallColors(frame).every((color) => !sign.includes(color)));
      return;
    }
  }
  assert.fail('the waiting buyer left without fruit');
});

test('a sold-out stall redirects new trips until a real delivery is on its way', () => {
  const frame = emptyCounter(0.1);
  const buyer = frame.residents[9];
  const patient = { ...buyer, routine: { ...buyer.routine, patience: 0.9 } };
  const choose = (person, traffic) =>
    chooseLocalPlace(person, [], { ...day, seed: frame.seed, market: frame.market, traffic }, 'market');
  assert.equal(choose(buyer, frame.traffic).place, 'cafe');
  assert.equal(choose(patient, []).place, 'cafe');
  assert.equal(choose(patient, frame.traffic).place, 'market');
  let next = frame;
  for (let tick = 0; tick < 20; tick++) {
    next = advanceStreetSimulation(next, day);
  }
  assert.ok(next.residents[9].distance > buyer.distance);
  assert.equal(hasShoppingBag(next.residents[9]), false);
});

test('a delayed delivery cannot keep a customer or the shopkeeper at the stall indefinitely', () => {
  let frame = advanceStreetSimulation(emptyCounter(1), day);
  const buyer = frame.residents[9];
  assert.ok(buyer.activity.waitingSince !== undefined);
  const [outside, city] = frame.traffic;
  frame = { ...frame, traffic: [outside, { ...city, turning: null }] };
  for (let tick = 0; tick < 300; tick++) {
    frame = advanceStreetSimulation(frame, { ...day, localHour: 18 });
    if (frame.residents[9].activity.kind === 'home') {
      break;
    }
  }
  assert.equal(frame.market.supply, 0);
  assert.equal(frame.market.opening, 0);
  assert.equal(hasShoppingBag(frame.residents[9]), false);
  assert.equal(frame.residents[9].activity.kind, 'home');
});

test('a guest backs away from the stall before walking forward to a friend', () => {
  const demo = { ...day, localDay: Date.UTC(2026, 5, 20) / 86400000, delta: 1 / 60 };
  let frame = createStreetSimulation(531021, demo);
  let steppedBack = false;
  for (let tick = 0; tick < 40 * 60; tick++) {
    const previous = frame;
    frame = advanceStreetSimulation(frame, demo);
    const guest = frame.residents[11];
    if (guest.activity.kind !== 'visit' || !hasShoppingBag(guest) || !guest.stride) {
      continue;
    }
    const before = previous.walkingResidents.find(({ id }) => id === guest.id).pose;
    const { pose } = frame.walkingResidents.find(({ id }) => id === guest.id);
    const step = (pose.x - before.x) * Math.cos(pose.heading) - (pose.z - before.z) * Math.sin(pose.heading);
    if (step < 0) {
      assert.ok(pose.phase < before.phase, 'foot timing follows the backward step');
      steppedBack = true;
    }
    if (guest.distance >= LOCAL_EXIT_CLEARANCE) {
      assert.ok(steppedBack && step > 0 && pose.phase > before.phase);
      return;
    }
  }
  assert.fail('the guest did not leave the stall');
});

test('a guest taking fruit to a friend clears the counter before the next customer steps up', () => {
  const activity = { kind: 'visit', phase: 'approach', bringingFruit: true };
  const guest = { activity, distance: 0 };
  assert.equal(reservedLocalPlace(guest).place, 'market');
  assert.equal(residentAction(guest, 0).shoppingBag, true);
  assert.equal(reservedLocalPlace({ ...guest, distance: LOCAL_EXIT_CLEARANCE }), undefined);
  const welcomed = { ...guest, activity: { ...activity, phase: 'welcome' } };
  assert.equal(hasShoppingBag(welcomed), false);
  const missed = { ...guest, activity: { ...activity, phase: 'return' } };
  assert.ok(hasShoppingBag(missed));
  assert.equal(reservedLocalPlace(missed), undefined);
});
