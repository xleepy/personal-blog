/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { placeResidents } = loadCanvas('metropolis/pedestrianSpacing');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');
const { parkVisitor } = loadCanvas('metropolis/parkVisitors');
const { getCityAppearance } = loadCanvas('metropolis/appearance');

const day = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 12, localDay: 100, weekend: false,
  reducedMotion: false, grip: 1, parkActivity: 1, raining: false,
};

test('three residents leaving one door separate without pushing the group off its route', () => {
  const neighbours = createStreetSimulation(42, day).residents.slice(0, 3).map((person) => ({
    ...person, activity: { kind: 'out' }, distance: 0,
  }));
  const walking = placeResidents(neighbours, [], [], 1 / 60);
  const offsets = walking.map(({ offset }) => offset.x).sort((a, b) => a - b);
  assert.ok(offsets[1] - offsets[0] > 0.288);
  assert.ok(offsets[2] - offsets[1] > 0.288);
  assert.ok(Math.abs(offsets[0] + offsets[1] + offsets[2]) < 1e-10);
});

test('a resident coming off the bench cannot get caught between a dog and the handler', () => {
  // Replay the original encounter independently of the rest of the morning commute.
  const path = PARK_ROUTES[1];
  const resident = createStreetSimulation(42, day).residents[0];
  const activity = { kind: 'park', seat: 1, restUntil: null };
  let walking = [];
  let diverted = false;
  for (let tick = 0; tick < 60 * 13; tick++) {
    const elapsed = tick / 60;
    const distance = Math.min(path.length, 11.23754 + elapsed * 0.76832);
    const person = { ...resident, activity, distance, stride: 1 };
    const { pose, dog } = parkVisitor(0, 274 + elapsed);
    const previous = walking[0]?.pose;
    walking = placeResidents([person], [{ x: pose.x, z: pose.z, dog }], walking, 1 / 60);
    const [walker] = walking;
    const offset = Math.hypot(walker.offset.x, walker.offset.z);
    diverted ||= offset > 0.1;
    assert.ok(offset < 0.52, 'a sidestep stays within one stride of the route');
    for (const other of [pose, dog]) {
      assert.ok(Math.hypot(walker.pose.x - other.x, walker.pose.z - other.z) > 0.28);
    }
    if (previous) {
      assert.ok(Math.hypot(previous.x - walker.pose.x, previous.z - walker.pose.z) < 0.055);
    }
  }
  assert.ok(diverted);
});

test('a weekday starts mid-shift, colleagues meet for coffee then return to work until quitting time', () => {
  let frame = createStreetSimulation(42, day);
  const offices = frame.residents.filter((person) => person.routine.occupation === 'office');
  assert.equal(offices.length, 5);
  assert.ok(offices.every((person) => person.purpose === 'work' && person.activity.kind === 'away'));
  const saturday = createStreetSimulation(42, { ...day, weekend: true });
  assert.equal(saturday.residents.filter((person) => person.routine.occupation === 'office' && person.purpose === 'work').length, 0);
  const coffee = new Set();
  const back = new Set();
  let met = false;
  for (let tick = 0; tick < 1800; tick++) {
    frame = advanceStreetSimulation(frame, day);
    for (const { id } of offices) {
      const { activity, purpose } = frame.residents[id];
      assert.equal(purpose, 'work');
      if (activity.kind === 'local' && activity.restUntil !== null) {
        coffee.add(id);
      }
      if (coffee.has(id) && activity.kind === 'away') {
        assert.equal(frame.residents[id].usualStop, 'cafe');
        back.add(id);
      }
    }
    met ||= frame.social.active.some(({ place, first, second }) =>
      place === 'cafe' && coffee.has(first) && coffee.has(second));
  }
  assert.ok(met && back.size >= 2);
  const evening = { ...day, localHour: 18.5 };
  const returning = new Set();
  for (let tick = 0; tick < 1900; tick++) {
    frame = advanceStreetSimulation(frame, evening);
    for (const { id } of offices) {
      if (frame.residents[id].activity.kind === 'alighting') {
        returning.add(id);
      }
    }
  }
  assert.equal(returning.size, offices.length);
});

