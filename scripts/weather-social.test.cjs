/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { DEFAULT_DEBUG_SETTINGS, SOCIAL_DEMO_SEED, getDebugTime, getDebugWeather, getTimePresets } = loadCanvas('debug');
const { getSolarVisuals } = loadCanvas('solar');
const { getCityAppearance } = loadCanvas('metropolis/appearance');
const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { participants } = loadCanvas('metropolis/interactions');
const { relationship } = loadCanvas('metropolis/relationships');
const { gestureFor, speaker } = loadCanvas('metropolis/gestures');
const { findBus } = loadCanvas('metropolis/traffic');
const { localResidentRoute } = loadCanvas('metropolis/localVisits');
const { homeRoutes } = loadCanvas('metropolis/residents');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');
const settings = { ...DEFAULT_DEBUG_SETTINGS, date: '2026-06-20', time: 'midday', weather: 'clear', temperature: 22 };
const weather = getDebugWeather(null, settings);
const prague = [weather.latitude, weather.longitude];
const sky = getDebugTime(settings, getSolarVisuals(new Date(settings.date), ...prague), getTimePresets(settings.date, ...prague));
const day = {
  ...getCityAppearance({ ...weather, month: sky.calendarMonth, precipitation: 'none' }),
  daylight: sky.daylight, solarHour: sky.solarHour, localHour: sky.localHour, localDay: sky.localDay,
  delta: 0.1, weekend: sky.weekend, reducedMotion: false,
};
const DEMO_STEPS = 3500;

function firstMeeting(place) {
  let frame = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  for (let step = 0; step < DEMO_STEPS; step++) {
    frame = advanceStreetSimulation(frame, day);
    const event = frame.social.active.find((item) => item.place === place);
    if (event) {
      return { frame, event };
    }
  }
  assert.fail(`expected a meeting at ${place} during the demo`);
}

test('relationships are mutual and personal traits persist across trips and weather', () => {
  const a = createStreetSimulation(42, day);
  const b = createStreetSimulation(42, { ...day, raining: true, daylight: 0 });
  const kinds = new Set();
  for (const person of a.residents) {
    assert.deepEqual(person.routine, b.residents[person.id].routine);
    for (const other of a.residents) {
      if (person.id === other.id) {
        continue;
      }
      const bond = relationship(42, person.id, other.id);
      assert.equal(bond, relationship(42, other.id, person.id));
      kinds.add(bond);
    }
  }
  assert.equal(kinds.size, 4);
  assert.equal(relationship(42, 0, 1), 'neighbors');
});

test('a doorstep welcome waits for both neighbours to be free before handing over the fruit', () => {
  const initial = createStreetSimulation(2, day);
  const buyer = initial.residents[1];
  const purchase = { kind: 'local', place: 'market', restUntil: initial.trafficSeconds + 0.68, shoppingBag: true };
  const guest = {
    ...buyer, purpose: 'market', activity: purchase, distance: localResidentRoute(buyer, purchase).stopAt, stride: 0,
  };
  // The host greets another neighbour on the last steps home, just before the buyer leaves the stall.
  const neighbours = [9, 11].map((id, index) => ({
    ...initial.residents[id], purpose: 'errands', activity: { kind: 'back' }, stride: 1,
    distance: homeRoutes(id).back.length - [0.45, 1.08][index],
  }));
  let frame = { ...initial, residents: [guest, ...neighbours] };
  for (let i = 0; i < 6; i++) {
    frame = advanceStreetSimulation(frame, day);
  }
  assert.equal(frame.social.recent[0].kind, 'wave');
  const freeAt = frame.social.availableAt[9];
  assert.ok(freeAt > frame.trafficSeconds);
  for (let i = 0; i < 90; i++) {
    frame = advanceStreetSimulation(frame, day);
    const host = frame.residents[1].activity;
    if (frame.trafficSeconds < freeAt) {
      assert.ok(!host.welcoming && !host.hasFruit);
    }
    const greeting = frame.social.active.find((event) => event.place === 'door');
    if (greeting) {
      assert.ok(greeting.start >= freeAt);
      assert.ok(greeting.end - greeting.start >= 2.5);
      assert.equal(host.guestId, guest.id);
      assert.ok(host.hasFruit);
      return;
    }
  }
  assert.fail('the friends did not meet after the previous greeting');
});

