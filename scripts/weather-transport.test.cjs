/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street simulation. */
const assert = require('node:assert/strict');
const test = require('node:test');

const { loadCanvas: load } = require('./load-source.cjs');

const TICK = 1 / 60;
const DAY = {
  delta: TICK, signal: 'green', time: 5, grip: 1, daylight: 1, seed: 0,
  density: 1, bicycleAllowed: false,
  sidewalkWalkers: [], sideStreetWalkers: [], walkingSeconds: 0, walkingRate: 1,
  crossingBusy: { 1: false, [-1]: false },
};

test('the delivery van yields before the sidewalk, uses the bay and reenters once', () => {
  const { advanceCityTraffic, carBody, createCityTraffic, getCarOnSideStreet, getSidewalkCrossings } = load('metropolis/traffic.ts');
  const { cityDelivery } = load('metropolis/sideStreet.ts');
  const [, city] = createCityTraffic();
  const van = city.vehicles.find((vehicle) => vehicle.kind === 'car' && carBody(vehicle) === 'van');
  assert.ok(van);
  let lane = { ...city, vehicles: [van] };
  let yielded = false;
  let unloadFrames = 0;
  let departed = false;

  for (let tick = 0; tick < 60 * 35; tick++) {
    const crossingBusy = tick < 60 * 4;
    [lane] = advanceCityTraffic([lane], {
      ...DAY, time: DAY.time + tick * TICK, crossingBusy: { 1: false, [-1]: crossingBusy },
    });
    const driving = getCarOnSideStreet(lane);
    if (driving && crossingBusy) {
      assert.ok(driving.distance <= city.street.crossing.yieldAt);
      yielded ||= driving.distance === city.street.crossing.yieldAt;
    }
    if (driving?.delivery?.phase === 'unloading') {
      assert.equal(driving.distance, cityDelivery.stopDistance);
      assert.ok(driving.distance > city.street.crossing.clearAt);
      assert.deepEqual({ ...driving.pose }, { ...cityDelivery.stopPose });
      assert.equal(driving.car.speed, 0);
      assert.equal(getSidewalkCrossings([lane], 1).get(-1).turnCommitted, false);
      unloadFrames++;
    }
    if (driving?.delivery?.phase === 'departed') {
      assert.ok(driving.distance > cityDelivery.stopDistance);
      departed = true;
    }
    if (departed && !lane.turning) {
      break;
    }
  }

  assert.ok(yielded);
  assert.ok(unloadFrames >= 60 * 6 && unloadFrames < 60 * 8);
  assert.ok(departed);
  assert.equal(lane.turning, null);
  assert.deepEqual(Array.from(lane.vehicles, ({ id }) => id), [van.id]);
  assert.equal(lane.vehicles[0].trip, van.trip + 1);
});

test('the delivery van stays within the paved branch when entering and leaving the bay', () => {
  const { cityDelivery, cityStreet, SIDE_STREET_HALF_WIDTH } = load('metropolis/sideStreet.ts');
  const { LONGEST_CAR_HALF_LENGTH, LONGEST_CAR_HALF_WIDTH } = load('metropolis/street.ts');
  const centerline = Array.from({ length: 420 }, (_, index) => cityStreet.roadPoseAt(index * 0.02));

  for (let distance = cityStreet.crossing.clearAt; distance < cityDelivery.stopDistance + 2.2; distance += 0.025) {
    const pose = cityDelivery.poseAt(distance);
    const cos = Math.cos(pose.heading);
    const sin = Math.sin(pose.heading);
    for (const along of [-LONGEST_CAR_HALF_LENGTH, LONGEST_CAR_HALF_LENGTH]) {
      for (const across of [-LONGEST_CAR_HALF_WIDTH, LONGEST_CAR_HALF_WIDTH]) {
        const x = pose.x + along * cos + across * sin;
        const z = pose.z - along * sin + across * cos;
        const paved = centerline.some((center) => Math.hypot(x - center.x, z - center.z) < SIDE_STREET_HALF_WIDTH);
        assert.ok(paved, `corner at ${x}, ${z} stays on the branch at ${distance}`);
      }
    }
  }
});

test('a bicycle shares lane clearance and the red stop, then finishes its lap before retiring', () => {
  const { advanceCityTraffic, CAR_CLEARANCE, createCityTraffic } = load('metropolis/traffic.ts');
  const { CROSSING_X, STREET_END, STREET_LENGTH } = load('metropolis/street.ts');
  const [, city] = createCityTraffic();
  const slot = city.vehicles.at(-1);
  const car = { ...slot, distance: STREET_LENGTH - 0.01 };
  const lane = { ...city, vehicles: [car] };
  const dry = { ...DAY, bicycleAllowed: true };
  const [wetLane] = advanceCityTraffic([lane], DAY);
  const [dryLane] = advanceCityTraffic([lane], dry);
  const [bicycle] = dryLane.vehicles;
  assert.equal(wetLane.vehicles[0].kind, 'car');
  assert.equal(bicycle.kind, 'bicycle');
  assert.equal(bicycle.id, car.id);
  assert.ok(bicycle.distance < 1);

  const stopLine = STREET_END + city.street.direction * CROSSING_X - 1.35;
  const leader = { ...city.vehicles[0], distance: stopLine, speed: 0 };
  let traffic = [{ ...city, vehicles: [{ ...bicycle, distance: stopLine - 3 }, leader] }];
  const red = { ...DAY, signal: 'red' };
  for (let tick = 0; tick < 120; tick++) {
    traffic = advanceCityTraffic(traffic, { ...red, time: red.time + tick * TICK });
  }
  const [waiting] = traffic[0].vehicles;
  assert.equal(waiting.kind, 'bicycle');
  assert.ok(waiting.speed < 0.01);
  assert.ok(stopLine - waiting.distance >= CAR_CLEARANCE - 1e-8);

  const [moving] = advanceCityTraffic([{ ...city, vehicles: [{ ...bicycle, distance: stopLine - 0.01 }] }], red);
  assert.ok(moving.vehicles[0].distance <= stopLine);
  const almostDone = { ...bicycle, distance: STREET_LENGTH - 0.01 };
  const [retired] = advanceCityTraffic([{ ...city, vehicles: [almostDone] }], DAY);
  assert.equal(retired.vehicles[0].kind, 'car');
  assert.equal(retired.vehicles[0].id, bicycle.id);
  assert.ok(retired.vehicles[0].distance < 1);
});

test('dry midday traffic keeps the bicycle slot even after a wet lap retired it', () => {
  const { advanceCityTraffic, createCityTraffic } = load('metropolis/traffic.ts');
  const { STREET_LENGTH } = load('metropolis/street.ts');
  const [, city] = createCityTraffic();
  const slot = city.vehicles.at(-1);
  const lane = { ...city, vehicles: [...city.vehicles.slice(0, -1), { ...slot, distance: STREET_LENGTH - 0.01 }] };
  const midday = { ...DAY, density: 0.82 };
  const dry = { ...midday, bicycleAllowed: true };
  const [wetLane] = advanceCityTraffic([lane], midday);
  const [dryLane] = advanceCityTraffic([lane], dry);
  const [clearedLane] = advanceCityTraffic([wetLane], dry);

  assert.ok(wetLane.parked.some(({ id }) => id === slot.id));
  for (const traffic of [dryLane, clearedLane]) {
    assert.ok(traffic.vehicles.some(({ id, kind }) => id === slot.id && kind === 'bicycle'));
    assert.equal(traffic.parked.length, 0);
    assert.equal(traffic.vehicles.length + Number(traffic.turning !== null), city.vehicles.length);
  }
});
