/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street simulation. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');

const { loadCanvas: load } = require('./load-source.cjs');

const fullTraffic = {
  density: 1, bicycleAllowed: false,
  sidewalkWalkers: [], sideStreetWalkers: [], walkingSeconds: 0, walkingRate: 1,
};

test('both side streets join their own lane and cars yield and recycle with lane clearance', () => {
  const street = load('metropolis/street.ts');
  const { advanceCityTraffic, CAR_CLEARANCE, createCityTraffic } = load('metropolis/traffic.ts');
  const { BUS_HALF_LENGTH } = load('metropolis/transit.ts');
  const busOverhang = BUS_HALF_LENGTH - street.LONGEST_CAR_HALF_LENGTH;

  for (const { street: branch } of createCityTraffic()) {
    const { direction, startX, poseAt, length, crossing } = branch;
    const start = poseAt(0);
    const end = poseAt(length);
    const expectedHeading = street.streetHeading(startX, direction);
    assert.equal(start.x, startX);
    assert.equal(start.z, street.streetDepth(start.x) + direction * street.LANE_OFFSET);
    assert.ok(Math.cos(start.heading - expectedHeading) > 0.99999);
    assert.ok((end.z - start.z) * direction > 10);
    assert.ok(crossing.yieldAt < crossing.distance && crossing.distance < crossing.clearAt);
  }

  for (const fps of [12, 24]) {
    let traffic = createCityTraffic();
    const outcomes = new Map(traffic.map(({ street: branch }) =>
      [branch.direction, { yielded: false, returned: false, exits: 0 }]));
    for (let frame = 0; frame < 100 * fps; frame++) {
      const time = 5 + frame / fps;
      const crossingBusy = time < 28;
      const previous = traffic;
      traffic = advanceCityTraffic(traffic, {
        ...fullTraffic,
        signal: street.streetSignal(time), delta: 1 / fps, time, grip: 0.78, daylight: 1,
        seed: 0, crossingBusy: { 1: crossingBusy, [-1]: crossingBusy },
      });
      const activeIds = [];
      for (const [index, { street: branch, vehicles, turning }] of traffic.entries()) {
        const oldTurn = previous[index].turning;
        const outcome = outcomes.get(branch.direction);
        activeIds.push(...vehicles.map(({ id }) => id));
        if (turning) {
          assert.equal(turning.car.direction, branch.direction);
          activeIds.push(turning.car.id);
          if (oldTurn?.car.id !== turning.car.id) {
            outcome.exits++;
          }
          if (crossingBusy) {
            assert.ok(turning.distance <= branch.crossing.yieldAt);
            if (turning.car.speed < 0.02) {
              const pose = branch.poseAt(turning.distance);
              const cos = Math.cos(pose.heading);
              const sin = Math.sin(pose.heading);
              for (const across of [-0.27, 0.27]) {
                const frontX = pose.x + 0.66 * cos + across * sin;
                const frontZ = pose.z - 0.66 * sin + across * cos;
                const curbOffset = (frontZ - street.streetDepth(frontX)) * branch.direction;
                assert.ok(curbOffset < street.STREET_HALF_WIDTH, 'the van stays behind the sidewalk');
              }
              outcome.yielded = true;
            }
          }
        }
        if (oldTurn && turning?.car.id !== oldTurn.car.id) {
          assert.ok(vehicles.some(({ id }) => id === oldTurn.car.id));
          outcome.returned = true;
        }
        const ordered = [...vehicles].sort((a, b) => a.distance - b.distance);
        for (const [index, vehicle] of ordered.entries()) {
          const leader = ordered[(index + 1) % ordered.length];
          const gap = (leader.distance - vehicle.distance + street.STREET_LENGTH) % street.STREET_LENGTH;
          const besideBus = vehicle.kind === 'bus' || leader.kind === 'bus';
          const extra = besideBus ? busOverhang : 0;
          assert.ok(gap >= CAR_CLEARANCE + extra - 1e-7);
        }
      }
      assert.equal(activeIds.length, 12);
      assert.equal(new Set(activeIds).size, activeIds.length);
    }
    for (const [direction, { yielded, returned, exits }] of outcomes) {
      assert.ok(yielded && returned && exits >= 2, `street ${direction} works at ${fps} frames per second`);
    }
  }
});