test('the demo produces all encounters, keeps one meeting per person and leaves crossings and doors clear', () => {
  let frame = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  const seen = new Set();
  const meetings = new Set();
  const last = new Map();
  let groupMeeting = false;
  for (let i = 0; i < DEMO_STEPS; i++) {
    const before = frame;
    frame = advanceStreetSimulation(frame, day);
    const busy = new Set();
    const seats = frame.residents
      .filter((p) => p.activity.kind === 'park' && p.distance < PARK_ROUTES[p.activity.seat].leave)
      .map((p) => p.activity.seat);
    assert.equal(new Set(seats).size, seats.length);
    for (const event of frame.social.active) {
      seen.add(event.place + '-' + event.kind);
      meetings.add(event);
      const group = [frame.residents[event.first], frame.residents[event.second]];
      if (event.third !== undefined) {
        assert.equal(event.kind, 'talk');
        assert.ok(event.place === 'street' || event.place === 'stop');
        group.push(frame.residents[event.third]);
        groupMeeting = true;
      }
      for (const person of group) {
        const { id, activity, distance } = person;
        assert.ok(!busy.has(id));
        busy.add(id);
        const prior = last.get(id);
        if (prior && prior.event !== event && event.start - prior.time < 7.99) {
          const samePair = prior.event.first === event.first && prior.event.second === event.second;
          const seated = event.place === 'cafe' || event.place === 'bench';
          const continuation = prior.event.kind === 'wave' && seated;
          const returning = event.kind === 'walk' && prior.event.place === 'bench'
            && frame.social.outings.some((outing) => outing.returning && outing.first === event.first);
          assert.ok(samePair && (continuation || returning), 'new encounters wait for the full cooldown');
        }
        last.set(id, { event, time: frame.trafficSeconds });
        if (activity.kind === 'out') {
          assert.ok(distance < homeRoutes(id).out.gate);
        }
        if (activity.kind === 'back') {
          assert.ok(distance > homeRoutes(id).back.clear);
        }
        if (event.place === 'cafe') {
          assert.equal(activity.kind, 'local');
          assert.notEqual(activity.restUntil, null);
        } else if (activity.kind === 'local') {
          assert.ok(localResidentRoute(person, activity).canStopToTalk(distance));
        }
        if (event.place === 'stop') {
          assert.equal(activity.kind, 'stop');
          assert.notEqual(activity.joinedAt, null);
          assert.equal(person.stride, 0);
          assert.notEqual(findBus(frame.traffic).visit.phase, 'stopped');
        }
        const isOngoingStreetTalk = event.place === 'street'
          && event.kind === 'talk'
          && event.start < frame.trafficSeconds;
        if (isOngoingStreetTalk) {
          assert.equal(distance, before.residents[id].distance);
        }
      }
      if (event.place === 'bench') {
        const [a, b] = group.map((p) => PARK_ROUTES[p.activity.seat]);
        assert.equal(a.bench, b.bench);
        assert.ok(Math.abs(a.pose(a.seat).x - b.pose(b.seat).x) > 0.29);
      }
    }
  }
  assert.deepEqual(seen, new Set([
    'bench-talk', 'street-wave', 'street-talk', 'stop-talk', 'street-walk', 'cafe-talk', 'door-talk',
  ]));
  assert.ok(groupMeeting);
  assert.ok(meetings.size > 6);
  assert.deepEqual(Array.from(frame.social.recent), Array.from(meetings).reverse().slice(0, 6));
});

