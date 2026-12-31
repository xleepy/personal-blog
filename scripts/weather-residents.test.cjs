/* eslint-disable @typescript-eslint/no-require-imports -- Exercise residents through the production simulation. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');

const { loadCanvas: load } = require('./load-source.cjs');

test('residents reach the stop on foot, cross safely and board in arrival order over multiple trips', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { vehicleX } = load('metropolis/traffic.ts');
  const { CROSSING_X, SIDEWALK_Y, boulevardVehiclePose, streetDepth } = load('metropolis/street.ts');
  const { BUS_DOOR, BUS_STOP, BUS_STOP_DISTANCE, BUS_WIDTH } = load('metropolis/transit.ts');
  const busIn = (frame) => frame.traffic[0].vehicles.find(({ kind }) => kind === 'bus');
  for (const { fps, grip } of [{ fps: 12, grip: 0.66 }, { fps: 24, grip: 1 }]) {
    let frame = createStreetSimulation(0);
    const settings = { delta: 1 / fps, reducedMotion: false, grip, daylight: 1, solarHour: 12, parkActivity: 1 };
    const durations = new Set();
    const origins = new Set();
    const decisions = new Set();
    let departures = 0;
    let paused = false;
    const expected = [];
    const throughDoor = new Set();
    for (let tick = 0; tick < fps * 240; tick++) {
      const previous = frame;
      frame = advanceStreetSimulation(frame, settings);
      const bus = busIn(frame);
      const oldBus = busIn(previous);
      assert.equal(bus.id, oldBus.id);
      const visible = frame.walkingResidents;
      assert.equal(new Set(visible.map(({ id }) => id)).size, visible.length);
      for (const [index, { id, pose }] of visible.entries()) {
        const old = previous.residents[id];
        const current = frame.residents[id];
        if (old.activity.kind === 'home') {
          if (current.activity.kind === 'home') {
            assert.ok(current.activity.welcoming);
            assert.equal(frame.residents[current.activity.guestId].activity.phase, 'welcome');
          } else if (current.activity.kind === 'visit') {
            assert.equal(current.activity.phase, 'approach');
            assert.equal(frame.residents[current.activity.hostId].activity.guestId, id);
          } else {
            assert.ok(['out', 'local', 'selling', 'marketQueue'].includes(current.activity.kind));
          }
          origins.add(Math.round(pose.x / 2));
        }
        const startedStopApproach = current.activity.kind === 'stop' && old.activity.kind !== 'stop' && tick > 0;
        if (startedStopApproach) {
          assert.ok(['park', 'out'].includes(old.activity.kind));
          decisions.add(old.activity.kind);
        }
        if (pose.sit === 1) {
          decisions.add('rest');
        }
        for (const other of visible.slice(index + 1)) {
          assert.ok(Math.hypot(pose.x - other.pose.x, pose.z - other.pose.z) > 0.22, 'neighbours stay apart');
        }
        for (const walker of frame.sidewalkWalkers) {
          const x = walker.pose.x;
          const z = streetDepth(x) + walker.sidewalkOffset;
          assert.ok(Math.hypot(pose.x - x, pose.z - z) > 0.22, 'passing pedestrians have room');
        }
        const isOnCrossing = Math.abs(pose.x - CROSSING_X) < 0.55
          && Math.abs(pose.z - streetDepth(pose.x)) < 1.05;
        if (isOnCrossing) {
          assert.equal(frame.signal, 'red');
        }
      }
      if (bus.visit.phase === 'stopped') {
        assert.equal(bus.distance, BUS_STOP_DISTANCE);
        assert.ok(Math.abs(vehicleX(bus) + BUS_DOOR.along - BUS_STOP.x) < 1e-8);
        assert.equal(bus.speed, 0);
        assert.equal(bus.braking, true);
        if (oldBus.visit.phase !== 'stopped') {
          throughDoor.clear();
        }
        assert.ok(bus.visit.departAt <= bus.visit.openedAt + 18);
        for (const { id, activity } of frame.residents) {
          const before = previous.residents[id].activity;
          if (activity.kind === 'leaving' && before.kind === 'stop') {
            decisions.add('declined');
          }
          if (activity.kind === 'alighting') {
            decisions.add('returned');
          }
          if (activity.kind !== 'boarding' || before.kind === 'boarding') {
            continue;
          }
          const first = previous.residents.filter((p) => p.activity.kind === 'stop').sort((a, b) => b.distance - a.distance)[0];
          assert.equal(first.id, id);
          expected.push(id);
        }
        assert.ok(frame.residents.filter((p) => ['boarding', 'alighting'].includes(p.activity.kind)).length <= 1);
        const parked = boulevardVehiclePose(vehicleX(bus), bus.direction);
        const cos = Math.cos(parked.heading);
        const sin = Math.sin(parked.heading);
        for (const { id, pose } of visible) {
          if (frame.residents[id].activity.kind !== 'boarding' || pose.height <= SIDEWALK_Y + 0.008) {
            continue;
          }
          const dx = pose.x - parked.x;
          const dz = pose.z - parked.z;
          assert.ok(Math.abs(dx * cos - dz * sin - BUS_DOOR.along) < 1e-8);
          assert.ok(pose.height <= parked.height + BUS_DOOR.sill);
          throughDoor.add(id);
          if (!paused && pose.stride > 0) {
            const still = advanceStreetSimulation(frame, { ...settings, delta: 60, reducedMotion: true, grip: 0.57 });
            assert.equal(still.trafficSeconds, frame.trafficSeconds);
            assert.equal(busIn(still), bus);
            assert.deepEqual(still.walkingResidents, visible);
            paused = true;
          }
        }
        for (const { id, pose } of previous.walkingResidents) {
          const boardedThisFrame = previous.residents[id].activity.kind === 'boarding'
            && frame.residents[id].activity.kind === 'away';
          if (!boardedThisFrame) {
            continue;
          }
          assert.equal(id, expected.shift());
          assert.ok(throughDoor.has(id));
          const across = (pose.x - parked.x) * sin + (pose.z - parked.z) * cos;
          assert.ok(across < BUS_WIDTH / 2 - BUS_DOOR.recess, 'passengers disappear inside the doorway');
          assert.ok(bus.visit.departAt - frame.trafficSeconds > 0.4);
        }
      } else if (oldBus.visit.phase === 'stopped') {
        durations.add((oldBus.visit.departAt - oldBus.visit.openedAt).toFixed(2));
        assert.equal(bus.visit.phase, 'departed');
        assert.ok(frame.trafficSeconds >= oldBus.visit.departAt);
        assert.deepEqual(expected, []);
        departures++;
      }
    }
    assert.ok(departures >= 3 && durations.size > 1 && paused);
    assert.equal(origins.size, 3);
    for (const action of ['park', 'out', 'rest', 'returned']) {
      assert.ok(decisions.has(action), action);
    }
  }
});

test('residents reserve the cafe and market, visit on the city side and return home', () => {
  const { reservedLocalPlace } = load('metropolis/localVisits.ts');
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { SIDEWALK_OUTSIDE, streetDepth } = load('metropolis/street.ts');
  const settings = { delta: 1 / 24, reducedMotion: false, grip: 0.78, daylight: 1, solarHour: 12, parkActivity: 0.52, raining: true };
  let frame = createStreetSimulation(0, settings);
  const rested = new Set();
  const completed = new Set();
  for (let tick = 0; tick < 24 * 75; tick++) {
    const previous = frame;
    frame = advanceStreetSimulation(frame, settings);
    const booked = new Set();
    for (const { id, purpose, activity } of frame.residents) {
      const before = previous.residents[id].activity;
      if (before.kind === 'local' && activity.kind === 'home') {
        completed.add(before.place);
      }
      if (activity.kind !== 'local') {
        continue;
      }
      assert.equal(purpose, activity.place);
      const reservation = reservedLocalPlace(frame.residents[id]);
      if (reservation) {
        const key = reservation.place === 'market' ? 'market' : `cafe-${reservation.seat}`;
        assert.ok(!booked.has(key), 'only one resident may reserve the same chair or display');
        booked.add(key);
      }
      const { pose } = frame.walkingResidents.find((resident) => resident.id === id);
      assert.ok(pose.z < streetDepth(pose.x) - SIDEWALK_OUTSIDE + 0.2, 'the resident stays on the city side');
      if (activity.restUntil === null) {
        continue;
      }
      assert.equal(pose.stride, 0);
      assert.equal(pose.sit, Number(activity.place === 'cafe'));
      assert.equal(pose.umbrella, Number(activity.place === 'market'));
      if (!rested.has(activity.place)) {
        const paused = advanceStreetSimulation(frame, { ...settings, delta: 30, reducedMotion: true });
        assert.deepEqual(paused.residents, frame.residents);
        assert.deepEqual(paused.walkingResidents, frame.walkingResidents);
        rested.add(activity.place);
      }
    }
  }
  assert.deepEqual(rested, new Set(['cafe', 'market']));
  assert.deepEqual(completed, rested);
});

test('a cafe visitor slows down, sits, and stands up before leaving', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { localResidentRoute } = load('metropolis/localVisits.ts');
  const delta = 1 / 60;
  const settings = { delta, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1 };
  const initial = createStreetSimulation(0, settings);
  const [resident] = initial.residents;
  const route = localResidentRoute(resident, { place: 'cafe', seat: 1 });
  const approaching = {
    ...resident, purpose: 'cafe', distance: route.stopAt - 0.6,
    activity: { kind: 'local', place: 'cafe', seat: 1, restUntil: null },
  };
  let frame = { ...initial, residents: [approaching] };
  const approachSpeeds = [];
  const approachPoses = [];
  let backedIntoChair = false;
  for (let tick = 0; tick < 120; tick++) {
    const before = frame.residents[0];
    frame = advanceStreetSimulation(frame, settings);
    const person = frame.residents[0];
    approachSpeeds.push((person.distance - before.distance) / delta);
    const { sit } = frame.walkingResidents[0].pose;
    approachPoses.push(sit);
    backedIntoChair ||= sit > 0 && sit < 1 && person.distance > before.distance && person.phase < before.phase;
    if (person.activity.restUntil !== null) {
      break;
    }
  }
  const [atRest] = frame.residents;
  assert.equal(atRest.distance, route.stopAt);
  assert.equal(atRest.stride, 0);
  assert.equal(approachPoses.at(-1), 1);
  assert.ok(approachPoses.some((sit) => sit > 0.35 && sit < 0.65));
  assert.ok(backedIntoChair, 'foot timing follows the backward step onto the chair');
  assert.ok(atRest.activity.restUntil > frame.trafficSeconds);
  const finalApproach = approachSpeeds.slice(-16);
  assert.ok(finalApproach[0] > 0.12 && finalApproach.at(-1) < 0.06);
  assert.ok(finalApproach.slice(1).every((pace, i) => pace < finalApproach[i]));

  const departureSpeeds = [];
  const departurePoses = [];
  for (let tick = 0; tick < 60 * 20; tick++) {
    const before = frame.residents[0];
    frame = advanceStreetSimulation(frame, settings);
    const travel = frame.residents[0].distance - before.distance;
    if (travel > 0) {
      departureSpeeds.push(travel / delta);
      departurePoses.push(frame.walkingResidents[0].pose.sit);
      if (departurePoses.at(-1) === 0) {
        break;
      }
    }
  }
  const firstSteps = departureSpeeds.slice(0, 16);
  assert.equal(firstSteps.length, 16);
  assert.ok(firstSteps[0] < 0.06 && firstSteps.at(-1) > 0.12);
  assert.ok(firstSteps.slice(1).every((pace, i) => pace > firstSteps[i]));
  assert.ok(departurePoses.some((sit) => sit > 0.35 && sit < 0.65));
  assert.equal(departurePoses.at(-1), 0);
});

test('workers leave once in the morning and a night shift retains its date after midnight', () => {
  const { BOARD_SECONDS } = load('metropolis/transit.ts');
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const initial = createStreetSimulation(0);
  const [nightWorker, dayWorker] = initial.residents;
  const settings = { delta: 1 / 60, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1 };
  function departure(person, clock) {
    const ready = { ...person, activity: { kind: 'home', since: 0, until: 0 } };
    const frame = advanceStreetSimulation({ ...initial, residents: [ready] }, { ...settings, ...clock });
    return frame.residents[0];
  }
  function finishBoarding(person, clock) {
    const boarding = { ...person, activity: { kind: 'boarding', elapsed: BOARD_SECONDS - settings.delta / 2 } };
    const frame = advanceStreetSimulation({ ...initial, residents: [boarding] }, { ...settings, ...clock });
    const passenger = frame.residents[0];
    assert.equal(passenger.activity.kind, 'away');
    assert.equal(passenger.pendingShift, undefined);
    return passenger;
  }
  const monday = { solarHour: 5.25, localHour: 8.25, localDay: 100 };
  const work = departure(dayWorker, monday);
  assert.equal(work.activity.kind, 'out');
  assert.equal(work.purpose, 'work');
  assert.equal(work.lastWorkDay, undefined);
  assert.equal(work.pendingShift, monday.localDay);
  const arrived = finishBoarding(work, monday);
  assert.equal(arrived.lastWorkDay, monday.localDay);
  assert.notEqual(departure(arrived, monday).purpose, 'work');
  const evening = departure(dayWorker, { ...monday, solarHour: 9, localHour: 17 });
  assert.notEqual(evening.activity.kind, 'home');
  assert.notEqual(evening.purpose, 'work');
  assert.notEqual(departure(dayWorker, { ...monday, weekend: true }).purpose, 'work');
  assert.equal(departure(arrived, { ...monday, localDay: 101 }).purpose, 'work');

  const night = { solarHour: 23, localHour: 23, localDay: 100, daylight: 0 };
  const shift = departure(nightWorker, night);
  assert.equal(shift.purpose, 'work');
  assert.equal(shift.pendingShift, night.localDay);
  const earlyMorning = { ...night, solarHour: 3, localHour: 3, localDay: 101 };
  const overnight = finishBoarding(shift, earlyMorning);
  assert.equal(overnight.lastWorkDay, night.localDay);
  assert.notEqual(departure(overnight, earlyMorning).purpose, 'work');
  assert.equal(departure(nightWorker, earlyMorning).pendingShift, night.localDay);
  assert.equal(departure(overnight, { ...night, localDay: 101 }).purpose, 'work');
});

test('residents wait for a clear boulevard and enough red time to reach the opposite sidewalk', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  const { CROSSING_X, STREET_END } = load('metropolis/street.ts');
  const initial = createStreetSimulation();
  const gate = HOME_ROUTES[0].out.gate;
  const person = { ...initial.residents[0], activity: { kind: 'out' }, distance: gate };
  function step(time, busX) {
    const [lane, opposite] = initial.traffic;
    const vehicles = lane.vehicles.map((vehicle) => vehicle.kind === 'bus'
      ? { ...vehicle, distance: STREET_END + busX } : vehicle);
    const frame = advanceStreetSimulation({
      ...initial, trafficSeconds: time, traffic: [{ ...lane, vehicles }, opposite], residents: [person],
    }, { delta: 0.05, reducedMotion: false, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1 });
    return frame.residents[0].distance;
  }
  assert.equal(step(7, 0), gate, 'cars have green');
  assert.equal(step(17, 0), gate, 'red ends too soon');
  assert.equal(step(11, CROSSING_X + 1.2), gate, 'the rear of the bus still covers the crossing');
  assert.ok(step(11, 0) > gate);
});

test('residents walk at sidewalk pace and save their faster pace for the crossing', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { CROSSING_PACE, HOME_ROUTES, LOCAL_ROUTES, STOP_ROUTE } = load('metropolis/residentRoutes.ts');
  const { WALKERS } = load('metropolis/street.ts');
  const { BUS_STOP_DISTANCE } = load('metropolis/transit.ts');
  const initial = createStreetSimulation();
  const delta = 1 / 60;
  const [person] = initial.residents;
  const home = HOME_ROUTES[0].out;
  const cafe = LOCAL_ROUTES[0].cafe[1];
  const sidewalkPace = Math.max(...WALKERS.map(({ pace }) => pace));

  function advance({ activity, distance, grip = 1, traffic = initial.traffic }) {
    const frame = advanceStreetSimulation({ ...initial, traffic, residents: [{ ...person, activity, distance }] }, {
      delta, reducedMotion: false, daylight: 1, solarHour: 12, grip, parkActivity: 1,
    });
    return frame.residents[0].distance;
  }

  for (const [activity, distance] of [
    [{ kind: 'out' }, home.gate / 2],
    [{ kind: 'out' }, (home.clear + home.length) / 2],
    [{ kind: 'local', place: 'cafe', seat: 1, restUntil: null }, cafe.stopAt / 2],
  ]) {
    const speed = (advance({ activity, distance }) - distance) / delta;
    assert.ok(speed > 0 && speed <= sidewalkPace);
  }
  assert.equal(advance({ activity: { kind: 'out' }, distance: home.gate - 0.001 }), home.gate);
  const crossing = (home.gate + home.clear) / 2;
  for (const grip of [1, 0.78]) {
    const speed = (advance({ activity: { kind: 'out' }, distance: crossing, grip }) - crossing) / delta;
    assert.ok(Math.abs(speed - CROSSING_PACE) < 1e-10);
  }

  const [lane, opposite] = initial.traffic;
  const vehicles = lane.vehicles.map((vehicle) => vehicle.kind === 'bus' ? {
    ...vehicle, distance: BUS_STOP_DISTANCE, speed: 0,
    visit: { phase: 'stopped', openedAt: initial.trafficSeconds, departAt: initial.trafficSeconds + 1.1 },
  } : vehicle);
  const distance = STOP_ROUTE.queueDistance(0) - 0.3;
  const stop = advance({ activity: { kind: 'stop', joinedAt: null }, distance, traffic: [{ ...lane, vehicles }, opposite] });
  const hurriedPace = (stop - distance) / delta;
  assert.ok(hurriedPace > 0 && hurriedPace <= sidewalkPace * 1.2);
});

test('weather changes the odds at the park entrance and the same seed replays the choice', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  function choices(parkActivity, cover = 0) {
    return Array.from({ length: 80 }, (_, seed) => {
      const initial = createStreetSimulation(seed);
      const person = { ...initial.residents[0], activity: { kind: 'out' }, distance: HOME_ROUTES[0].out.length };
      const frame = advanceStreetSimulation({ ...initial, residents: [person] }, {
        delta: 0.04, reducedMotion: false, daylight: 1, solarHour: 12, grip: 1, parkActivity,
        snow: { source: 'Prague', initial: cover, changePerSecond: 0, override: null },
      });
      return frame.residents[0].activity.kind;
    });
  }
  const dry = choices(1);
  const rain = choices(0.52);
  const snow = choices(1, 1);
  assert.deepEqual(dry, choices(1));
  assert.ok(dry.includes('park') && dry.includes('stop'));
  assert.ok(rain.filter((choice) => choice === 'stop').length > dry.filter((choice) => choice === 'stop').length);
  assert.ok(snow.filter((choice) => choice === 'stop').length > dry.filter((choice) => choice === 'stop').length);
});

test('local rush hour affects both choosing the bus and boarding it', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  const day = { delta: 0.1, reducedMotion: false, daylight: 1, grip: 1, parkActivity: 1 };
  const morning = { ...day, localHour: 7, solarHour: 6 };
  const later = { ...day, localHour: 10, solarHour: 9 };

  // Keep the residents and their positions fixed while the local clock changes.
  const initial = createStreetSimulation(12);
  const atFork = {
    ...initial.residents[0],
    purpose: 'errands',
    activity: { kind: 'out' },
    distance: HOME_ROUTES[0].out.length,
  };
  const choice = { ...initial, residents: [atFork] };
  assert.equal(advanceStreetSimulation(choice, morning).residents[0].activity.kind, 'stop');
  assert.equal(advanceStreetSimulation(choice, later).residents[0].activity.kind, 'park');

  // In city 0 the second resident leads the queue when the first bus arrives.
  function firstVisit(conditions) {
    let frame = createStreetSimulation(0);
    for (let i = 0; i < 24; i++) {
      frame = advanceStreetSimulation(frame, conditions);
    }
    return frame.residents[1].activity.kind;
  }
  assert.equal(firstVisit(morning), 'boarding');
  assert.equal(firstVisit(later), 'leaving');
});

test('a late arrival can board within the short initial stop', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { STOP_ROUTE } = load('metropolis/residentRoutes.ts');
  const { BUS_STOP_DISTANCE } = load('metropolis/transit.ts');
  const initial = createStreetSimulation();
  const lane = initial.traffic[0];
  const vehicles = lane.vehicles.map((v) => v.kind === 'bus' ? { ...v, distance: BUS_STOP_DISTANCE } : v);
  const late = { ...initial.residents[0], activity: { kind: 'stop', joinedAt: null }, distance: STOP_ROUTE.queueDistance(0) - 0.3 };
  const settings = { delta: 0.05, reducedMotion: false, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1 };
  let frame = advanceStreetSimulation({ ...initial, traffic: [{ ...lane, vehicles }, initial.traffic[1]], residents: [late] }, settings);
  const visit = frame.traffic[0].vehicles.find((v) => v.kind === 'bus').visit;
  assert.equal(visit.phase, 'stopped');
  assert.equal(frame.residents[0].activity.kind, 'stop');
  assert.ok(visit.departAt - visit.openedAt < 2);
  for (let i = 0; i < 15; i++) {
    frame = advanceStreetSimulation(frame, settings);
  }
  assert.equal(frame.residents[0].activity.kind, 'boarding');
  assert.ok(frame.traffic[0].vehicles.find((v) => v.kind === 'bus').visit.departAt > visit.departAt);
  for (let i = 0; i < 80; i++) {
    frame = advanceStreetSimulation(frame, settings);
  }
  assert.equal(frame.traffic[0].vehicles.find((v) => v.kind === 'bus').visit.phase, 'departed');
  assert.equal(frame.residents[0].activity.kind, 'away');
});

test('garden walkers stay on the path and keep their lanes through pauses and reversals', () => {
  const { WALK_RAMP } = load('metropolis/street.ts');
  const { PARK_WALKERS, gardenPathDepth, parkWalkerPose } = load('metropolis/parkRoutes.ts');
  for (const walk of PARK_WALKERS) {
    const arrives = (walk.end - walk.start) / walk.pace + WALK_RAMP - walk.offset;
    const waiting = parkWalkerPose(walk, arrives + walk.rest / 2);
    assert.equal(waiting.stride, 0);
    assert.ok(Math.abs(waiting.x - walk.end) < 1e-8);
    const leaving = parkWalkerPose(walk, arrives + walk.rest + 0.5);
    assert.ok(leaving.stride > 0 && leaving.x < walk.end);
  }
  for (let frame = 0; frame < 100 * 24; frame++) {
    const [a, b] = PARK_WALKERS.map((walk) => parkWalkerPose(walk, frame / 24));
    for (const pose of [a, b]) {
      assert.ok(Math.abs(pose.z - gardenPathDepth(pose.x)) + 0.12 <= 0.58);
    }
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.22);
  }
});

test('side-street walkers stay on the rendered pavement at turns and stops', (t) => {
  const { SIDE_STREET_WALKS, sideStreetWalkerPose } = load('metropolis/sideStreetWalkers.ts');
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { CityLights } = load('metropolis/cityLights.ts');
  const { WALK_RAMP } = load('metropolis/street.ts');
  const body = new MeshBuilder();
  const asphalt = buildRoadNetwork(body, new CityLights(), new MeshBuilder());
  const geometry = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => {
    geometry.dispose(); asphalt.dispose(); material.dispose();
  });
  const pavement = [geometry, asphalt].map((layer) => new THREE.Mesh(layer, material));
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.4);
  function checkSurface(pose) {
    ray.ray.origin.set(pose.x, pose.height + 0.35, pose.z);
    const surface = ray.intersectObjects(pavement)[0]?.point.y;
    assert.ok(Math.abs(surface - pose.height) < 0.002, 'feet follow the raised pavement');
  }
  const localWalks = SIDE_STREET_WALKS.filter(({ route }) => route === 'sidewalk');
  assert.equal(new Set(localWalks.map(({ street }) => street.direction)).size, 2);
  for (const walk of localWalks) {
    const { start, end, pace, rest, offset, street } = walk;
    assert.ok(start > street.sidewalkStart && end < street.roadLength);
    const leg = (end - start) / pace + WALK_RAMP + rest;
    const farPause = leg * 3 - rest * 0.5 - offset;
    assert.equal(sideStreetWalkerPose(walk, farPause).stride, 0);
    assert.ok(sideStreetWalkerPose(walk, farPause + rest + 0.2).stride > 0);
    for (let sample = 0; sample < 40; sample++) {
      checkSurface(sideStreetWalkerPose(walk, sample * 2 * leg / 40));
    }
  }

  const throughWalk = SIDE_STREET_WALKS.find(({ route }) => route === 'boulevard');
  const outward = sideStreetWalkerPose(throughWalk, 4);
  const afterCorner = sideStreetWalkerPose(throughWalk, 18);
  assert.ok(afterCorner.x - outward.x > 4 && afterCorner.z < outward.z);
  for (let time = 0; time < 145; time += 0.25) {
    const pose = sideStreetWalkerPose(throughWalk, time);
    checkSurface(pose);
    if (pose.stride === 0) {
      assert.ok(pose.x > 40 || pose.z > 30, 'the through walker stops outside the overview');
    }
  }

  for (let time = 0; time < 145; time += 0.5) {
    const poses = SIDE_STREET_WALKS.map((walk) => sideStreetWalkerPose(walk, time));
    for (const [index, first] of poses.entries()) {
      for (const second of poses.slice(index + 1)) {
        assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0.32, 'walkers have room to pass');
      }
    }
  }
});

test('residents leave room for the through walker along the boulevard', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { SIDE_STREET_WALKS, sideStreetWalkerPose } = load('metropolis/sideStreetWalkers.ts');
  const index = SIDE_STREET_WALKS.findIndex(({ route }) => route === 'boulevard');
  const weather = { delta: 0.1, reducedMotion: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1, raining: false };
  let state = createStreetSimulation(0);
  let closestGap = Infinity;
  while (state.walkingSeconds < 168) {
    state = advanceStreetSimulation(state, weather);
    assert.ok(state.sideStreetWalkers.includes(index));
    if (state.walkingSeconds >= 165) {
      const { x, z } = sideStreetWalkerPose(SIDE_STREET_WALKS[index], state.walkingSeconds);
      for (const { pose } of state.walkingResidents) {
        closestGap = Math.min(closestGap, Math.hypot(pose.x - x, pose.z - z));
      }
    }
  }
  assert.ok(closestGap >= 0.28 && closestGap <= 0.31, `expected a close pass with room to walk: ${closestGap}`);
});

test('umbrellas respond gradually, reverse mid-fold and redraw immediately when paused', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const weather = { delta: 0.1, reducedMotion: false, grip: 0.78, daylight: 1, solarHour: 12, parkActivity: 0.52 };
  const step = (state, raining, playback) => advanceStreetSimulation(state, { ...weather, raining, ...playback });
  const wet = createStreetSimulation(0, { raining: true });
  assert.equal(wet.umbrellaOpen, 1);
  const drying = step(wet, false, { speed: 8 });
  assert.ok(drying.umbrellaOpen > 0 && drying.umbrellaOpen < 1);
  let normal = wet;
  for (let i = 0; i < 8; i++) {
    normal = step(normal, false);
  }
  assert.equal(normal.umbrellaOpen, drying.umbrellaOpen);
  assert.ok(step(drying, true).umbrellaOpen > drying.umbrellaOpen);
  assert.equal(step(drying, false, { speed: 0 }).umbrellaOpen, drying.umbrellaOpen);
  assert.equal(step(wet, false, { speed: 0 }).umbrellaOpen, 0);
  assert.equal(step(drying, true, { reducedMotion: true }).umbrellaOpen, 1);
  assert.equal(step(step(drying, false, { speed: 8 }), false, { speed: 8 }).umbrellaOpen, 0);
});

test('walkers pass with space and separate approaches can advance together', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  const { streetDepth } = load('metropolis/street.ts');
  const day = { delta: 1 / 60, reducedMotion: false, raining: false, grip: 1, daylight: 1, solarHour: 12, parkActivity: 1 };
  let frame = createStreetSimulation(7);
  const left = { ...frame.residents[0], activity: { kind: 'out' }, distance: HOME_ROUTES[0].out.gate - 1.1 };
  const right = { ...frame.residents[8], activity: { kind: 'out' }, distance: HOME_ROUTES[2].out.gate - 1.0 };
  frame = advanceStreetSimulation({ ...frame, residents: [left, right] }, day);
  assert.ok(frame.residents[0].distance > left.distance);
  assert.ok(frame.residents[1].distance > right.distance);

  const order = new Set();
  for (let tick = 0; tick < 480; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const a = frame.sidewalkWalkers[1];
    const b = frame.sidewalkWalkers[5];
    const dx = a.pose.x - b.pose.x;
    const dz = streetDepth(a.pose.x) + a.sidewalkOffset - streetDepth(b.pose.x) - b.sidewalkOffset;
    assert.ok(Math.hypot(dx, dz) > 0.28);
    order.add(Math.sign(dx));
  }
  assert.ok(order.has(1) && order.has(-1), 'the faster walker completes the pass');
});

test('each park route clears the backrest and eases into and out of a seated pose', () => {
  const { PARK_ROUTES } = load('metropolis/residentRoutes.ts');
  const { PARK_BENCHES, benchDepth } = load('metropolis/parkRoutes.ts');
  for (const path of PARK_ROUTES) {
    for (let distance = 0; distance <= path.length; distance += 0.01) {
      const pose = path.pose(distance);
      for (const x of PARK_BENCHES) {
        const nearBack = Math.abs(pose.z - benchDepth(x) + 0.093) < 0.067;
        assert.ok(!nearBack || Math.abs(pose.x - x) > 0.39);
      }
    }
    assert.ok(Math.abs(Math.abs(path.pose(path.seat).x - PARK_BENCHES[path.bench]) - 0.17) < 1e-8);
    assert.equal(path.pose(path.seat).sit, 1);
    for (const distance of [path.seat - 0.12, path.seat + 0.12]) {
      const pose = path.pose(distance);
      assert.ok(pose.sit > 0 && pose.sit < 1);
      assert.equal(pose.heading, -Math.PI / 2);
    }
  }
});

test('a passenger can leave the middle of the queue and umbrellas fold only at the door', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { residentPose } = load('metropolis/residents.ts');
  const { STOP_ROUTE } = load('metropolis/residentRoutes.ts');
  const initial = createStreetSimulation(0);
  const residents = initial.residents.slice(0, 3).map((person, place) => ({
    ...person, activity: { kind: 'stop', joinedAt: place === 1 ? -100 : 5 }, distance: STOP_ROUTE.queueDistance(place),
  }));
  const [lane, opposite] = initial.traffic;
  const vehicles = lane.vehicles.map((vehicle) => vehicle.kind === 'bus'
    ? { ...vehicle, visit: { phase: 'departed' } } : vehicle);
  const frame = advanceStreetSimulation({ ...initial, residents, traffic: [{ ...lane, vehicles }, opposite] }, {
    delta: 1 / 60, reducedMotion: false, raining: true, grip: 0.78, daylight: 1, solarHour: 12, parkActivity: 0.52,
  });
  assert.equal(frame.residents[1].activity.kind, 'leaving');
  assert.equal(frame.residents[1].activity.place, 1);
  assert.equal(residentPose(frame.residents[1]).x, residentPose(residents[1]).x);
  assert.equal(residentPose(frame.residents[2]).umbrella, 1);
  const boarding = (elapsed) => residentPose({ ...residents[0], activity: { kind: 'boarding', elapsed } });
  assert.equal(boarding(0).umbrella, 1);
  assert.ok(boarding(0.6).umbrella > 0 && boarding(0.6).umbrella < 1);
  assert.equal(boarding(1.4).umbrella, 0);
});

test('returning passengers leave first, walk home and only then switch their apartment lights on', () => {
  const { createStreetSimulation, advanceStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { occupiedApartments } = load('metropolis/residents.ts');
  const { STOP_ROUTE } = load('metropolis/residentRoutes.ts');
  const { BUS_STOP_DISTANCE } = load('metropolis/transit.ts');
  const evening = { delta: 0.1, reducedMotion: false, raining: true, grip: 1, daylight: 0, solarHour: 19, parkActivity: 1 };
  const initial = createStreetSimulation(0, evening);
  const [lane, opposite] = initial.traffic;
  const vehicles = lane.vehicles.map((v) => v.kind === 'bus' ? { ...v, distance: BUS_STOP_DISTANCE } : v);
  const waiting = { ...initial.residents[0], activity: { kind: 'stop', joinedAt: 5 }, distance: STOP_ROUTE.queueDistance(0) };
  const returning = { ...initial.residents[1], activity: { kind: 'away', until: 4 } };
  let frame = { ...initial, residents: [waiting, returning], traffic: [{ ...lane, vehicles }, opposite] };
  const path = [];
  let boarded = false;
  for (let tick = 0; tick < 900; tick++) {
    frame = advanceStreetSimulation(frame, evening);
    const [first, second] = frame.residents;
    const kind = second.activity.kind;
    if (path.at(-1) !== kind) {
      path.push(kind);
    }
    if (kind === 'alighting') {
      assert.equal(first.activity.kind, 'stop');
    }
    boarded ||= first.activity.kind === 'boarding';
    const lights = occupiedApartments(frame.residents, frame.trafficSeconds, evening.solarHour);
    assert.equal(Boolean(lights & (1 << second.id)), kind === 'home');
    if (kind === 'home') {
      break;
    }
  }
  assert.deepEqual(path, ['alighting', 'returning', 'back', 'home']);
  assert.ok(boarded);
});

test('the stop closes on departure, respects the dwell limit and serves only one returning passenger', () => {
  const { serveStop } = load('metropolis/busStop.ts');
  const { MAX_DWELL_SECONDS } = load('metropolis/transit.ts');
  const people = [4, 2].map((until) => ({ activity: { kind: 'away', until } }));
  const visit = { phase: 'stopped', openedAt: 5, departAt: 6 };
  assert.equal(serveStop(people, visit, { time: 6 }), visit);
  const latest = 5 + MAX_DWELL_SECONDS;
  const closing = { ...visit, departAt: latest };
  assert.equal(serveStop(people, closing, { time: latest - 0.01 }), closing);
  const serving = serveStop(people, visit, { time: 5 });
  assert.equal(people[1].activity.kind, 'alighting');
  assert.equal(serveStop(people, serving, { time: 5.1 }), serving);
  assert.equal(people[0].activity.kind, 'away');
});

test('a passenger who declines leaves the door clear for the next person', () => {
  const { serveStop } = load('metropolis/busStop.ts');
  const { STOP_ROUTE } = load('metropolis/residentRoutes.ts');
  // With seed 63 the first passenger declines and the second accepts.
  const conditions = { seed: 63, time: 100, localHour: 12, weekend: false, parkActivity: 1 };
  const visit = { phase: 'stopped', openedAt: 100, departAt: 101 };
  const people = [0, 1].map((id) => ({
    id, trip: 0, routine: { transit: 0 }, distance: STOP_ROUTE.queueDistance(id),
    activity: { kind: 'stop', joinedAt: 10 },
  }));
  const waiting = serveStop(people, visit, conditions);
  assert.equal(people[0].activity.kind, 'leaving');
  assert.equal(people[1].activity.kind, 'stop');
  people[1].distance = STOP_ROUTE.queueDistance(0);
  serveStop(people, waiting, { ...conditions, time: 101 });
  assert.equal(people[1].activity.kind, 'boarding');
});