test('walkers detour around wet pavement, hurry to the awning and resume after sheltering', () => {
  const { AWNING_OFFSET, AWNING_X, drawSidewalkPuddles } = loadCanvas('metropolis/sidewalkWeather');
  const { SIDEWALK_OFFSET, SIDEWALK_OUTSIDE, STREET_HALF_WIDTH } = loadCanvas('metropolis/street');
  const weather = getCityAppearance({
    month: 5, latitude: 50, temperature: 22, precipitation: 'rain', rainRate: 6, windSpeed: 40,
  });
  const storm = { ...day, weekend: true, ...weather, roadWeather: { source: 'demo', rainRate: 6 } };
  let frame = createStreetSimulation(42, storm);
  const detours = new Set();
  const roofs = [];
  let resumed = false;
  function puddles() {
    const centres = [];
    drawSidewalkPuddles(({ x }) => {
      centres.push(x);
      return () => {};
    }, frame.roadWetness.amount);
    return centres;
  }
  for (let tick = 0; tick < 270; tick++) {
    frame = advanceStreetSimulation(frame, storm);
    for (const { index, pose, walker, sidewalkOffset, shelterUntil } of frame.sidewalkWalkers) {
      if (shelterUntil && frame.walkingSeconds < shelterUntil) {
        assert.ok(Math.abs(pose.x - AWNING_X) < 0.025);
        assert.equal(sidewalkOffset, AWNING_OFFSET);
        assert.equal(pose.stride, 0);
        roofs.push(index);
      }
      resumed ||= index === roofs[0] && pose.stride > 0 && Math.abs(pose.x - AWNING_X) > 0.4;
      if (walker.sidewalk === 1 && puddles().some((x) => Math.abs(x - pose.x) < 0.1)) {
        const clearance = (sidewalkOffset - SIDEWALK_OFFSET) * walker.direction;
        assert.ok(clearance > 0.28);
        assert.ok(sidewalkOffset > STREET_HALF_WIDTH + 0.1 && sidewalkOffset < SIDEWALK_OUTSIDE - 0.06);
        detours.add(walker.direction);
      }
    }
  }
  assert.ok(roofs.length > 40 && resumed);
  assert.deepEqual(detours, new Set([-1, 1]));
  const sun = { ...day, roadWeather: { source: 'demo', rainRate: 0 } };
  for (let tick = 0; tick < 360; tick++) {
    frame = advanceStreetSimulation(frame, sun);
  }
  assert.deepEqual(puddles(), []);
});

test('benches dry on city time and a hot day favours a longer break in the shade', () => {
  const { homeRoutes } = loadCanvas('metropolis/residents');
  const heat = getCityAppearance({ month: 5, latitude: 50, temperature: 32, precipitation: 'none' });
  const clear = { ...day, weekend: true, delta: 1 / 60 };
  const initial = createStreetSimulation(0, clear);
  const walker = { ...initial.residents[0], purpose: 'errands', activity: { kind: 'out' }, distance: homeRoutes(0).out.length };
  const city = { ...initial, residents: [walker] };
  const normalSeat = advanceStreetSimulation(city, clear).residents[0].activity.seat;
  const shadedSeat = advanceStreetSimulation(city, { ...clear, ...heat }).residents[0].activity.seat;
  assert.equal(PARK_ROUTES[normalSeat].bench, 1);
  const route = PARK_ROUTES[shadedSeat];
  assert.notEqual(route.bench, 1);
  const activity = { kind: 'park', seat: shadedSeat, restUntil: null };
  const arriving = { ...walker, activity, purpose: 'walk', distance: route.approach - 0.001 };
  function rest(frame, weather) {
    let visitor = { ...frame, residents: [arriving] };
    for (let i = 0; i < 80; i++) {
      visitor = advanceStreetSimulation(visitor, weather);
      const { restUntil } = visitor.residents[0].activity;
      if (restUntil !== null) {
        return restUntil - visitor.trafficSeconds;
      }
    }
    return 0;
  }
  const wet = advanceStreetSimulation(city, { ...clear, raining: true });
  const paused = advanceStreetSimulation(wet, { ...clear, speed: 0, delta: 60 });
  assert.equal(rest(paused, clear), 0);
  let drying = paused;
  for (let i = 0; i < 180; i++) {
    drying = advanceStreetSimulation(drying, { ...clear, delta: 0.1 });
  }
  const duration = rest(drying, clear);
  assert.ok(duration > 0);
  assert.ok(rest(drying, { ...clear, ...heat }) > duration * 1.5);
});

test('a late commuter runs to catch the bus, then stops running in the queue', () => {
  const morning = { ...day, localHour: 8.5, solarHour: 8.5 };
  let frame = createStreetSimulation(42, morning);
  const runners = new Set();
  for (let i = 0; i < 360; i++) {
    frame = advanceStreetSimulation(frame, morning);
    for (const { id, activity, stride } of frame.residents) {
      if (activity.hurrying) {
        assert.equal(activity.joinedAt, null);
        assert.ok(stride > 0 && stride <= 1.00001);
        runners.add(id);
      }
      if (runners.has(id) && activity.kind === 'boarding') {
        return;
      }
    }
  }
  assert.fail('no runner made it to the bus');
});