test('a completed turn stays hidden until both ends of the boulevard entry are clear', () => {
  const { STREET_LENGTH } = load('metropolis/street.ts');
  const { advanceCityTraffic, createCityTraffic, getCarOnSideStreet } = load('metropolis/traffic.ts');
  const [lane] = createCityTraffic();
  const [returning, blocker, ...vehicles] = lane.vehicles;
  const frame = {
    ...fullTraffic,
    delta: 1 / 24, time: 5, signal: 'green', grip: 1, daylight: 1, seed: 0, crossingBusy: { 1: false, [-1]: false },
  };

  for (const distance of [0.05, STREET_LENGTH - 0.05]) {
    const [blocked] = advanceCityTraffic([{
      ...lane, vehicles: [{ ...blocker, distance }, ...vehicles], turning: { car: returning, distance: lane.street.length },
    }], frame);
    assert.equal(blocked.turning?.car.id, returning.id);
    assert.equal(getCarOnSideStreet(blocked), null);
    assert.ok(blocked.vehicles.every((car) => car.id !== returning.id));

    const [rejoined] = advanceCityTraffic([{
      ...blocked, vehicles: blocked.vehicles.map((car) => car.id === blocker.id ? blocker : car),
    }], frame);
    assert.equal(rejoined.turning, null);
    assert.equal(rejoined.vehicles.filter((car) => car.id === returning.id).length, 1);
  }
});

test('both mouths meet the boulevard flush and the zebra lies between sidewalks', (t) => {
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { CityLights } = load('metropolis/cityLights.ts');
  const { JUNCTION_X, SIDE_STREET_HALF_WIDTH, boulevardWalkingHeight } = load('metropolis/sideStreet.ts');
  const { SIDEWALK_Y, STREET_HALF_WIDTH, STREET_Y, streetDepth } = load('metropolis/street.ts');
  const body = new MeshBuilder();
  const asphalt = buildRoadNetwork(body, new CityLights(), new MeshBuilder());
  const geometry = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => {
    geometry.dispose(); asphalt.dispose(); material.dispose();
  });
  const road = [geometry, asphalt].map((layer) => new THREE.Mesh(layer, material));
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const heightAt = (x, outward) => {
    ray.ray.origin.set(x, 0.3, streetDepth(x) + outward);
    return ray.intersectObjects(road)[0]?.point.y;
  };
  const expectHeight = (x, outward, height) => {
    assert.ok(Math.abs(heightAt(x, outward) - height) < 1e-5, 'the rendered surface has the expected height');
  };

  for (const direction of [-1, 1]) {
    const gapBetweenStripes = JUNCTION_X + 0.12;
    expectHeight(gapBetweenStripes, direction * (STREET_HALF_WIDTH - 0.08), STREET_Y);
    expectHeight(gapBetweenStripes, direction * (STREET_HALF_WIDTH + 0.08), STREET_Y);
    expectHeight(gapBetweenStripes, direction * 1.51, STREET_Y);
    expectHeight(JUNCTION_X + 0.24, direction * 1.51, STREET_Y + 0.004);
    expectHeight(JUNCTION_X + SIDE_STREET_HALF_WIDTH + 0.12, direction * 1.51, SIDEWALK_Y);
  }
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  for (const { out, back } of HOME_ROUTES) {
    const door = out.pose(0);
    const otherSide = back.pose(back.length);
    assert.ok(Math.abs(door.x - otherSide.x) > 0.28, 'people can pass at the door');
    for (let distance = 0; distance < out.gate; distance += 0.08) {
      const { x, z } = out.pose(distance);
      assert.ok(Math.abs(heightAt(x, z - streetDepth(x)) - SIDEWALK_Y) < 0.002, 'continuous pavement from the door');
    }
  }
  assert.equal(boulevardWalkingHeight(JUNCTION_X), STREET_Y);
  assert.equal(boulevardWalkingHeight(JUNCTION_X + SIDE_STREET_HALF_WIDTH + 0.12), SIDEWALK_Y);
});

