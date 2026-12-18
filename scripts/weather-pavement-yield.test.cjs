/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');

// A café visitor passes three approaching neighbours. Keep their original
// departure times even now that the two shopkeepers have shifts on Saturday.
function crossingQueue(createStreetSimulation, conditions) {
  const { preference } = loadCanvas('metropolis/choices');
  const frame = createStreetSimulation(59734, conditions);
  for (const id of [7, 8]) {
    const until = frame.trafficSeconds + preference(frame.seed, id, 0, 'departure') * 27;
    // On the first trip resident 7 now visits the market instead of the crossing.
    const trip = id === 7 ? 1 : 0;
    frame.residents[id] = {
      ...frame.residents[id], trip, purpose: 'errands', distance: 0,
      activity: { kind: 'home', since: -Infinity, until },
    };
  }
  return frame;
}

test('a resident steps back, waits for a café visitor, then continues to the crossing', () => {
  const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
  const { streetDepth } = loadCanvas('metropolis/street');
  const conditions = { delta: 1 / 24, grip: 1, daylight: 1, parkActivity: 1, solarHour: 12, localHour: 13, weekend: true };
  let frame = crossingQueue(createStreetSimulation, conditions);
  let initialDistance;
  let sawStep;
  let sawWait;
  let sawReturn;
  let passedDuringWait;
  let resumed;
  let previousOffset = 0;
  for (let tick = 0; tick < 24 * 42; tick++) {
    frame = advanceStreetSimulation(frame, conditions);
    const plan = frame.pavementYields.find(({ waiter, passer }) => waiter === 7 && passer === 1);
    const person = frame.residents[7];
    const waiter = frame.walkingResidents.find(({ id }) => id === 7);
    const visitor = frame.walkingResidents.find(({ id }) => id === 1);
    if (plan) {
      initialDistance ??= person.distance;
      assert.equal(person.activity.kind, 'out');
      assert.equal(person.distance, initialDistance, 'the resident holds their place in the crossing approach');
      assert.ok(waiter && visitor);
      const offset = Math.hypot(waiter.offset.x, waiter.offset.z);
      assert.ok(Math.abs(offset - previousOffset) < 0.045, 'steps are gradual across rendered frames');
      assert.ok(Math.hypot(waiter.pose.x - visitor.pose.x, waiter.pose.z - visitor.pose.z) >= 0.29);
      if (plan.releasedAt !== null) {
        sawReturn ||= offset < previousOffset;
      } else {
        sawStep ||= waiter.pose.stride > 0 && offset > 0.08 && offset > previousOffset;
        sawWait ||= waiter.pose.stride === 0 && offset > 0.29;
        passedDuringWait ||= waiter.pose.stride === 0 && visitor.pose.stride > 0 && visitor.pose.x > waiter.pose.x;
      }
      previousOffset = offset;
    }
    if (waiter && Math.abs(waiter.pose.z - streetDepth(waiter.pose.x)) < 1.05) {
      assert.equal(frame.signal, 'red');
    }
    const resumedCrossingApproach = sawReturn && !plan && person.distance > initialDistance + 0.25;
    if (resumedCrossingApproach) {
      resumed = true;
      break;
    }
  }
  assert.ok(sawStep && sawWait && passedDuringWait && sawReturn && resumed);
});

test('a waiting resident leaves room while a stalled visitor still blocks the route back', () => {
  const { advancePavementYields } = loadCanvas('metropolis/pavementYield');
  const plan = { waiter: 7, passer: 1, direction: 1, from: { x: 0, z: 0 }, to: { x: 0, z: -0.4 }, startedAt: 10, releasedAt: null };
  const waiter = { id: 7, pose: { x: -2.6, z: 2.4 } };
  const stalled = { id: 1, pose: { x: -2.6, z: 2.8 } };
  const context = { previous: [plan], people: [], chatting: [], time: 14 };
  const held = advancePavementYields({ ...context, walking: [waiter, stalled] });
  assert.equal(held[0].releasedAt, null);
  const follower = { ...stalled, id: 8 };
  const returned = advancePavementYields({ ...context, walking: [waiter, follower] });
  assert.equal(returned[0].releasedAt, 14);
  assert.deepEqual(advancePavementYields({ ...context, previous: returned, time: 15, walking: [waiter] }), []);
});

