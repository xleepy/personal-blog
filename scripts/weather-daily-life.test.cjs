/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { awakeAt, workShiftDay } = loadCanvas('metropolis/routines');
const { commutePose } = loadCanvas('metropolis/commute');
const { streetDepth, SIDEWALK_OUTSIDE, PARK_APRON_OUTSIDE } = loadCanvas('metropolis/street');

const morning = {
  delta: 0.1, daylight: 1, solarHour: 7, localHour: 8.5, localDay: 100, weekend: false,
  reducedMotion: false, grip: 1, parkActivity: 1, raining: false,
};

test('occupations change the departure window, including weekends and the previous night', () => {
  const people = createStreetSimulation(0, morning).residents;
  const roles = new Map(people.map(({ routine }) => [routine.occupation, routine]));
  assert.equal(roles.size, 5);
  const shift = (occupation, hour, weekend = false) => workShiftDay(roles.get(occupation), hour, weekend, 100);
  assert.equal(shift('shopkeeper', 6, true), 100);
  assert.equal(shift('office', 7, true), null);
  assert.equal(shift('office', 7), 100);
  assert.equal(shift('office', 10), null);
  assert.equal(shift('student', 8), null);
  assert.equal(shift('student', 10), 100);
  assert.equal(shift('retired', 8), null);
  assert.equal(shift('night', 4), 99);
  assert.equal(shift('night', 5), null);
  assert.equal(awakeAt(roles.get('night'), 9, false), false);
  const offices = people.filter(({ routine }) => routine.occupation === 'office');
  assert.equal(new Set(offices.map(({ routine }) => routine.wakes)).size, offices.length);
});

test('a full stop sends commuters on foot, everyone reaches work once and returns by bus', () => {
  const rain = { ...morning, grip: 0.78, parkActivity: 0.52, raining: true, seekShelter: true };
  // Five office workers and one shopkeeper commute. The other seller opens the local stall.
  // Only in city 42 are both students already awake.
  const scenarios = [
    { seed: 42, conditions: morning, commuters: new Set([0, 1, 3, 4, 5, 7, 8, 11]) },
    { seed: 42, conditions: rain, commuters: new Set([0, 1, 3, 4, 5, 7, 8, 11]) },
    { seed: 0, conditions: rain, commuters: new Set([1, 5, 7, 9, 10, 11]) },
  ];
  for (const { seed, conditions, commuters } of scenarios) {
    let frame = createStreetSimulation(seed, conditions);
    const seller = frame.residents.find((person) => person.routine.marketSeller);
    assert.equal(seller.activity.kind, 'selling');
    const evening = { ...conditions, localHour: 19 };
    const started = new Set();
    const arrived = new Set();
    const returning = new Set();
    const home = new Set();
    const routes = new Set();
    for (let step = 0; step < 4500; step++) {
      const before = frame;
      const allAtWork = arrived.size === commuters.size;
      frame = advanceStreetSimulation(frame, allAtWork ? evening : conditions);
      for (const person of frame.residents) {
        const { id, activity, lastWorkDay, pendingShift } = person;
        const previous = before.residents[id];
        if (pendingShift !== undefined) {
          assert.equal(pendingShift, morning.localDay);
          assert.equal(lastWorkDay, undefined);
          assert.equal(person.purpose, 'work');
          assert.ok(['out', 'stop', 'shelter', 'commute', 'boarding'].includes(activity.kind));
          started.add(id);
        }
        if (lastWorkDay !== previous.lastWorkDay) {
          assert.ok(started.has(id));
          assert.ok(!arrived.has(id));
          assert.equal(previous.pendingShift, morning.localDay);
          assert.equal(lastWorkDay, morning.localDay);
          assert.equal(activity.kind, 'away');
          routes.add(previous.activity.kind);
          arrived.add(id);
        }
        if (arrived.has(id) && activity.kind === 'alighting') {
          returning.add(id);
        }
        if (arrived.has(id) && activity.kind === 'home') {
          assert.ok(returning.has(id));
          home.add(id);
        }
      }
      if (step > 1800 && home.size === commuters.size) {
        break;
      }
    }
    const expectedRoutes = seed === 42 ? ['boarding', 'commute'] : ['boarding'];
    assert.deepEqual(routes, new Set(expectedRoutes));
    assert.deepEqual(started, commuters);
    assert.deepEqual(arrived, commuters);
    assert.deepEqual(returning, commuters);
    assert.deepEqual(home, commuters);
  }
});

