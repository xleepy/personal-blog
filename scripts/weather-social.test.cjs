/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { relationship } = loadCanvas('metropolis/relationships');
const { gestureFor, speaker } = loadCanvas('metropolis/gestures');
const { findBus } = loadCanvas('metropolis/traffic');
const { homeRoutes, localResidentRoute } = loadCanvas('metropolis/residents');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');
const day = { delta: 0.1, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1, raining: false, weekend: true, reducedMotion: false };
const DEMO_STEPS = 3500;

function firstMeeting(place) {
  let frame = createStreetSimulation(42, day);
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

test('the demo produces all encounters, keeps one partner per person and leaves crossings and doors clear', () => {
  let frame = createStreetSimulation(42, day);
  const seen = new Set();
  const meetings = new Set();
  const last = new Map();
  let localMeeting = false;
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
      const pair = [event.first, event.second].map((id) => frame.residents[id]);
      for (const person of pair) {
        const { id, activity, distance } = person;
        assert.ok(!busy.has(id));
        busy.add(id);
        const prior = last.get(id);
        if (prior && prior.start !== event.start) {
          assert.ok(event.start - prior.time >= 7.99);
        }
        last.set(id, { start: event.start, time: frame.trafficSeconds });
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
          assert.ok(localResidentRoute(id, activity.place, activity.seat).canStopToTalk(distance));
          localMeeting = true;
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
        const [a, b] = pair.map((p) => PARK_ROUTES[p.activity.seat]);
        assert.equal(a.bench, b.bench);
        assert.ok(Math.abs(a.pose(a.seat).x - b.pose(b.seat).x) > 0.29);
      }
    }
  }
  assert.deepEqual(seen, new Set(['bench-talk', 'street-wave', 'street-talk', 'stop-talk', 'street-walk', 'cafe-talk']));
  assert.ok(localMeeting);
  assert.ok(meetings.size > 6);
  assert.deepEqual(Array.from(frame.social.recent), Array.from(meetings).reverse().slice(0, 6));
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
  let slow = createStreetSimulation(42, day);
  let fast = createStreetSimulation(42, day);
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

test('a bus approaching the stop interrupts both speakers without changing their queue positions', () => {
  const { BUS_STOP_DISTANCE } = loadCanvas('metropolis/transit');
  const { frame, event } = firstMeeting('stop');
  const bus = findBus(frame.traffic);
  const approaching = { ...bus, distance: BUS_STOP_DISTANCE - 0.8, speed: 1, visit: { phase: 'approaching' } };
  const traffic = frame.traffic.map((lane) => ({
    ...lane, vehicles: lane.vehicles.map((vehicle) => vehicle === bus ? approaching : vehicle),
  }));
  const next = advanceStreetSimulation({ ...frame, traffic }, { ...day, delta: 1 / 60 });
  assert.ok(!next.social.active.includes(event));
  for (const id of [event.first, event.second]) {
    assert.equal(next.residents[id].activity.kind, 'stop');
    assert.equal(next.residents[id].distance, frame.residents[id].distance);
    assert.ok(next.social.availableAt[id] > next.trafficSeconds);
  }
});
