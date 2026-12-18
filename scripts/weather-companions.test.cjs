/* eslint-disable @typescript-eslint/no-require-imports -- Exercise social life through the production frame step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { pairId, relationship, rememberEncounter } = loadCanvas('metropolis/relationships');
const { localResidentRoute, reservedLocalPlace } = loadCanvas('metropolis/localVisits');
const { homeRoutes, reservedParkSeat } = loadCanvas('metropolis/residents');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');

const day = {
  daylight: 1, solarHour: 12, localHour: 13, weekend: true, delta: 0.1,
  reducedMotion: false, parkActivity: 1, raining: false, grip: 1,
};

test('a visitor releases a place after stepping clear, before returning home', () => {
  for (const visit of [{ place: 'cafe', seat: 0 }, { place: 'cafe', seat: 1 }, { place: 'market' }]) {
    const path = localResidentRoute({ id: 0, purpose: visit.place }, visit);
    const activity = { kind: 'local', ...visit, restUntil: null };
    const at = (distance) => reservedLocalPlace({ id: 0, activity, distance });
    const booking = visit.place === 'market' ? visit : { ...visit, leaving: false };
    const departing = visit.place === 'market' ? visit : { ...visit, leaving: true };
    assert.deepEqual({ ...at(0) }, booking);
    assert.deepEqual({ ...at(path.stopAt) }, booking);
    assert.deepEqual({ ...at(path.stopAt + 0.18) }, departing);
    assert.equal(at(path.stopAt + 0.46), undefined);
  }
  for (const [seat, route] of PARK_ROUTES.entries()) {
    const activity = { kind: 'park', seat, restUntil: null };
    assert.equal(reservedParkSeat({ activity, distance: route.seat }), seat);
    assert.equal(reservedParkSeat({ activity, distance: route.leave }), undefined);
  }
});

test('a neighbor at the café changes a market trip only while still there', () => {
  const initial = createStreetSimulation(2, day);
  const [visitor, neighbor] = initial.residents;
  const ready = { ...visitor, activity: { kind: 'home', since: 0, until: 0 } };
  function choice(visit, pastStop = 0) {
    const path = localResidentRoute({ id: neighbor.id, purpose: visit.place }, visit);
    const restUntil = pastStop > 0 ? null : 100;
    const guest = {
      ...neighbor, purpose: visit.place, distance: path.stopAt + pastStop,
      activity: { kind: 'local', ...visit, restUntil },
    };
    const next = advanceStreetSimulation({ ...initial, residents: [ready, guest] }, { ...day, delta: 1 / 60 });
    return next.residents[0].activity;
  }

  const joined = choice({ place: 'cafe', seat: 1 });
  assert.equal(joined.place, 'cafe');
  assert.equal(joined.seat, 0);
  assert.equal(choice({ place: 'cafe', seat: 1 }, 0.2).place, 'market');
  assert.equal(choice({ place: 'market' }).kind, 'out', 'an occupied market does not trigger a second choice');
});

test('workers staying at home before a shift do not reserve the first park seats', () => {
  const initial = createStreetSimulation(6, { ...day, localHour: 8.5, weekend: false, localDay: 100 });
  const visitors = initial.residents.filter(({ activity }) => activity.kind === 'park');
  assert.deepEqual(new Set(visitors.map(({ id }) => id)), new Set([2, 9]));
  assert.deepEqual(new Set(visitors.map(({ activity }) => activity.seat)), new Set([2, 3]));
});

test('a visitor prefers a shared bench only if the neighbor will still be seated after the turn', () => {
  const tick = { ...day, delta: 1 / 60 };
  const initial = createStreetSimulation(2, tick);
  const [visitor, neighbor] = initial.residents;
  const arriving = {
    ...visitor, purpose: 'errands', activity: { kind: 'out' }, distance: homeRoutes(visitor.id).out.length,
  };
  function chooseBench(restUntil) {
    const seated = {
      ...neighbor, purpose: 'walk', activity: { kind: 'park', seat: 0, restUntil }, distance: PARK_ROUTES[0].seat,
    };
    return advanceStreetSimulation({ ...initial, residents: [arriving, seated] }, tick);
  }

  let frame = chooseBench(100);
  assert.equal(frame.residents[0].activity.seat, 1);
  for (let i = 0; i < 60 * 25 && frame.residents[0].activity.restUntil === null; i++) {
    frame = advanceStreetSimulation(frame, tick);
  }
  assert.equal(frame.walkingResidents.find(({ id }) => id === visitor.id).pose.sit, 1);
  const arrival = frame.trafficSeconds;
  assert.equal(chooseBench(arrival + tick.delta).residents[0].activity.seat, 1);
  assert.equal(chooseBench(arrival).residents[0].activity.seat, 4);
});

test('a new visitor can choose a vacated bench while the previous visitor is still in the park', () => {
  const initial = createStreetSimulation(7, day);
  const seated = PARK_ROUTES.map((route, seat) => ({
    ...initial.residents[seat], purpose: 'walk', distance: route.seat,
    activity: { kind: 'park', seat, restUntil: 100 },
  }));
  const visitor = initial.residents[seated.length];
  const arriving = {
    ...visitor, purpose: 'errands', activity: { kind: 'out' },
    distance: homeRoutes(visitor.id).out.length - 0.001,
  };
  const arrive = (guests) => advanceStreetSimulation(
    { ...initial, residents: [...guests, arriving] },
    { ...day, delta: 1 / 60 },
  );
  assert.notEqual(arrive(seated).residents[visitor.id].activity.kind, 'park');
  const departing = {
    ...seated[0], activity: { kind: 'park', seat: 0, restUntil: null }, distance: PARK_ROUTES[0].leave + 1,
  };
  const next = arrive([departing, ...seated.slice(1)]);
  assert.equal(next.residents[0].activity.kind, 'park');
  assert.equal(next.residents[visitor.id].activity.kind, 'park');
  assert.equal(next.residents[visitor.id].activity.seat, 0);
});

test('acquaintances share the two café chairs, face the table and finish their conversation', () => {
  const { cafeFurniture } = loadCanvas('metropolis/streetFurniture');
  const { storefrontSite } = loadCanvas('metropolis/buildings');
  const { left, right, table } = cafeFurniture(storefrontSite(3));
  let frame = createStreetSimulation(0, day);
  let conversation;
  const speakers = new Set();
  for (let i = 0; i < 500; i++) {
    frame = advanceStreetSimulation(frame, day);
    const active = frame.social.active.find((event) => event.place === 'cafe');
    if (!active && conversation) {
      break;
    }
    if (!active) {
      continue;
    }
    conversation = active;
    const { first, second } = active;
    assert.notEqual(relationship(frame.seed, first, second, frame.social.memory), 'strangers');
    const visitors = frame.walkingResidents.filter(({ id }) => id === first || id === second);
    assert.equal(visitors.length, 2);
    assert.deepEqual(new Set(visitors.map(({ pose }) => pose.x)), new Set([left.x, right.x]));
    for (const { id, pose, facing, gesture } of visitors) {
      assert.equal(pose.sit, 1);
      assert.equal(pose.z, table.z);
      assert.ok(Math.cos(facing) * (table.x - pose.x) > 0);
      if (gesture?.lift > 0.1) {
        speakers.add(id);
      }
    }
  }
  assert.ok(conversation);
  assert.equal(speakers.size, 2);
  assert.ok(frame.trafficSeconds >= conversation.end);
});

test('a companion waits for the other, matches their pace and returns to their own path', () => {
  const initial = createStreetSimulation(42, day);
  // Give the leader a half-step head start on the long shared trail.
  const residents = initial.residents.map((person) => {
    if (person.id !== 0 && person.id !== 11) {
      return person;
    }
    const seat = person.id === 0 ? 4 : 5;
    const distance = person.id === 0 ? 6.6 : 6.1;
    return { ...person, distance, purpose: 'walk', activity: { kind: 'park', seat, restUntil: null } };
  });
  let frame = { ...initial, residents };
  let walk;
  let waited = false;
  let together = 0;
  for (let i = 0; i < 500; i++) {
    const before = frame;
    frame = advanceStreetSimulation(frame, day);
    walk ??= frame.social.active.find((event) => event.kind === 'walk');
    if (!walk) {
      continue;
    }
    const { first, second } = walk;
    const a = frame.residents[first];
    const b = frame.residents[second];
    if (frame.trafficSeconds >= walk.end) {
      assert.equal(Math.abs(a.activity.alongside), 0);
      assert.equal(Math.abs(b.activity.alongside), 0);
      break;
    }
    const stepA = a.distance - before.residents[first].distance;
    const stepB = b.distance - before.residents[second].distance;
    assert.ok(stepA >= 0 && stepB >= 0);
    const joining = frame.trafficSeconds - walk.start < 1;
    waited ||= joining && Math.min(stepA, stepB) === 0 && Math.max(stepA, stepB) > 0.05;
    const visitors = frame.walkingResidents.filter(({ id }) => id === first || id === second);
    const [left, right] = visitors.map(({ pose }) => pose);
    const dx = left.x - right.x;
    const dz = left.z - right.z;
    assert.ok(Math.hypot(dx, dz) > 0.28);
    const ahead = dx * Math.cos(left.heading) - dz * Math.sin(left.heading);
    const sideways = dx * Math.sin(left.heading) + dz * Math.cos(left.heading);
    const sideBySide = Math.abs(ahead) < 0.14 && Math.abs(sideways) > 0.3;
    if (sideBySide && stepA > 0 && Math.abs(stepA - stepB) < 0.001) {
      together += stepA;
    }
  }
  assert.ok(walk && frame.trafficSeconds >= walk.end);
  assert.ok(waited);
  assert.ok(together > 0.4);
});

test('a real conversation introduces strangers and their shared history survives other encounters', () => {
  const saturday = { ...day, localDay: Date.UTC(2026, 5, 20) / 86_400_000 };
  let frame = createStreetSimulation(4470, saturday);
  let introduction;
  for (let i = 0; i < 2400; i++) {
    frame = advanceStreetSimulation(frame, saturday);
    introduction ??= frame.social.active.find(({ first, second }) =>
      relationship(frame.seed, first, second, frame.social.memory) === 'strangers',
    );
    if (introduction && !frame.social.recent.includes(introduction)) {
      break;
    }
  }
  assert.ok(introduction);
  assert.ok(!frame.social.recent.includes(introduction));
  const { first, second } = introduction;
  const { memory } = frame.social;
  assert.equal(relationship(frame.seed, first, second), 'strangers');
  assert.equal(relationship(frame.seed, second, first, memory), 'acquaintances');
  const pair = pairId(first, second);
  assert.equal(memory[pair].conversations, 1);
  const later = frame.trafficSeconds + 30;
  const greeting = { first, second, kind: 'wave', place: 'street', start: later, end: later + 1.4 };
  const wave = rememberEncounter(memory, greeting, greeting.end);
  const meeting = { ...introduction, first: second, second: first, start: later + 30, end: later + 35 };
  const reunited = rememberEncounter(wave, meeting, meeting.end);
  assert.equal(relationship(frame.seed, first, second, reunited), 'acquaintances');
  const last = { ...introduction, start: later + 60, end: later + 66 };
  const friends = rememberEncounter(reunited, last, last.end);
  assert.equal(relationship(frame.seed, second, first, friends), 'friends');
  assert.equal(memory[pair].conversations, 1, 'earlier frames keep the old relationship');
});

test('a guest waits for a chair beside a neighbour but gives up if both stay occupied', () => {
  const town = createStreetSimulation(2, day);
  const [guest, left, right] = town.residents;
  const ready = { ...guest, activity: { kind: 'home', since: 0, until: 0 } };
  const seated = (person, seat, restUntil) => {
    const activity = { kind: 'local', place: 'cafe', seat, restUntil };
    return { ...person, activity, purpose: 'cafe', distance: localResidentRoute(person, activity).stopAt };
  };
  const arrive = (freeAt) => advanceStreetSimulation({
    ...town, residents: [ready, seated(left, 0, 100), seated(right, 1, freeAt)],
  }, day);
  let frame = arrive(town.trafficSeconds + 1);
  assert.equal(frame.residents[0].activity.kind, 'home');
  assert.ok(frame.residents[0].activity.waitForCafeUntil > frame.trafficSeconds);
  // A chat can prolong the first guest's stay. The departing guest keeps
  // the chair until they have stepped clear of the table.
  for (let i = 0; i < 140 && frame.residents[0].activity.kind === 'home'; i++) {
    frame = advanceStreetSimulation(frame, day);
  }
  assert.equal(reservedLocalPlace(frame.residents[2]), undefined);
  assert.equal(frame.residents[0].activity.place, 'cafe');
  assert.equal(frame.residents[0].activity.seat, 1);
  frame = arrive(100);
  for (let i = 0; i < 145; i++) {
    frame = advanceStreetSimulation(frame, day);
  }
  assert.equal(frame.residents[0].activity.kind, 'out');
});