test('a runner passes the dog walker and both finish their current leg when a storm begins', () => {
  let frame = createStreetSimulation(42, morning);
  frame = advanceStreetSimulation(frame, morning);
  const [owner, runner] = frame.parkVisitors;
  assert.equal(owner.kind, 'dog');
  assert.equal(runner.kind, 'run');
  assert.ok(runner.pose.x > owner.pose.x);
  for (let tick = 0; tick < 10; tick++) {
    frame = advanceStreetSimulation(frame, morning);
  }
  const [walking, running] = frame.parkVisitors;
  assert.ok(running.pose.x - runner.pose.x > 1.5 * (walking.pose.x - owner.pose.x));
  for (let tick = 0; tick < 110; tick++) {
    frame = advanceStreetSimulation(frame, morning);
    const [walker, jogger] = frame.parkVisitors;
    for (const other of [walker.pose, walker.dog]) {
      assert.ok(Math.hypot(jogger.pose.x - other.x, jogger.pose.z - other.z) > 0.29);
    }
  }
  assert.ok(frame.parkVisitors[1].pose.x < frame.parkVisitors[0].pose.x);
  const wet = { ...morning, raining: true, grip: 0.64, parkActivity: 0.3 };
  const paused = advanceStreetSimulation(frame, { ...wet, reducedMotion: true });
  assert.deepEqual(paused.parkVisitors, frame.parkVisitors);
  frame = advanceStreetSimulation(frame, wet);
  assert.equal(frame.parkVisitors.length, 2);
  for (let tick = 0; tick < 250; tick++) {
    frame = advanceStreetSimulation(frame, wet);
  }
  assert.equal(frame.parkVisitors.length, 0);
});

test('the walking route merges behind the queue with the body aligned to the path', () => {
  for (let distance = 0.01; distance < 10; distance += 0.05) {
    const { x, z, heading } = commutePose(distance);
    const next = commutePose(distance + 0.001);
    assert.ok(z > streetDepth(x) + SIDEWALK_OUTSIDE);
    assert.ok(z < streetDepth(x) + PARK_APRON_OUTSIDE);
    assert.ok(Math.abs(heading - Math.atan2(z - next.z, next.x - x)) < 0.001);
  }
});

test('turns, gestures and changes of speaker stay gradual over successive frames', () => {
  const day = { ...morning, delta: 1 / 60, localHour: 12, weekend: true };
  let frame = createStreetSimulation(42, day);
  let raised = false;
  let turned = false;
  for (let tick = 0; tick < 60 * 45; tick++) {
    const before = frame;
    frame = advanceStreetSimulation(frame, day);
    for (const walker of frame.walkingResidents) {
      const previous = before.walkingResidents.find(({ id }) => id === walker.id);
      if (!previous) {
        continue;
      }
      const angle = walker.facing - previous.facing;
      assert.ok(Math.abs(angle) < Math.PI / 36, 'less than five degrees per tick');
      turned ||= Math.abs(angle) > 0.08;
      const lift = walker.gesture?.lift ?? 0;
      const prior = previous.gesture?.lift ?? 0;
      assert.ok(Math.abs(lift - prior) < 0.08);
      if (lift > 0 && prior > 0) {
        assert.equal(walker.gesture.leftHand, previous.gesture.leftHand);
        raised ||= lift > 0.45;
      }
    }
  }
  assert.ok(raised && turned);
});