test('the longest turning car stays in the opening as it leaves the boulevard', () => {
  const { cityStreet, parkStreet, JUNCTION_LEFT, JUNCTION_RIGHT } = load('metropolis/sideStreet.ts');
  const { LONGEST_CAR_HALF_LENGTH, LONGEST_CAR_HALF_WIDTH, STREET_HALF_WIDTH, streetDepth } = load('metropolis/street.ts');
  for (const branch of [cityStreet, parkStreet]) {
    assert.ok(branch.crossing.yieldAt > 0.15, 'a long frame still leaves room to yield to walkers');
    let testedEdges = 0;
    for (let distance = 0; distance < 3.8; distance += 0.025) {
      const { x, z, heading } = branch.poseAt(distance);
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      for (const along of [-LONGEST_CAR_HALF_LENGTH, 0, LONGEST_CAR_HALF_LENGTH]) {
        for (const across of [-LONGEST_CAR_HALF_WIDTH, LONGEST_CAR_HALF_WIDTH]) {
          const edgeX = x + along * cos + across * sin;
          const edgeZ = z - along * sin + across * cos;
          const outward = (edgeZ - streetDepth(edgeX)) * branch.direction;
          if (outward <= STREET_HALF_WIDTH + 0.01 || outward >= 3.9) {
            continue;
          }
          testedEdges++;
          assert.ok(edgeX >= JUNCTION_LEFT - 0.01 && edgeX <= JUNCTION_RIGHT + 0.01,
            'no car edge cuts across the sidewalk corner');
        }
      }
    }
    assert.ok(testedEdges > 100);
  }
});

test('a driver chooses once on approach and reacts to the queue ahead', () => {
  const { advanceCityTraffic, createCityTraffic } = load('metropolis/traffic.ts');
  const { STREET_END } = load('metropolis/street.ts');
  const [lane] = createCityTraffic();
  const entry = STREET_END + lane.street.startX;
  const frame = {
    ...fullTraffic,
    delta: 1 / 24, time: 6, signal: 'green', grip: 1, daylight: 1, seed: 0,
    crossingBusy: { 1: false, [-1]: false },
  };
  function approach(speed) {
    const vehicles = lane.vehicles.slice(0, 4).map((car, i) => ({
      ...car, distance: i ? entry + i * 3 : entry - 3, speed: i ? speed : 2,
    }));
    return advanceCityTraffic([{ ...lane, vehicles }], frame)[0];
  }
  const clear = approach(2);
  const slow = approach(0);
  assert.equal(clear.vehicles[0].route, 'straight');
  assert.equal(slow.vehicles[0].route, 'turn');
  const moving = slow.vehicles.map((car) => ({ ...car, speed: 2 }));
  const [committed] = advanceCityTraffic([{ ...slow, vehicles: moving }], frame);
  assert.equal(committed.vehicles[0].route, 'turn');
});

test('the drawn bus has clearance through the open doorway above the boarding step', () => {
  const { createCityTraffic } = load('metropolis/traffic.ts');
  const { BUS_DOOR, BUS_WIDTH } = load('metropolis/transit.ts');
  const { BUS_PARTS, drawVehicle } = load('metropolis/vehicleModels.ts');
  const bus = createCityTraffic()[0].vehicles.find(({ kind }) => kind === 'bus');
  const partsFor = (visit) => {
    const parts = [];
    drawVehicle((center, size) => parts.push({ center, size }), { ...bus, visit }, 0, new THREE.Color('white'));
    assert.equal(parts.length, BUS_PARTS);
    return parts;
  };
  const open = partsFor({ phase: 'stopped', departAt: 12 });
  const closed = partsFor({ phase: 'departed' });
  const contains = (parts, point) => parts.some(({ center, size }) => (
    point.every((coordinate, axis) => Math.abs(coordinate - center[axis]) < size[axis] / 2)
  ));
  for (const along of [-0.11, 0.11]) {
    const doorX = BUS_DOOR.along + along;
    for (const y of [BUS_DOOR.sill + 0.04, BUS_DOOR.header - 0.04]) {
      assert.ok(!contains(open, [doorX, y, BUS_WIDTH / 2 - 0.03]), 'the body leaves an actual recess for boarding');
      assert.ok(!contains(open, [doorX, y, BUS_WIDTH / 2 + 0.019]));
      assert.ok(contains(closed, [doorX, y, BUS_WIDTH / 2 + 0.019]));
    }
  }
});

