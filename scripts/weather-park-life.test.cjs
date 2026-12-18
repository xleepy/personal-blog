/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step and its instanced park models. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas } = require('./load-source.cjs');

const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { MAX_TRACKS, feedingGesture } = loadCanvas('metropolis/parkLife');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');
const { PARK_BIRDS, PARK_PEOPLE, PARK_PARTS, drawParkLife } = loadCanvas('metropolis/parkModels');
const { WALKER_PARTS } = loadCanvas('metropolis/walkerModel');
const { DOG_PARTS } = loadCanvas('metropolis/dogModel');
const { getParkVisitors, PARK_VISITS } = loadCanvas('metropolis/parkVisitors');
const { createWinterPark, updateSnowman, buildSnowdrifts } = loadCanvas('metropolis/winterPark');
const { MeshBuilder } = loadCanvas('metropolis/meshBuilder');

const day = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 12, weekend: true, localDay: 100,
  parkActivity: 1, grip: 1, raining: false, reducedMotion: false,
};

function paint(frame, outfit = 'shirt') {
  const parts = [];
  let shadows = 0;
  drawParkLife(frame.parkLife, frame.parkVisitors, {
    outfit, reducedMotion: false,
    shadow: () => () => {
      shadows++;
    },
    place: (actor) => ([along, height, across], size, color) => {
      const cos = Math.cos(actor.heading);
      const sin = Math.sin(actor.heading);
      const x = actor.x + cos * along + sin * across;
      const z = actor.z - sin * along + cos * across;
      const y = actor.height + height;
      assert.ok([x, y, z, ...size].every(Number.isFinite));
      parts.push({ x, y, z, size, color });
    },
  });
  const people = PARK_PEOPLE + PARK_VISITS.length;
  assert.ok(parts.length <= people * WALKER_PARTS + DOG_PARTS + PARK_PARTS);
  assert.ok(shadows <= people + 1 + PARK_BIRDS);
  return parts;
}

test('the owner waits and looks around while a passer strokes the dog and the runner stretches', () => {
  let frame = createStreetSimulation(42, day);
  let stretched = false;
  let greeted = false;
  const waiting = [];
  for (let tick = 0; tick < 460; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const [{ dog, pose }, runner] = frame.parkVisitors;
    if (runner.stretch === 1 && !stretched) {
      assert.equal(runner.pose.stride, 0);
      const hands = paint(frame).filter((part) => part.size[1] === 0.038 && part.y > 0.53);
      assert.equal(hands.length, 2, 'both hands lift during the stretch');
      stretched = true;
    }
    if (dog.sniff !== 1) {
      continue;
    }
    waiting.push(pose);
    const passer = frame.parkLife.people.find(({ role }) => role === 'pet');
    if (passer?.bend > 0.7) {
      const touching = paint(frame).some((part) => part.size[1] === 0.038
        && Math.abs(part.x - dog.x) < 0.066 && Math.abs(part.z - dog.z) < 0.1
        && Math.abs(part.y - dog.height - 0.155) < 0.035);
      assert.ok(touching, 'a lowered palm meets the dog’s back');
      greeted = true;
    }
  }
  assert.ok(stretched && greeted);
  assert.ok(waiting.length > 10);
  const headings = waiting.map(({ heading }) => heading);
  assert.ok(Math.max(...headings) - Math.min(...headings) > 0.6);
  for (const pose of waiting) {
    assert.equal(pose.stride, 0);
    assert.ok(Math.abs(pose.x - waiting[0].x) < 1e-8);
  }
  assert.ok(frame.parkVisitors[0].pose.stride > 0, 'the walk resumes');
});

test('the dog waits for space in the runner’s lane and passers do not stop on every lap', () => {
  let visitors = [];
  const meetings = new Set();
  for (let tick = 0; tick < 420 * 24; tick++) {
    visitors = getParkVisitors(visitors, 1, tick / 24, 42);
    const [walker, runner] = visitors;
    if (walker.dog.sniff) {
      meetings.add(walker.stop.visit);
    }
    assert.ok(Math.hypot(walker.dog.x - runner.pose.x, walker.dog.z - runner.pose.z) > 0.29);
  }
  assert.equal(meetings.size, 2);
});

