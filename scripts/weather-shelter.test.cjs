/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas: load } = require('./load-source.cjs');

const { getCityAppearance } = load('metropolis/appearance.ts');
const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
const { QUEUE_CAPACITY, SHELTER_BENCH } = load('metropolis/transit.ts');
const { STOP_ROUTE } = load('metropolis/residentRoutes.ts');

function forecast(rainRate, windSpeed) {
  const appearance = getCityAppearance({
    month: 6, latitude: 50, temperature: 15, precipitation: 'rain', rainRate, windSpeed,
  });
  return {
    ...appearance, delta: 1 / 60, reducedMotion: false, daylight: 1, solarHour: 12, localHour: 12,
    snow: { source: 'Prague', initial: 0, changePerSecond: 0, override: null },
  };
}

function firstFrame(settings) {
  return advanceStreetSimulation(createStreetSimulation(42, settings), settings);
}

test('the first frame has fewer background pedestrians after midnight even in reduced motion', () => {
  const day = { ...forecast(0, 0), reducedMotion: true };
  const night = { ...day, daylight: 0, localHour: 3 };
  const counts = ({ sidewalkWalkers, sideStreetWalkers, parkWalkers }) => (
    [sidewalkWalkers.length, sideStreetWalkers.length, parkWalkers.length]
  );
  assert.deepEqual(counts(firstFrame(day)), [9, 6, 2]);
  assert.deepEqual(counts(firstFrame(night)), [2, 1, 0]);
  const brightNight = firstFrame({ ...night, daylight: 1 });
  assert.ok(brightNight.sidewalkWalkers.length < firstFrame(day).sidewalkWalkers.length);
});

test('rain intensity affects foot traffic and wind makes the shelter useful even in drizzle', () => {
  const dry = forecast(0, 0);
  const drizzle = forecast(0.2, 8);
  const wind = forecast(0.2, 40);
  const storm = forecast(6, 40);
  assert.equal(dry.raining, false);
  assert.equal(dry.outfit, 'shirt');
  assert.equal(dry.grip, 1);
  assert.equal(drizzle.seekShelter, false);
  assert.equal(wind.seekShelter, true);
  assert.equal(forecast(6, 0).seekShelter, true);
  assert.ok(wind.parkActivity < drizzle.parkActivity);
  const mild = firstFrame(drizzle);
  const severe = firstFrame(storm);
  assert.ok(severe.walkingSeconds > mild.walkingSeconds, 'people hurry for cover in a downpour');
  assert.ok(severe.sidewalkWalkers[0].time > mild.sidewalkWalkers[0].time);
  assert.ok(severe.sidewalkWalkers.length < mild.sidewalkWalkers.length);
});

test('a passenger waits on the covered bench, joins the back of the queue and boards', () => {
  const storm = { ...forecast(6, 40), localHour: 8, solarHour: 8 };
  const dry = { ...forecast(0, 0), localHour: 8, solarHour: 8 };
  let frame = firstFrame(storm);
  let visitor;
  let seatedAt;
  let queued = false;
  for (let tick = 0; tick < 180 * 60; tick++) {
    const previous = frame;
    frame = advanceStreetSimulation(previous, storm);
    const shelter = frame.residents.filter(({ activity }) => activity.kind === 'shelter');
    const queue = frame.residents.filter(({ activity }) => activity.kind === 'stop');
    assert.ok(shelter.length <= 1);
    assert.ok(queue.length + shelter.length <= QUEUE_CAPACITY);
    if (visitor === undefined && shelter.length) {
      visitor = shelter[0].id;
      const clearing = advanceStreetSimulation(frame, dry);
      assert.equal(clearing.residents[visitor].activity.kind, 'stop');
    }
    if (visitor === undefined) {
      continue;
    }
    if (queued) {
      if (frame.residents[visitor].activity.kind === 'boarding') {
        return;
      }
      continue;
    }
    const { pose } = frame.walkingResidents.find(({ id }) => id === visitor);
    const before = previous.walkingResidents.find(({ id }) => id === visitor);
    assert.ok(Math.hypot(pose.x - before.pose.x, pose.z - before.pose.z) < 0.05);
    for (const other of frame.walkingResidents) {
      if (other.id !== visitor) {
        assert.ok(Math.hypot(pose.x - other.pose.x, pose.z - other.pose.z) > 0.22, 'the return path stays clear');
      }
    }
    if (pose.sit === 1 && seatedAt === undefined) {
      seatedAt = frame.trafficSeconds;
      assert.equal(pose.umbrella, 0);
      assert.equal(pose.stride, 0);
      assert.ok(Math.hypot(pose.x - SHELTER_BENCH.x, pose.z - SHELTER_BENCH.z) < 1e-6);
      const paused = advanceStreetSimulation(frame, { ...storm, delta: 60, reducedMotion: true });
      assert.deepEqual(paused.residents, frame.residents);
      const clearing = advanceStreetSimulation(frame, dry);
      assert.equal(clearing.residents[visitor].activity.leaving, true);
    }
    const passenger = queue.find(({ id }) => id === visitor);
    if (passenger) {
      assert.ok(frame.trafficSeconds - seatedAt > 5);
      assert.equal(passenger.distance, STOP_ROUTE.sidewalkEntry);
      assert.equal(passenger.activity.joinedAt, null);
      assert.ok(queue.length > 1);
      assert.ok(queue.every(({ distance }) => distance >= passenger.distance));
      assert.equal(pose.umbrella, 1);
      queued = true;
    }
  }
  assert.fail('the passenger should board a bus');
});
