/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the frame callback with real R3F uniform handling. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
const { applyProps } = require('@react-three/fiber');

function load(name, overrides = {}) {
  const filename = path.join(__dirname, '../src/components/canvas', name);
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, require: (id) => overrides[id]
    ?? (id.startsWith('.') ? load(path.join(path.dirname(name), `${id}.ts`), overrides) : require(id)) }, { filename });
  return exports;
}

test('city outfits and ground snow follow forecasts and the local winter', () => {
  const { getCityAppearance } = load('metropolis/appearance.ts');
  const preview = (overrides = {}) => getCityAppearance({
    month: 11, latitude: 50, temperature: 0, condition: 'clear', precipitation: 'none', ...overrides,
  });
  assert.equal(preview().snowCover, true);
  assert.equal(preview().holidaySeason, true);
  assert.equal(preview().outfit, 'coat');
  assert.equal(preview({ month: 1 }).holidaySeason, false);
  assert.equal(preview({ temperature: 0.1 }).snowCover, false);
  assert.equal(preview({ temperature: undefined }).snowCover, false);
  assert.equal(preview({ latitude: -34 }).snowCover, false);
  assert.equal(preview({ latitude: -34, month: 6 }).snowCover, true);
  const rain = preview({ condition: 'rain', precipitation: 'rain' });
  assert.equal(rain.outfit, 'raincoat');
  assert.equal(rain.snowCover, false);
  assert.equal(rain.grip, 0.78);
  const snow = preview({ month: 2, condition: 'snow', precipitation: 'snow' });
  assert.equal(snow.snowCover, true);
  assert.equal(snow.grip, 0.66);
  const rainAndFog = preview({ condition: 'fog', precipitation: 'rain' });
  assert.equal(rainAndFog.grip, 0.57);
  assert.equal(rainAndFog.outfit, 'raincoat');
  assert.equal(rainAndFog.parkActivity, 0.52);
});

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
        signal: street.streetSignal(time), delta: 1 / fps, time, grip: 0.78, daylight: 1,
        crossingBusy: { 1: crossingBusy, [-1]: crossingBusy },
      });
      const activeIds = [];
      for (const [index, { street: branch, vehicles, turning }] of traffic.entries()) {
        const oldTurn = previous[index].turning;
        const outcome = outcomes.get(branch.direction);
        activeIds.push(...vehicles.map(({ id }) => id));
        if (turning) {
          assert.equal(turning.car.direction, branch.direction);
          activeIds.push(turning.car.id);
          if (oldTurn?.car.id !== turning.car.id) outcome.exits++;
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
          assert.ok(gap >= CAR_CLEARANCE + (besideBus ? busOverhang : 0) - 1e-7);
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
    delta: 1 / 24, time: 5, signal: 'green', grip: 1, daylight: 1, crossingBusy: { 1: false, [-1]: false },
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
  const { JUNCTION_X, SIDE_STREET_HALF_WIDTH, boulevardWalkingHeight } = load('metropolis/sideStreet.ts');
  const { SIDEWALK_Y, STREET_HALF_WIDTH, STREET_Y, streetDepth } = load('metropolis/street.ts');
  const body = new MeshBuilder();
  buildRoadNetwork(body, new MeshBuilder());
  const geometry = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => { geometry.dispose(); material.dispose(); });
  const mesh = new THREE.Mesh(geometry, material);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const heightAt = (x, outward) => {
    ray.ray.origin.set(x, 0.3, streetDepth(x) + outward);
    return ray.intersectObject(mesh)[0]?.point.y;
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
          if (outward <= STREET_HALF_WIDTH + 0.01 || outward >= 3.9) continue;
          testedEdges++;
          assert.ok(edgeX >= JUNCTION_LEFT - 0.01 && edgeX <= JUNCTION_RIGHT + 0.01,
            'no car edge cuts across the sidewalk corner');
        }
      }
    }
    assert.ok(testedEdges > 100);
  }
});