test('residents face the crossing while yielding and rejoin it when the café visitor turns off the pavement', () => {
  const { getCityTime } = loadCanvas('solar');
  const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
  const clock = getCityTime(new Date('2026-06-20T11:00:00Z'), 50.0755, 14.4378, 7200);
  const conditions = { ...clock, delta: 1 / 24, grip: 1, parkActivity: 1, reducedMotion: false, raining: false };
  let frame = crossingQueue(createStreetSimulation, conditions);
  const waiting = new Set();
  const previousHeadings = new Map();
  let startedReturningBeforeSeating = false;
  let resumedBeforeVisitorSettled = false;
  for (let tick = 0; tick < 24 * 28; tick++) {
    frame = advanceStreetSimulation(frame, conditions);
    const visitor = frame.walkingResidents.find(({ id }) => id === 1);
    for (const id of [11, 8]) {
      const { pose } = frame.walkingResidents.find((walker) => walker.id === id) ?? {};
      const plan = frame.pavementYields.find(({ waiter, passer }) => waiter === id && passer === 1);
      if (plan && pose && visitor) {
        const turn = pose.heading - previousHeadings.get(id);
        assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.18, 'the resident turns gradually');
        assert.ok(Math.hypot(pose.x - visitor.pose.x, pose.z - visitor.pose.z) >= 0.29);
        const hasWaitedInPlace = plan.releasedAt === null
          && pose.stride === 0
          && frame.trafficSeconds - plan.startedAt > 0.7;
        if (hasWaitedInPlace) {
          assert.ok(-Math.sin(pose.heading) > 0.5, 'the resident looks toward the road while waiting');
          waiting.add(id);
        }
      }
      if (pose) {
        previousHeadings.set(id, pose.heading);
      }
    }
    if (!waiting.has(8) || !visitor) {
      continue;
    }
    const plan = frame.pavementYields.find(({ waiter }) => waiter === 8);
    if (plan) {
      startedReturningBeforeSeating ||= plan.releasedAt !== null && visitor.pose.sit === 0;
      continue;
    }
    const waiter = frame.walkingResidents.find(({ id }) => id === 8);
    if (waiter && visitor.pose.sit < 1) {
      resumedBeforeVisitorSettled ||= waiter.pose.stride > 0 && Math.cos(waiter.pose.heading) < -0.5;
    }
  }
  assert.deepEqual(waiting, new Set([11, 8]));
  assert.ok(startedReturningBeforeSeating, 'the last resident steps back onto the path when the visitor turns off it');
  assert.ok(resumedBeforeVisitorSettled, 'the last resident moves toward the crossing while the visitor is still sitting down');
});

test('a same-home group keeps moving when one resident yields near the doorway', () => {
  const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
  const settings = { delta: 1 / 30, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1, raining: false, weekend: true };
  let frame = createStreetSimulation(9, settings);
  let sawYield = false;
  for (let tick = 0; tick < 30 * 75; tick++) {
    frame = advanceStreetSimulation(frame, settings);
    for (const plan of frame.pavementYields) {
      const follower = frame.residents[11];
      sawYield ||= plan.waiter === 10 && follower.activity.kind === 'out' && follower.distance < 2;
      assert.ok(frame.trafficSeconds - plan.startedAt < 5, 'a follower must not freeze the head of the crossing queue');
    }
  }
  assert.ok(sawYield);
  assert.ok(frame.residents[11].activity.kind !== 'out' || frame.residents[11].distance > 2);
});