test('a bus waiting at the red signal keeps its nose clear of the boulevard crosswalk', () => {
  const { CROSSING_X, STREET_END } = load('metropolis/street.ts');
  const { advanceCityTraffic, createCityTraffic, vehicleX } = load('metropolis/traffic.ts');
  const { BUS_HALF_LENGTH } = load('metropolis/transit.ts');
  const [lane] = createCityTraffic();
  const bus = lane.vehicles.find(({ kind }) => kind === 'bus');
  const leader = lane.vehicles.find(({ kind }) => kind === 'car');
  let traffic = [{
    ...lane,
    vehicles: [
      { ...bus, distance: STREET_END + CROSSING_X - 4, speed: 2 },
      { ...leader, distance: STREET_END + CROSSING_X + 13 },
    ],
  }];
  const delta = 1 / 24;
  for (let frame = 0; frame < 4 * 24; frame++) {
    traffic = advanceCityTraffic(traffic, {
      ...fullTraffic,
      delta, time: frame * delta, signal: 'red', grip: 1, daylight: 1, seed: 0, crossingBusy: { 1: false, [-1]: false },
    });
  }
  const stopped = traffic[0].vehicles.find(({ kind }) => kind === 'bus');
  const nose = vehicleX(stopped) + BUS_HALF_LENGTH;
  assert.equal(stopped.speed, 0);
  assert.equal(stopped.visit.phase, 'approaching');
  assert.ok(nose >= CROSSING_X - 1 && nose <= CROSSING_X - 0.54);
});

test('daylight adds sidewalk walkers only when their crossing is available', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const initial = createStreetSimulation();
  const [lane, ...otherLanes] = initial.traffic;
  const { yieldAt, clearAt } = lane.street.crossing;
  const [car, ...vehicles] = lane.vehicles;
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1 };
  // At this walking time, walker 7 is about to reach the park-side crossing.
  const withTurningCar = (distance, sidewalkWalkers = []) => ({
    ...initial,
    walkingSeconds: 38,
    traffic: [{ ...lane, vehicles, turning: { car, distance } }, ...otherLanes],
    sidewalkWalkers,
  });
  const walkerIsVisible = (frame, index) => frame.sidewalkWalkers.some((walker) => walker.index === index);

  const night = advanceStreetSimulation(withTurningCar(clearAt - 0.01), { ...day, delta: 0, daylight: 0 });
  assert.ok(!walkerIsVisible(night, 7));
  const clearing = advanceStreetSimulation(night, day);
  assert.ok(clearing.traffic[0].turning?.distance >= clearAt);
  const entrant = clearing.sidewalkWalkers.find((walker) => walker.index === 7);
  assert.ok(Math.abs(entrant.pose.x) > 41, 'new walkers enter at the edge of the boulevard');
  const blocked = advanceStreetSimulation(withTurningCar(lane.street.crossing.distance), { ...day, delta: 0 });
  assert.ok(!walkerIsVisible(blocked, 7));

  const yielding = advanceStreetSimulation(withTurningCar(yieldAt), day);
  assert.ok(walkerIsVisible(yielding, 7), 'a car at the yield line can still wait for a new walker');
  assert.equal(yielding.traffic[0].turning?.distance, yieldAt);
  const atClearance = advanceStreetSimulation(withTurningCar(clearAt), { ...day, delta: 0 });
  assert.ok(walkerIsVisible(atClearance, 7), 'a car at the clearance point no longer blocks admission');
  const committed = advanceStreetSimulation(withTurningCar(lane.street.crossing.distance, yielding.sidewalkWalkers), day);
  assert.ok(walkerIsVisible(committed, 7), 'a pedestrian already visible stays visible during the turn');
});

test('fast playback follows the same crossings and bus visits as ordinary frames', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1 };
  let normal = createStreetSimulation(0);
  let fast = normal;
  let boarded = false;
  for (let frame = 0; frame < 240; frame++) {
    fast = advanceStreetSimulation(fast, { ...day, speed: 8 });
    for (let i = 0; i < 8; i++) {
      const previous = normal;
      normal = advanceStreetSimulation(normal, day);
      boarded ||= normal.residents.some(({ id, activity }) =>
        activity.kind === 'away' && previous.residents[id].activity.kind === 'boarding');
    }
    assert.deepEqual(fast, normal);
  }
  assert.ok(boarded, 'the comparison covers a completed boarding');
  const slow = advanceStreetSimulation(fast, { ...day, speed: 0.5 });
  assert.deepEqual(slow, advanceStreetSimulation(normal, { ...day, delta: day.delta / 2 }));
  const resumed = advanceStreetSimulation(slow, { ...day, speed: 4, delta: 60 });
  let bounded = slow;
  for (let i = 0; i < 4; i++) {
    bounded = advanceStreetSimulation(bounded, { ...day, delta: 0.1 });
  }
  assert.deepEqual(resumed, bounded);
});