test('passengers board in order, keep their place during reduced motion and refill for the next bus visit', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { vehicleX } = load('metropolis/traffic.ts');
  const { SIDEWALK_Y, boulevardVehiclePose, streetDepth } = load('metropolis/street.ts');
  const { BUS_DOOR, BUS_STOP, BUS_STOP_DISTANCE, BUS_WIDTH } = load('metropolis/transit.ts');
  const busIn = (frame) => frame.traffic[0].vehicles.find(({ kind }) => kind === 'bus');
  for (const { fps, grip } of [{ fps: 12, grip: 0.66 }, { fps: 24, grip: 1 }]) {
    let frame = createStreetSimulation();
    const settings = { delta: 1 / fps, reducedMotion: false, grip, daylight: 1, parkActivity: 1 };
    let arrivals = 0;
    let departures = 0;
    let wraps = 0;
    let order = [];
    let pausedMidBoarding = false;
    const refilling = new Set();
    const steppedThroughDoor = new Set();
    for (let tick = 0; tick < fps * 220 && departures < 2; tick++) {
      const previous = busIn(frame);
      const previousPassengers = frame.busStopPassengers;
      frame = advanceStreetSimulation(frame, settings);
      const bus = busIn(frame);
      const passengers = frame.busStopPassengers;
      assert.equal(bus.id, previous.id);
      assert.notEqual(frame.traffic[0].turnId, bus.id);
      for (const { pose } of passengers) {
        for (const walker of frame.sidewalkWalkers.filter(({ walker }) => walker.sidewalk === BUS_STOP.direction)) {
          const x = walker.pose.x;
          const z = streetDepth(x) + walker.sidewalkOffset;
          assert.ok(Math.hypot(pose.x - x, pose.z - z) > 0.22, 'passing pedestrians have room beside the queue');
        }
      }
      if (bus.visit.phase === 'stopped') {
        assert.equal(bus.distance, BUS_STOP_DISTANCE);
        assert.ok(Math.abs(vehicleX(bus) + BUS_DOOR.along - BUS_STOP.x) < 1e-8);
        assert.equal(bus.speed, 0);
        assert.equal(bus.braking, true);
        if (previous.visit.phase !== 'stopped') {
          arrivals++;
          assert.equal(bus.visit.departAt, frame.trafficSeconds + BUS_STOP.dwellSeconds);
          assert.equal(passengers.length, 3);
          order = [3];
          steppedThroughDoor.clear();
        }
        const parked = boulevardVehiclePose(vehicleX(bus), bus.direction);
        const cos = Math.cos(parked.heading);
        const sin = Math.sin(parked.heading);
        for (const { index, pose } of passengers) {
          if (pose.height <= SIDEWALK_Y + 0.008) continue;
          const dx = pose.x - parked.x;
          const dz = pose.z - parked.z;
          assert.ok(Math.abs(dx * cos - dz * sin - BUS_DOOR.along) < 1e-8);
          assert.ok(pose.height <= parked.height + BUS_DOOR.sill);
          steppedThroughDoor.add(index);
          if (!pausedMidBoarding && pose.stride > 0) {
            const paused = advanceStreetSimulation(frame, { ...settings, delta: 60, reducedMotion: true, grip: 0.57 });
            assert.equal(paused.trafficSeconds, frame.trafficSeconds);
            assert.equal(busIn(paused), bus);
            assert.deepEqual(paused.busStopPassengers, passengers);
            pausedMidBoarding = true;
          }
        }
        const expectedIndices = Array.from({ length: passengers.length }, (_, i) => 3 - passengers.length + i);
        assert.deepEqual(Array.from(passengers, ({ index }) => index), expectedIndices);
        if (order.at(-1) !== passengers.length) {
          order.push(passengers.length);
          const boarded = previousPassengers[0];
          const dx = boarded.pose.x - parked.x;
          const dz = boarded.pose.z - parked.z;
          assert.ok(dx * sin + dz * cos < BUS_WIDTH / 2 - BUS_DOOR.recess,
            'a passenger disappears only after reaching behind the door recess');
          if (passengers.length === 0) assert.ok(bus.visit.departAt - frame.trafficSeconds > 0.4);
        }
      } else if (previous.visit.phase === 'stopped') {
        assert.equal(bus.visit.phase, 'departed');
        assert.ok(frame.trafficSeconds >= previous.visit.departAt);
        assert.deepEqual(order, [3, 2, 1, 0]);
        assert.equal(steppedThroughDoor.size, 3);
        departures++;
      }
      if (bus.visit.phase === 'departed') assert.equal(passengers.length, 0);
      if (bus.distance < previous.distance) {
        wraps++;
        assert.equal(bus.visit.phase, 'approaching');
        assert.equal(passengers.length, 0);
      }
      if (wraps && bus.visit.phase === 'approaching') refilling.add(passengers.length);
    }
    assert.equal(arrivals, 2);
    assert.equal(departures, 2);
    assert.equal(wraps, 1);
    assert.ok(pausedMidBoarding);
    assert.deepEqual([...refilling], [0, 1, 2, 3]);
  }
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
    ...lane, nextTurnAt: Infinity,
    vehicles: [
      { ...bus, distance: STREET_END + CROSSING_X - 4, speed: 2 },
      { ...leader, distance: STREET_END + CROSSING_X + 13 },
    ],
  }];
  const delta = 1 / 24;
  for (let frame = 0; frame < 4 * 24; frame++) {
    traffic = advanceCityTraffic(traffic, {
      delta, time: frame * delta, signal: 'red', grip: 1, daylight: 1, crossingBusy: { 1: false, [-1]: false },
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
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1 };
  // At this walking time, walker 7 is about to reach the park-side crossing.
  const withTurningCar = (distance, sidewalkWalkers = []) => ({
    ...initial,
    walkingSeconds: 38,
    traffic: [{ ...lane, vehicles, turning: { car, distance } }, ...otherLanes],
    sidewalkWalkers,
  });
  const walkerIsVisible = (frame, index) => frame.sidewalkWalkers.some((walker) => walker.index === index);

  const nearlyClear = withTurningCar(clearAt - 0.01);
  const night = advanceStreetSimulation(nearlyClear, { ...day, delta: 0, daylight: 0 });
  assert.ok(!walkerIsVisible(night, 7));
  const clearing = advanceStreetSimulation(night, day);
  assert.ok(clearing.traffic[0].turning?.distance >= clearAt);
  assert.ok(!walkerIsVisible(clearing, 7), 'the walker is admitted based on the crossing at the start of the frame');
  assert.ok(walkerIsVisible(clearing, 6) && walkerIsVisible(clearing, 8), 'unaffected walkers can appear immediately');
  const cleared = advanceStreetSimulation(clearing, day);
  assert.ok(walkerIsVisible(cleared, 7), 'the walker appears after the car clears the crossing');

  const yielding = advanceStreetSimulation(withTurningCar(yieldAt), day);
  assert.ok(walkerIsVisible(yielding, 7), 'a car at the yield line can still wait for a new walker');
  assert.equal(yielding.traffic[0].turning?.distance, yieldAt);
  const atClearance = advanceStreetSimulation(withTurningCar(clearAt), { ...day, delta: 0 });
  assert.ok(walkerIsVisible(atClearance, 7), 'a car at the clearance point no longer blocks admission');
  const committed = advanceStreetSimulation(withTurningCar(lane.street.crossing.distance, cleared.sidewalkWalkers), day);
  assert.ok(walkerIsVisible(committed, 7), 'a pedestrian already visible stays visible during the turn');
});

