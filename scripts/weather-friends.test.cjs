/* eslint-disable @typescript-eslint/no-require-imports -- Exercise residents through the production city clock. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { SOCIAL_DEMO_SEED } = loadCanvas('debug');
const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { PARK_ROUTES, STOP_ROUTE } = loadCanvas('metropolis/residentRoutes');
const { homeRoutes, reservedParkSeat, residentPose } = loadCanvas('metropolis/residents');
const { pairId, rememberEncounter } = loadCanvas('metropolis/relationships');
const { hasParkPlans, reservedForOuting } = loadCanvas('metropolis/parkOutings');
const day = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 12, localDay: Date.UTC(2026, 5, 20) / 86_400_000,
  reducedMotion: false, grip: 1, parkActivity: 1, raining: false, weekend: true,
};
const rain = { ...day, grip: 0.78, parkActivity: 0.52, raining: true, seekShelter: true };

function until(frame, check, seconds, conditions = day) {
  const end = frame.trafficSeconds + seconds;
  while (frame.trafficSeconds < end) {
    frame = advanceStreetSimulation(frame, conditions);
    if (check(frame)) {
      return frame;
    }
  }
  assert.fail('Timed out waiting for ' + check);
}

function parkFriends(seats, distances) {
  const initial = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const residents = [3, 5].map((id, index) => {
    const seat = seats[index];
    return {
      ...initial.residents[id], purpose: 'walk',
      distance: distances?.[index] ?? PARK_ROUTES[seat].seat,
      activity: { kind: 'park', seat, restUntil: distances ? null : initial.trafficSeconds + 22 },
    };
  });
  return { ...initial, residents };
}

test('friends who meet by chance on either side of the park leave the bench and walk together', () => {
  for (const seats of [[0, 1], [4, 5]]) {
    const seated = parkFriends(seats);
    const talking = until(seated, (frame) => frame.social.active[0]?.place === 'bench', 10);
    assert.equal(talking.social.outings.length, 0);
    const leaving = until(talking, (frame) => frame.social.outings[0]?.returning, 10);
    assert.ok(!reservedForOuting(seats[0], leaving.social));
    const together = until(leaving, (frame) =>
      frame.residents.every(({ activity }) => Math.abs(activity.alongside) > 0.15), 24);
    assert.equal(together.social.active[0].kind, 'walk');
    const [a, b] = together.walkingResidents.map(({ pose }) => pose);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.28);
    const finished = until(together, (frame) => !frame.social.outings.length, 35);
    assert.ok(finished.residents.every(({ activity }) => activity.kind === 'back'));
  }
});

test('a late return from a shared walk never reclaims a seat another resident now occupies', () => {
  const initial = parkFriends([4, 5]);
  const [leaving, returning] = initial.residents;
  const seated = { ...leaving, id: 0 };
  leaving.activity = { kind: 'out' };
  leaving.distance = homeRoutes(leaving.id).out.length;
  returning.distance = PARK_ROUTES[5].length - 1;
  returning.activity.restUntil = null;
  initial.residents.push(seated);
  initial.social.outings = [{ first: 3, second: 5, bench: 2, returning: true, until: 100 }];
  const next = advanceStreetSimulation(initial, day);
  assert.equal(next.residents[0].activity.kind, 'back');
  assert.equal(next.residents[2].activity.seat, 4);
});

test('friends passing on routes to different benches continue on their own paths and meet later', () => {
  const initial = parkFriends([2, 5], [7.7, PARK_ROUTES[5].length - 8.3]);
  const talking = until(initial, (frame) => frame.social.active[0]?.kind === 'talk', 2);
  const later = until(talking, (frame) => frame.social.postponedOutings.length, 10);
  assert.equal(later.social.outings.length, 0);
  const moving = advanceStreetSimulation(later, day);
  for (const [index, person] of moving.residents.entries()) {
    const before = later.residents[index];
    assert.equal(person.activity.seat, before.activity.seat);
    assert.ok(person.distance > before.distance);
    assert.ok(!person.activity.alongside);
  }
  const ready = until(moving, (frame) => frame.social.outings.length, 80);
  assert.ok(ready.residents.every(({ activity }) => activity.kind === 'home'));
  assert.equal(ready.social.postponedOutings.length, 0);
});

test('a shower frees both seats, friends wait indoors and reserve a dry bench only once', () => {
  const initial = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const planned = until(initial, (frame) => frame.social.outings.length, 40);
  const { first, second, bench } = planned.social.outings[0];
  const wet = advanceStreetSimulation(planned, rain);
  assert.equal(wet.social.outings.length, 0);
  assert.equal(wet.social.postponedOutings.length, 1);
  assert.ok(!reservedForOuting(bench * 2, wet.social));
  assert.ok(hasParkPlans(first, wet.social) && hasParkPlans(second, wet.social));
  const paused = advanceStreetSimulation(wet, { ...day, delta: 50, reducedMotion: true });
  assert.equal(paused.social, wet.social);
  const resumed = until(wet, (frame) => frame.social.outings.length, 35);
  assert.ok(resumed.trafficSeconds >= wet.benchesDryAt);
  assert.equal(resumed.social.postponedOutings.length, 0);
  const renewed = resumed.social.outings[0];
  assert.equal(pairId(renewed.first, renewed.second), pairId(first, second));
  assert.ok(reservedForOuting(renewed.bench * 2, resumed.social));
  const secondShower = advanceStreetSimulation(resumed, rain);
  assert.ok(!hasParkPlans(first, secondShower.social), 'the pair will not wait through another storm');
  const meeting = until(resumed, (frame) => frame.social.active.some((event) =>
    event.place === 'bench' && pairId(event.first, event.second) === pairId(first, second)), 80);
  assert.equal(meeting.social.postponedOutings.length, 0);

  const night = advanceStreetSimulation(wet, { ...rain, daylight: 0 });
  assert.ok(!hasParkPlans(first, night.social));
  const work = advanceStreetSimulation(wet, { ...rain, localHour: 9, weekend: false });
  assert.ok(!hasParkPlans(second, work.social));
  const expired = until(wet, (frame) => !hasParkPlans(first, frame.social), 85, rain);
  assert.equal(expired.social.postponedOutings.length, 0);
});

test('a shower on the way to a shared bench frees the seat and sends both friends home before a retry', () => {
  let frame = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  for (let i = 0; i < 500; i++) {
    frame = advanceStreetSimulation(frame, day);
  }
  const [outing] = frame.social.outings;
  assert.equal(outing.bench, 2);
  assert.equal(reservedParkSeat(frame.residents[5]), 5);
  const home = new Set();
  for (let i = 0; i < 550; i++) {
    const before = residentPose(frame.residents[5]);
    frame = advanceStreetSimulation(frame, i < 50 ? rain : day);
    const after = residentPose(frame.residents[5]);
    if (before && after) {
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.13, 'turn around without jumping lanes');
    }
    const retry = frame.social.outings.find((plan) => plan.first === outing.first && plan.second === outing.second);
    if (retry) {
      assert.ok(retry.resumed);
      assert.deepEqual(home, new Set([3, 5]));
      assert.ok(frame.trafficSeconds >= frame.benchesDryAt);
      return;
    }
    for (const id of [3, 5]) {
      const person = frame.residents[id];
      assert.equal(reservedParkSeat(person), undefined, 'neither friend keeps a seat on the way home');
      if (person.activity.kind === 'home') {
        home.add(id);
      }
    }
  }
  assert.fail('the friends missed their retry after a five-second shower');
});

test('rain during a crossing sends a friend home only once they reach the far pavement', () => {
  const initial = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const route = homeRoutes(3).out;
  const crossing = until(initial, (frame) => {
    const person = frame.residents[3];
    return frame.social.outings.length && person.activity.kind === 'out' && person.distance > route.gate;
  }, 70);
  assert.ok(crossing.residents[3].distance < route.clear);
  let frame = crossing;
  for (let tick = 0; tick < 50; tick++) {
    const previous = frame.residents[3];
    frame = advanceStreetSimulation(frame, rain);
    const person = frame.residents[3];
    assert.equal(frame.social.outings.length, 0);
    if (person.activity.kind === 'back') {
      assert.ok(previous.distance >= route.clear);
      return;
    }
    assert.equal(person.activity.kind, 'out');
    assert.ok(person.distance > previous.distance);
  }
  assert.fail('the crossing never cleared');
});

test('a postponed walk waits for two seats on one bench and leaves occupied seats alone', () => {
  const initial = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const residents = initial.residents.slice(0, 6).map((person) => {
    if ([3, 5].includes(person.id)) {
      return { ...person, activity: { kind: 'home', since: 0, until: 0 } };
    }
    if (person.id === 4) {
      return { ...person, activity: { kind: 'away', until: 100 } };
    }
    const seat = person.id * 2;
    return { ...person, distance: PARK_ROUTES[seat].seat, activity: { kind: 'park', seat, restUntil: 100 } };
  });
  const social = { ...initial.social, postponedOutings: [{ first: 3, second: 5, until: 80 }] };
  const full = advanceStreetSimulation({ ...initial, residents, social }, { ...day, speed: 6 });
  assert.equal(full.social.outings.length, 0);
  assert.equal(full.social.postponedOutings.length, 1);
  const leaving = full.residents.map((person) => {
    if (person.id !== 1) {
      return person;
    }
    return { ...person, distance: PARK_ROUTES[2].leave, activity: { ...person.activity, restUntil: null } };
  });
  const resumed = until({ ...full, residents: leaving }, (frame) => frame.social.outings.length, 1);
  assert.equal(resumed.social.outings[0].bench, 1);
  assert.equal(resumed.social.postponedOutings.length, 0);
});

test('three neighbours remember their group and welcome the same third speaker back', () => {
  const initial = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const residents = initial.residents.slice(0, 4).map((person, index) => ({
    ...person, purpose: 'errands', activity: { kind: 'stop', joinedAt: 0 },
    distance: STOP_ROUTE.queueDistance([1, 2, 0, 3][index]),
  }));
  const previous = {
    first: 0, second: 1, third: 3, place: 'stop', kind: 'talk', turnSeconds: 1.1, start: -35, end: -30,
  };
  function groupAfter(seconds) {
    const memory = rememberEncounter({}, previous, previous.start + seconds);
    const social = { ...initial.social, memory };
    const frame = until({ ...initial, social, residents }, (next) => next.social.active.length, 2);
    const { first, second, third } = frame.social.active[0];
    return new Set([first, second, third]);
  }
  assert.deepEqual(groupAfter(5), new Set([0, 1, 3]));
  assert.deepEqual(groupAfter(1), new Set([0, 1, 2]), 'the third person had no time to join in');
});