test('the street redraws for weather changes while paused and caps the first resumed step', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1 };
  const moving = advanceStreetSimulation(createStreetSimulation(), day);
  const paused = advanceStreetSimulation(moving, {
    ...day, delta: 60, reducedMotion: true, daylight: 0, grip: 0.78, parkActivity: 0.52,
  });
  assert.equal(paused.trafficSeconds, moving.trafficSeconds);
  assert.equal(paused.walkingSeconds, moving.walkingSeconds);
  assert.equal(paused.traffic, moving.traffic);
  assert.equal(paused.signal, moving.signal);
  assert.deepEqual(paused.sidewalkWalkers, moving.sidewalkWalkers);
  assert.deepEqual(paused.parkWalkers, moving.parkWalkers);
  const manualPause = advanceStreetSimulation(moving, {
    ...day, speed: 0, daylight: 0, grip: 0.78, parkActivity: 0.52,
  });
  assert.deepEqual(manualPause, paused);
  assert.deepEqual(advanceStreetSimulation(moving, { ...day, speed: 8, reducedMotion: true }),
    advanceStreetSimulation(moving, { ...day, delta: 0 }));

  const resumed = advanceStreetSimulation(paused, { ...day, delta: 60 });
  const bounded = advanceStreetSimulation(paused, { ...day, delta: 0.10 });
  assert.deepEqual(resumed, bounded);
  assert.ok(resumed.trafficSeconds > paused.trafficSeconds);
  assert.ok(resumed.walkingSeconds > paused.walkingSeconds);
});

test('the same city replays at different frame rates, including idle redraws and accelerated sunrise', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const night = { reducedMotion: false, raining: false, grip: 1, daylight: 0, solarHour: 3, parkActivity: 1 };
  const sunlightAt = (seconds) => {
    const solarHour = (3 + seconds) % 24;
    const daylight = Number(solarHour >= 6 && solarHour < 19);
    return { solarHour, daylight, weekend: seconds >= 21 };
  };
  function run(fps, speed) {
    let frame = createStreetSimulation(0, night);
    let leftHome = false;
    for (let i = 0; i < 26 * fps / speed; i++) {
      const settings = { ...night, sunlightAt, delta: 1 / fps, speed };
      frame = advanceStreetSimulation(frame, settings);
      leftHome ||= frame.residents[8].activity.kind !== 'home';
      if (fps === 120 && i % 11 === 0) {
        const still = advanceStreetSimulation(frame, { ...settings, speed: 0 });
        assert.deepEqual(still, frame);
        frame = still;
      }
    }
    assert.ok(leftHome, 'a short day still gives the resident time to wake up and leave');
    return frame;
  }
  const expected = run(24, 1);
  assert.deepEqual(run(120, 1), expected);
  assert.deepEqual(run(12, 8), expected);
});

test('sleep gates departures, the night shift stays active and cars rejoin at rush hour', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { occupiedApartments } = load('metropolis/residents.ts');
  const night = { delta: 0.1, speed: 8, reducedMotion: false, raining: false, grip: 1, daylight: 0, solarHour: 3, parkActivity: 1 };
  let frame = createStreetSimulation(0, night);
  const sleeping = frame.residents[1];
  assert.equal(occupiedApartments([sleeping], 5, 3), 0);
  assert.ok(occupiedApartments([sleeping], 5, 19));
  for (let tick = 0; tick < 150; tick++) {
    frame = advanceStreetSimulation(frame, night);
    assert.ok(frame.residents.slice(1).every((p) => p.activity.kind === 'home'));
  }
  assert.ok(frame.traffic.every((lane) => lane.parked.length > 0));
  assert.ok(frame.traffic[0].vehicles.some((vehicle) => vehicle.kind === 'bus'));
  const rush = { ...night, daylight: 1, solarHour: 8 };
  for (let tick = 0; tick < 100; tick++) {
    frame = advanceStreetSimulation(frame, rush);
  }
  assert.ok(frame.traffic.every((lane) => lane.parked.length === 0));
});

test('the first city frame consumes steps queued during loading exactly once', () => {
  const { createStreetPlayback } = load('metropolis/streetSimulation.ts');
  const paused = {
    seed: 4470, steps: 50, delta: 0, reducedMotion: true, daylight: 1, grip: 1, parkActivity: 1, solarHour: 12,
  };
  const advance = createStreetPlayback();
  assert.equal(advance(paused).displaySeconds, 5);
  assert.equal(advance(paused).displaySeconds, 5);
  assert.equal(advance({ ...paused, steps: 51 }).displaySeconds, 5.1);
});