test('the street redraws for weather changes while paused and caps the first resumed step', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1 };
  const moving = advanceStreetSimulation(createStreetSimulation(), day);
  const paused = advanceStreetSimulation(moving, {
    ...day, delta: 60, reducedMotion: true, daylight: 0, grip: 0.78, parkActivity: 0.52,
  });
  assert.equal(paused.trafficSeconds, moving.trafficSeconds);
  assert.equal(paused.walkingSeconds, moving.walkingSeconds);
  assert.equal(paused.traffic, moving.traffic);
  assert.equal(paused.signal, moving.signal);
  assert.ok(paused.sidewalkWalkers.length < moving.sidewalkWalkers.length);
  assert.ok(paused.parkWalkerCount < moving.parkWalkerCount);

  const resumed = advanceStreetSimulation(paused, { ...day, delta: 60 });
  const bounded = advanceStreetSimulation(paused, { ...day, delta: 0.10 });
  assert.deepEqual(resumed, bounded);
  assert.ok(resumed.trafficSeconds > paused.trafficSeconds);
  assert.ok(resumed.walkingSeconds > paused.walkingSeconds);
});

test('park walkers pause and turn around on their path', () => {
  const { WALK_RAMP } = load('metropolis/street.ts');
  const { PARK_WALKERS, parkPathDepth, parkWalkerPose } = load('metropolis/parkRoutes.ts');
  const walk = PARK_WALKERS[0];
  const arrives = (walk.end - walk.start) / walk.pace + WALK_RAMP - walk.offset;
  const waiting = parkWalkerPose(walk, arrives + walk.rest / 2);
  assert.equal(waiting.stride, 0);
  assert.equal(waiting.x, walk.end);
  assert.ok(Math.abs(waiting.z - parkPathDepth(walk.end) - walk.laneOffset) < 1e-8);
  const leaving = parkWalkerPose(walk, arrives + walk.rest + 0.5);
  assert.ok(leaving.stride > 0 && leaving.x < walk.end);
  assert.ok(Math.abs(leaving.z - parkPathDepth(leaving.x) - walk.laneOffset) < 1e-8);
});