test('a local visitor chats only on the open stretch between the door and the shop', () => {
  let frame = createStreetSimulation(9, day);
  let conversation;
  for (let step = 0; step < 1800; step++) {
    const before = frame;
    frame = advanceStreetSimulation(frame, day);
    if (conversation && !frame.social.active.includes(conversation)) {
      return;
    }
    for (const event of frame.social.active) {
      if (event.kind !== 'talk' || event.place !== 'street') {
        continue;
      }
      for (const id of participants(event)) {
        const person = frame.residents[id];
        const { activity, distance } = person;
        if (activity.kind !== 'local') {
          continue;
        }
        conversation = event;
        assert.ok(localResidentRoute(person, activity).canStopToTalk(distance));
        if (event.start < frame.trafficSeconds) {
          assert.equal(before.residents[id].distance, distance);
        }
      }
    }
  }
  assert.fail('expected a completed chat outside the shops');
});

test('a shared bench conversation alternates gestures, freezes on pause and ends when rain empties the bench', () => {
  const { frame, event } = firstMeeting('bench');
  const walker = frame.walkingResidents.find(({ id }) => id === event.first);
  const gesture = (time) => gestureFor(walker, frame.walkingResidents, [event], time);
  assert.equal(speaker(event, event.start + 0.5), event.first);
  assert.equal(speaker(event, event.start + 1.7), event.second);
  assert.ok(gesture(event.start + 0.5).lift > 0);
  assert.ok(gesture(event.start + 1.7).nod > 0);
  assert.equal(advanceStreetSimulation(frame, { ...day, speed: 0 }).social, frame.social);
  const speaking = advanceStreetSimulation(frame, { ...day, speed: 5 });
  const paused = advanceStreetSimulation(speaking, { ...day, reducedMotion: true });
  assert.equal(paused.walkingResidents, speaking.walkingResidents);
  const wet = advanceStreetSimulation(frame, { ...day, raining: true, parkActivity: 0.52 });
  assert.ok(!wet.social.active.includes(event));
});

test('accelerated and ordinary frames produce the same social history, including short greetings', () => {
  let slow = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  let fast = createStreetSimulation(SOCIAL_DEMO_SEED, day);
  for (let i = 0; i < 80; i++) {
    fast = advanceStreetSimulation(fast, { ...day, speed: 8 });
    for (let step = 0; step < 8; step++) {
      slow = advanceStreetSimulation(slow, day);
    }
    assert.deepEqual(fast.social, slow.social);
  }
});

test('residents hurry past each other during the local evening commute', () => {
  const initial = createStreetSimulation(8);
  function greeting(clock) {
    const next = advanceStreetSimulation(initial, { ...day, speed: 8, weekend: false, ...clock });
    return next.social.active[0].kind;
  }

  assert.equal(greeting({ localHour: 16, solarHour: 15 }), 'wave');
  assert.equal(greeting({ localHour: 19, solarHour: 18 }), 'talk');
});

test('a bus approaching the stop interrupts the whole group without changing their queue positions', () => {
  const { BUS_STOP_DISTANCE } = loadCanvas('metropolis/transit');
  const { frame, event } = firstMeeting('stop');
  const bus = findBus(frame.traffic);
  const approaching = { ...bus, distance: BUS_STOP_DISTANCE - 0.8, speed: 1, visit: { phase: 'approaching' } };
  const traffic = frame.traffic.map((lane) => ({
    ...lane, vehicles: lane.vehicles.map((vehicle) => vehicle === bus ? approaching : vehicle),
  }));
  const next = advanceStreetSimulation({ ...frame, traffic }, { ...day, delta: 1 / 60 });
  assert.ok(!next.social.active.includes(event));
  assert.notEqual(event.third, undefined);
  for (const id of [event.first, event.second, event.third]) {
    assert.equal(next.residents[id].activity.kind, 'stop');
    assert.equal(next.residents[id].distance, frame.residents[id].distance);
    assert.ok(next.social.availableAt[id] > next.trafficSeconds);
  }
});