test('playback uses the solar hour from the first frame when the local hour is unavailable', () => {
  const { createStreetPlayback } = load('metropolis/streetSimulation.ts');
  const night = { seed: 0, steps: 0, delta: 0.1, reducedMotion: true, daylight: 0, grip: 1, parkActivity: 1, solarHour: 3 };
  const fallback = createStreetPlayback()(night);
  const local = createStreetPlayback()({ ...night, localHour: 3 });
  assert.deepEqual(fallback.frame.residents, local.frame.residents);
});

test('rush-hour traffic follows the local clock at both weekday boundaries', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const initial = createStreetSimulation();
  const [car] = initial.traffic[0].parked;

  function carRejoins(clock) {
    const next = advanceStreetSimulation(initial, {
      delta: 1 / 60, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1, ...clock,
    });
    return next.traffic[0].vehicles.some(({ id }) => id === car.id);
  }

  for (const [start, end] of [[7, 10], [16, 19]]) {
    assert.equal(carRejoins({ localHour: start - 1 / 60, solarHour: start }), false);
    assert.equal(carRejoins({ localHour: start, solarHour: start - 1 }), true);
    assert.equal(carRejoins({ localHour: end - 1 / 60, solarHour: end }), true);
    assert.equal(carRejoins({ localHour: end, solarHour: end - 1 }), false);
    assert.equal(carRejoins({ localHour: start, solarHour: start - 1, weekend: true }), false);
    assert.equal(carRejoins({ solarHour: start }), true);
  }
});

test('drivers commit on amber and a car just beyond the line still blocks the zebra', () => {
  const { advanceCityTraffic, boulevardCrossingClear, createCityTraffic } = load('metropolis/traffic.ts');
  const { CROSSING_X, STREET_END } = load('metropolis/street.ts');
  const [lane] = createCityTraffic();
  const stopLine = STREET_END + CROSSING_X - 1.35;
  const frame = {
    ...fullTraffic,
    signal: 'amber', time: 8, delta: 1 / 60, grip: 1, daylight: 1, seed: 0,
    crossingBusy: { 1: false, '-1': false },
  };
  function approaching(distance) {
    const car = { ...lane.vehicles[0], distance: stopLine - distance, speed: 2.5 };
    return [{ ...lane, vehicles: [car] }];
  }
  assert.equal(boulevardCrossingClear(approaching(0)), true);
  assert.equal(boulevardCrossingClear(approaching(-0.005)), false);

  let canBrake = approaching(2);
  let tooClose = approaching(0.15);
  for (let tick = 0; tick < 120; tick++) {
    canBrake = advanceCityTraffic(canBrake, frame);
    tooClose = advanceCityTraffic(tooClose, frame);
  }
  assert.ok(Math.abs(canBrake[0].vehicles[0].distance - stopLine) < 1e-6);
  assert.ok(canBrake[0].vehicles[0].speed < 0.001);
  assert.ok(tooClose[0].vehicles[0].distance > stopLine + 3);
});

test('cars and the bus show brake lights during deceleration and release them after the stop', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  for (const grip of [1, 0.65]) {
    let frame = createStreetSimulation(42);
    const braking = new Set();
    let stopped = false;
    let departed = false;
    for (let i = 0; i < 1800; i++) {
      const previous = frame.traffic.flatMap((lane) => lane.vehicles);
      frame = advanceStreetSimulation(frame, {
        delta: 1 / 60, reducedMotion: false, daylight: 1, solarHour: 12, grip, parkActivity: 1, raining: false,
      });
      for (const vehicle of frame.traffic.flatMap((lane) => lane.vehicles)) {
        const before = previous.find(({ id }) => id === vehicle.id);
        const slowingWhileMoving = before !== undefined
          && vehicle.speed > 0
          && before.speed - vehicle.speed > 0.01;
        if (slowingWhileMoving) {
          assert.ok(vehicle.braking);
          braking.add(vehicle.kind);
        }
        if (vehicle.kind !== 'bus') {
          continue;
        }
        if (vehicle.visit.phase === 'stopped') {
          assert.ok(vehicle.braking);
          stopped = true;
        }
        const acceleratingAfterStop = stopped && vehicle.visit.phase === 'departed' && vehicle.speed > before.speed;
        if (acceleratingAfterStop) {
          assert.equal(vehicle.braking, false);
          departed = true;
        }
      }
    }
    assert.deepEqual(braking, new Set(['car', 'bus']));
    assert.ok(stopped && departed);
  }
});