test('walkers sharing a park path stay apart through passing and reversals', () => {
  const { PARK_WALKERS, parkPathDepth, gardenPathDepth, parkWalkerPose } = load('metropolis/parkRoutes.ts');
  for (const [pathName, depth, halfWidth] of [['park', parkPathDepth, 0.51], ['garden', gardenPathDepth, 0.58]]) {
    const walks = PARK_WALKERS.filter((walk) => walk.path === pathName);
    for (let frame = 0; frame < 100 * 24; frame++) {
      const poses = walks.map((walk) => parkWalkerPose(walk, frame / 24));
      for (const [index, first] of poses.entries()) {
        assert.ok(Math.abs(first.z - depth(first.x)) + 0.12 <= halfWidth, 'the walker stays on the pavement');
        for (const second of poses.slice(index + 1)) {
          assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0.22, 'walkers keep their distance');
        }
      }
    }
  }
});

test('pedestrians cover both side streets on the rendered pavement through their reversals', (t) => {
  const { SIDE_STREET_WALKS, sideStreetWalkerPose } = load('metropolis/sideStreetWalkers.ts');
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { WALK_RAMP } = load('metropolis/street.ts');
  const body = new MeshBuilder();
  buildRoadNetwork(body, new MeshBuilder());
  const geometry = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => { geometry.dispose(); material.dispose(); });
  const mesh = new THREE.Mesh(geometry, material);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.1);
  assert.equal(new Set(SIDE_STREET_WALKS.map(({ street }) => street.direction)).size, 2);
  for (const walk of SIDE_STREET_WALKS) {
    const { start, end, pace, rest, offset, street } = walk;
    assert.ok(start > street.sidewalkStart && end < street.roadLength);
    const leg = (end - start) / pace + WALK_RAMP + rest;
    const farPause = leg * 3 - rest * 0.5 - offset;
    assert.equal(sideStreetWalkerPose(walk, farPause).stride, 0);
    assert.ok(sideStreetWalkerPose(walk, farPause + rest + 0.2).stride > 0);
    for (let sample = 0; sample < 40; sample++) {
      const pose = sideStreetWalkerPose(walk, sample * 2 * leg / 40);
      ray.ray.origin.set(pose.x, pose.height + 0.05, pose.z);
      const surface = ray.intersectObject(mesh)[0]?.point.y;
      assert.ok(Math.abs(surface - pose.height) < 0.002, 'feet follow the raised pavement');
    }
  }
  for (let time = 0; time < 80; time += 0.5) {
    const poses = SIDE_STREET_WALKS.map((walk) => sideStreetWalkerPose(walk, time));
    for (const [index, first] of poses.entries()) {
      for (const second of poses.slice(index + 1)) {
        assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0.32, 'walkers have room to pass');
      }
    }
  }
});

test('a full street scene fits all vehicle parts and pedestrian umbrellas', (t) => {
  let step;
  const cleanups = [];
  const { StreetActivity } = load('metropolis/StreetActivity.tsx', {
    react: {
      useRef: (current) => ({ current }),
      useState: (initialize) => [initialize()],
      useEffect: (effect) => { cleanups.push(effect()); },
    },
    '@react-three/fiber': { useFrame: (callback) => { step = callback; } },
  });
  const scene = StreetActivity({
    tint: new THREE.Color('white'), headlamps: 0, grip: 1, outfit: 'raincoat', daylight: 1, parkActivity: 1, reducedMotion: false,
  });
  const material = new THREE.MeshBasicMaterial();
  t.after(() => { for (const cleanup of cleanups) cleanup?.(); material.dispose(); });
  const [actors, umbrellas] = scene.props.children.map(({ props }) => {
    const [geometry, , capacity] = props.args;
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    const setMatrixAt = mesh.setMatrixAt.bind(mesh);
    mesh.setMatrixAt = (index, matrix) => {
      assert.ok(index < capacity, 'the painter cannot write a part beyond the instance buffer');
      setMatrixAt(index, matrix);
    };
    props.ref.current = mesh;
    return mesh;
  });
  step(null, 1 / 24);
  assert.ok(actors.count > 420, 'parts written: ' + actors.count + ', canopies: ' + umbrellas.count);
  assert.equal(umbrellas.count, 15, 'the curb queue wears raincoats');
});

