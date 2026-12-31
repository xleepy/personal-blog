/* eslint-disable @typescript-eslint/no-require-imports -- Step the same city clock as the renderer. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { occupiedApartments, preparingApartments, residentPose } = loadCanvas('metropolis/residents');
const { usingEntrance } = loadCanvas('metropolis/homeVisits');
const { hasShoppingBag } = loadCanvas('metropolis/market');
const { pairId } = loadCanvas('metropolis/relationships');

const day = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 13, localDay: Date.UTC(2026, 5, 20) / 86400000,
  weekend: true, raining: false, grip: 1, parkActivity: 1, reducedMotion: false,
};

function advance(frame, steps, conditions = day) {
  for (let i = 0; i < steps; i++) {
    frame = advanceStreetSimulation(frame, conditions);
  }
  return frame;
}

function atHome(seed, ...ids) {
  const frame = createStreetSimulation(seed, day);
  for (const person of frame.residents) {
    person.activity = { kind: 'away', until: Infinity };
    person.lastWorkDay = undefined;
    person.distance = 0;
    person.stride = 0;
    person.needs.company = 0;
  }
  for (const id of ids) {
    frame.residents[id].activity = { kind: 'home', since: -100, until: 0 };
  }
  return frame;
}

test('hunger recalls the last successful stop, but rest and a due shift take priority', () => {
  const frame = atHome(0, 1);
  const person = frame.residents[1];
  person.needs.hunger = 1;
  for (const place of ['cafe', 'market']) {
    person.usualStop = place;
    assert.equal(advance(frame, 1).residents[1].activity.place, place);
  }
  person.needs.fatigue = 1;
  const resting = advance(frame, 30).residents[1];
  assert.equal(resting.activity.kind, 'home');
  assert.ok(resting.needs.fatigue < 1);
  const weekday = { ...day, localHour: 9, weekend: false };
  assert.equal(advance(frame, 1, weekday).residents[1].purpose, 'work');
});

test('exposure and shelter change comfort on city seconds, including fast playback and pause', () => {
  const frame = atHome(0, 1);
  const person = frame.residents[1];
  person.needs.hunger = 1;
  person.usualStop = 'cafe';
  const hot = { ...day, hot: true };
  const walk = advance(frame, 20, hot);
  const needs = walk.residents[1].needs;
  assert.ok(needs.discomfort > 0);
  assert.deepEqual(advance(frame, 5, { ...hot, speed: 4 }).residents[1].needs, needs);
  assert.deepEqual(advance(walk, 3, { ...day, reducedMotion: true }).residents[1].needs, needs);
  assert.ok(advance(walk, 10).residents[1].needs.discomfort < needs.discomfort);
  assert.equal(person.needs.discomfort, 0);
});

test('a passenger is exposed walking to and from the bus shelter and rests on its bench', () => {
  const rain = {
    ...day, localDay: day.localDay - 1, weekend: false, localHour: 8.5, solarHour: 8.5,
    grip: 0.78, parkActivity: 0.52, raining: true, seekShelter: true,
  };
  const approach = advance(createStreetSimulation(0, rain), 100, rain);
  const walker = approach.residents[5];
  assert.equal(walker.activity.kind, 'shelter');
  assert.equal(residentPose(walker).umbrella, 1);
  const outside = advance(approach, 10, rain);
  assert.ok(outside.residents[5].needs.discomfort > walker.needs.discomfort);

  const bench = advance(outside, 30, rain);
  const seated = bench.residents[5];
  assert.equal(residentPose(seated).sit, 1);
  const resting = advance(bench, 10, rain);
  assert.ok(resting.residents[5].needs.discomfort < seated.needs.discomfort);
  assert.ok(resting.residents[5].needs.fatigue < seated.needs.fatigue);

  const departure = advance(resting, 240, rain);
  const leaving = advance(departure, 10, rain).residents[5];
  assert.equal(leaving.activity.kind, 'shelter');
  assert.ok(leaving.activity.leaving);
  assert.equal(residentPose(leaving).umbrella, 1);
  assert.ok(leaving.needs.discomfort > departure.residents[5].needs.discomfort);
});

test('a lonely friend visits from home and the shared entrance stays busy throughout the welcome', () => {
  const frame = atHome(4470, 0, 8);
  frame.residents[0].needs.company = 1;
  frame.residents[8].activity.until = 100;
  const visit = advance(frame, 150);
  const guest = visit.residents[0];
  assert.equal(guest.activity.phase, 'welcome');
  assert.equal(guest.activity.hostId, 8);
  assert.equal(guest.activity.bringingFruit, false);
  assert.ok(usingEntrance(guest, guest.activity, 9));
  assert.equal(visit.residents[8].activity.guestId, 0);
  assert.equal(frame.residents[8].activity.guestId, undefined);
});

test('a buyer shares fruit at a friend’s home and returns alone after the visit', () => {
  const shopping = advance(createStreetSimulation(531021, day), 350);
  const visitor = shopping.residents[11];
  assert.ok(hasShoppingBag(visitor));
  assert.equal(visitor.usualStop, 'market');
  assert.equal(visitor.activity.hostId, 3);
  assert.equal(shopping.residents[3].activity.guestId, 11);
  const welcome = advance(shopping, 140);
  const { residents, trafficSeconds } = welcome;
  assert.equal(residents[11].activity.phase, 'welcome');
  assert.ok(residentPose(residents[3]) && residentPose(residents[11]));
  assert.ok(preparingApartments(residents, trafficSeconds) & (1 << 3));
  assert.ok(welcome.social.active.some(({ place }) => place === 'door'));
  const inside = advance(welcome, 90);
  assert.equal(inside.residents[11].activity.phase, 'inside');
  assert.ok(inside.residents[3].activity.receiving);
  assert.ok(inside.residents[3].activity.hasFruit);
  assert.equal(residentPose(inside.residents[3]), null);
  assert.equal(residentPose(inside.residents[11]), null);
  const lights = occupiedApartments(inside.residents, inside.trafficSeconds, day.localHour, day.weekend);
  assert.ok(lights & (1 << 3));
  assert.equal(lights & (1 << 11), 0);
  assert.ok(inside.social.memory[pairId(3, 11)].conversations > 0);
  for (const id of [3, 11]) {
    assert.ok(inside.residents[id].needs.hunger < residents[id].needs.hunger);
    assert.ok(inside.residents[id].needs.company < shopping.residents[id].needs.company);
  }
  const returning = advance(inside, 240);
  assert.equal(returning.residents[3].activity.guestId, undefined);
  assert.equal(returning.residents[11].activity.phase, 'return');
  assert.equal(hasShoppingBag(returning.residents[11]), false);
  const home = advance(returning, 160);
  assert.equal(home.residents[11].activity.kind, 'home');
  assert.equal(home.residents[11].activity.hasFruit, false);
});

test('a jump to bedtime frees the host immediately and the buyer keeps the undelivered fruit', () => {
  const shopping = advance(createStreetSimulation(531021, day), 350);
  const night = { ...day, localHour: 2, daylight: 0 };
  const interrupted = advance(shopping, 1, night);
  assert.equal(interrupted.residents[3].activity.guestId, undefined);
  assert.ok(hasShoppingBag(interrupted.residents[11]));
  const returning = advance(interrupted, 155, night);
  assert.equal(returning.residents[11].activity.phase, 'return');
  assert.ok(hasShoppingBag(returning.residents[11]));
  const home = advance(returning, 190, night);
  assert.ok(home.residents[11].activity.hasFruit);
  assert.equal(home.residents[3].activity.hasFruit, shopping.residents[3].activity.hasFruit);
  assert.ok(home.residents[11].activity.asleep);
  const sleeping = advance(home, 20, night);
  assert.equal(sleeping.residents[11].needs.hunger, home.residents[11].needs.hunger);
  const awake = advance(sleeping, 10).residents[11];
  assert.ok(!awake.activity.asleep);
  assert.ok(awake.activity.hasFruit);
  assert.ok(awake.needs.hunger < sleeping.residents[11].needs.hunger);
});

test('only one friend can arrange a welcome at a shared entrance at a time', () => {
  const frame = atHome(4470, 0, 1, 8, 9);
  for (const id of [0, 1]) {
    frame.residents[id].needs.company = 1;
  }
  for (const id of [8, 9]) {
    frame.residents[id].activity.until = 100;
  }
  const { residents } = advance(frame, 50);
  const hosts = residents.filter(({ activity }) => activity.guestId !== undefined);
  assert.equal(hosts.length, 1);
  assert.ok([8, 9].includes(hosts[0].id));
});