test('a seated resident scatters crumbs and the flock takes flight when the dog arrives', () => {
  const start = createStreetSimulation(7, day);
  const resident = {
    ...start.residents[0], activity: { kind: 'park', seat: 2, restUntil: 100 },
    distance: PARK_ROUTES[2].seat, stride: 0,
  };
  let frame = { ...start, residents: [resident] };
  let fed = false;
  let tookOff = false;
  let airborne = false;
  for (let tick = 0; tick < 40; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const { flock, time } = frame.parkLife;
    if (!flock) {
      continue;
    }
    const gesture = feedingGesture(frame.parkLife, resident.id);
    if (flock.startled === undefined) {
      fed ||= gesture.lift > 0.3 && paint(frame).some(({ color }) => color === '#f7d58a');
      continue;
    }
    assert.equal(gesture, undefined);
    assert.equal(frame.residents[0].activity.restUntil, 100);
    if (!tookOff) {
      const { dog } = frame.parkVisitors[0];
      assert.ok(Math.hypot(dog.x - flock.x, dog.z - flock.z) < 1.65);
      tookOff = true;
    }
    if (time - flock.startled > 0.6) {
      airborne ||= paint(frame).some(({ color, y }) => color === '#385b62' && y > 0.6);
    }
  }
  assert.ok(fed && tookOff && airborne);
});

test('an autumn visitor lifts leaves from the lawn and carries them away', () => {
  const autumn = { ...day, season: 'autumn' };
  let frame = createStreetSimulation(42, autumn);
  const heights = [];
  for (let tick = 0; tick < 200; tick++) {
    frame = advanceStreetSimulation(frame, autumn);
    const visitor = frame.parkLife.people.find(({ role }) => role === 'leaves');
    if (visitor) {
      const leaf = paint(frame).find(({ color }) => color === '#df973a');
      heights.push([visitor.bend, visitor.progress, leaf.y]);
    }
  }
  assert.ok(heights.some(([, progress, y]) => !progress && y < 0.04));
  assert.ok(heights.some(([bend, , y]) => bend > 0.8 && y > 0.05));
  assert.ok(heights.some(([, progress, y]) => progress === 3 && y > 0.2));
  assert.ok(frame.parkLife.people.every(({ role }) => role !== 'leaves'));
});

test('the groundskeeper shovels, footsteps fade and the builder assembles three snowballs', (t) => {
  const winter = {
    ...day, season: 'winter', snowing: true, holidaySeason: true, grip: 0.66, parkActivity: 0.78,
    snow: { source: 'Prague', initial: 1, changePerSecond: 0, override: null },
  };
  const park = createWinterPark();
  const mesh = new THREE.Mesh(park.snowman);
  t.after(() => {
    mesh.material.dispose();
    for (const geometry of Object.values(park)) {
      geometry.dispose();
    }
  });
  let frame = createStreetSimulation(42, winter);
  const stages = new Set();
  let firstPrint;
  let previousCount = 0;
  for (let tick = 0; tick < 250; tick++) {
    frame = advanceStreetSimulation(frame, winter);
    const { snowman, people, tracks } = frame.parkLife;
    const parts = paint(frame, 'coat');
    assert.ok(people.some(({ role }) => role === 'clear'));
    assert.ok(parts.some(({ color }) => color === '#dd6634'));
    firstPrint ??= tracks[0];
    assert.ok(tracks.length <= MAX_TRACKS);
    updateSnowman(mesh, snowman);
    assert.equal(mesh.visible, snowman > 0);
    if (!stages.has(snowman) && snowman > 0) {
      assert.ok(people.some(({ role }) => role === 'build'));
      assert.ok(mesh.geometry.drawRange.count > previousCount);
      previousCount = mesh.geometry.drawRange.count;
    }
    stages.add(snowman);
  }
  assert.deepEqual([...stages], [0, 1, 2, 3]);
  assert.equal(previousCount, mesh.geometry.attributes.position.count);
  assert.ok(firstPrint && frame.parkLife.tracks.length);
  assert.ok(!frame.parkLife.tracks.includes(firstPrint));
  assert.ok(frame.parkLife.people.every(({ role }) => role !== 'build'));
  const stopped = advanceStreetSimulation(frame, { ...winter, delta: 60, reducedMotion: true });
  assert.deepEqual(stopped.parkLife, frame.parkLife);
  const thaw = advanceStreetSimulation(frame, { ...day, snow: { ...winter.snow, override: 0 } });
  assert.equal(thaw.parkLife.tracks.length, 0);
  assert.equal(thaw.parkLife.snowman, 0);
  assert.ok(thaw.parkLife.people.every(({ role }) => role !== 'clear'));
});

test('snowdrifts leave both approaches to every park bench clear', (t) => {
  const builder = new MeshBuilder();
  buildSnowdrifts(builder);
  const drifts = new THREE.Mesh(builder.build());
  t.after(() => {
    drifts.geometry.dispose();
    drifts.material.dispose();
  });
  for (const route of PARK_ROUTES) {
    for (let distance = route.approach - 1.5; distance < route.leave + 1.5; distance += 0.05) {
      const { x, z, height } = route.pose(distance);
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0), 0, 0.5 - height);
      assert.equal(ray.intersectObject(drifts).length, 0);
    }
  }
});