function createSkySimulation(t) {
  let frame, cursor = 0, mounted = false;
  const slots = [], materials = [], cleanups = [], draws = [];
  const slot = (initialize) => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initialize();
    return slots[index];
  };
  const previousTarget = new THREE.WebGLRenderTarget();
  t.after(() => {
    for (const cleanup of cleanups) cleanup?.();
    for (const material of materials) material.dispose();
    previousTarget.dispose();
  });
  let boundTarget = previousTarget;
  const gl = {
    extensions: { has: () => true },
    getDrawingBufferSize: (size) => size.set(3024, 1506),
    getRenderTarget: () => boundTarget,
    setRenderTarget: (target) => { boundTarget = target; },
    render: (scene, camera) => draws.push({ scene, camera, target: boundTarget }),
  };
  const { SkyDome } = load('SkyDome.tsx', {
    react: {
      useRef: (value) => slot(() => ({ current: value })),
      useState: (initialize) => [slot(() => typeof initialize === 'function' ? initialize() : initialize)],
      useMemo: (initialize) => initialize(),
      useEffect: (effect) => { if (!mounted) cleanups.push(effect()); },
    },
    '@react-three/fiber': {
      useThree: (select) => select({ gl, invalidate: () => {} }),
      useFrame: (callback) => { frame = callback; },
      createPortal: (children) => children,
    },
  });
  const { getAtmosphere } = load('atmosphere.ts');
  const sky = load('solar.ts').getSolarVisuals(new Date('2026-03-20T11:00:00Z'));
  const state = { size: { width: 1512, height: 753 }, camera: new THREE.PerspectiveCamera() };
  const mountMaterials = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'shaderMaterial') {
      const material = new THREE.ShaderMaterial();
      // R3F clones uniform wrappers, but retains Vector/Color values by reference.
      applyProps(material, { uniforms: node.props.uniforms });
      node.props.ref.current = material;
      materials.push(material);
    }
    for (const child of [].concat(node.props?.children ?? [])) mountMaterials(child);
  };
  const render = (condition, options = {}) => {
    cursor = 0;
    const visuals = getAtmosphere({ condition, cloudCover: condition === 'fog' ? 100 : 0 });
    const tree = SkyDome({ sky, visuals, reducedMotion: false, ...options });
    if (!mounted) mountMaterials(tree);
    mounted = true;
    return visuals;
  };

  return { render, materials, state, draws, previousTarget, gl, step: (delta) => frame(state, delta) };
}

test('solar composite follows clear → fog → clear with independent R3F scalar uniforms', (t) => {
  const { render, materials, state, draws, previousTarget, gl, step } = createSkySimulation(t);
  render('clear');
  const cloud = materials.find((material) => material.uniforms.cloudNoise);
  const composite = materials.find((material) => material.uniforms.skyTexture);
  assert.notEqual(cloud.uniforms.sunVisibility, composite.uniforms.sunVisibility);
  for (const condition of ['clear', 'fog', 'clear']) {
    const visuals = render(condition);
    for (let tick = 0; tick < 120; tick++) {
      step(1 / 24);
      assert.equal(composite.uniforms.sunVisibility.value, cloud.uniforms.sunVisibility.value,
        `${condition}: solar disc and cloud lighting disagree`);
    }
    assert.ok(Math.abs(composite.uniforms.sunVisibility.value - visuals.sunVisibility) < 0.000001);
    assert.equal(gl.getRenderTarget(), previousTarget, 'offscreen rendering must restore the caller target');
  }
  assert.equal(draws.length, 360);
  assert.equal(draws.at(-1).camera, state.camera);
  const target = draws.at(-1).target;
  assert.ok(target.width * target.height <= 640 * 360, 'cloud work must retain its pixel budget');
  assert.equal(composite.uniforms.skyTexture.value, target.texture);
  assert.deepEqual(composite.uniforms.outputResolution.value.toArray(), [3024, 1506]);
});

test('strong wind produces the same cloud drift rate at 24 and 12 fps', (t) => {
  const { render, materials, step } = createSkySimulation(t);
  render('overcast', { windSpeed: 40, windDirection: 270 });
  const { value: offset } = materials.find((material) => material.uniforms.cloudOffset).uniforms.cloudOffset;
  const advanceOneSecond = (fps) => {
    const start = offset.x;
    for (let tick = 0; tick < fps; tick++) step(1 / fps);
    return offset.x - start;
  };

  const initialY = offset.y;
  const drift = advanceOneSecond(24);
  assert.ok(drift >= 0.12, 'westerly wind should shift the cloud pattern east at a perceptible rate');
  assert.equal(offset.y, initialY);
  assert.ok(Math.abs(advanceOneSecond(12) - drift) < 1e-9);

  const beforePause = offset.x;
  step(60);
  assert.ok(Math.abs(offset.x - beforePause - drift / 10) < 1e-9);

  render('overcast', { windSpeed: 40, reducedMotion: true });
  assert.equal(advanceOneSecond(24), 0, 'reduced motion should stop cloud movement even in strong wind');

  render('overcast', { windSpeed: 0 });
  assert.equal(advanceOneSecond(24), 0);
});
