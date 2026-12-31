/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production street step and its garden models. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { Group, PerspectiveCamera, Vector3 } = require('three');
const { loadCanvas } = require('./load-source.cjs');

const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
const { gardenSeats, lawnVisitors } = loadCanvas('metropolis/garden');
const {
  GARDEN_BENCHES, gardenBenchDepth, PARK_WALKERS, PARK_WALKWAY_Y, parkPlaza, parkWalkerPose,
} = loadCanvas('metropolis/parkRoutes');
const { drawGarden, GARDEN_PARTS, GARDEN_PEOPLE, gardenBehindCamera } = loadCanvas('metropolis/gardenModels');
const { frameCity } = loadCanvas('metropolis/framing');
const { WALKER_PARTS } = loadCanvas('metropolis/walkerModel');

const day = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 12, weekend: true, localDay: 100,
  parkActivity: 1, grip: 1, raining: false, reducedMotion: false,
};
const rain = { ...day, raining: true, parkActivity: 0.52, grip: 0.78 };

function paint({ garden, time }, hideGardenPath = false) {
  const parts = [];
  let shadows = 0;
  drawGarden(garden, time, {
    outfit: 'coat', reducedMotion: false, hideGardenPath,
    shadow: () => () => {
      shadows++;
    },
    place: (actor) => ([along, height, across], size, color, lean = 0) => {
      const cos = Math.cos(actor.heading);
      const sin = Math.sin(actor.heading);
      const x = actor.x + cos * along + sin * across;
      const z = actor.z - sin * along + cos * across;
      const y = actor.height + height;
      assert.ok([x, y, z, ...size, lean].every(Number.isFinite));
      parts.push({ x, y, z, color });
    },
  });
  assert.ok(parts.length <= GARDEN_PEOPLE * WALKER_PARTS + GARDEN_PARTS);
  assert.ok(shadows <= GARDEN_PEOPLE + 1);
  return parts;
}

function checkWalks({ garden, time }, previous) {
  const visitors = Object.values(gardenSeats(garden, time));
  if (garden.show) {
    visitors.push(...lawnVisitors(garden.show, time));
  }
  const people = [...visitors, ...PARK_WALKERS.map((walk) => parkWalkerPose(walk, time))];
  for (const [index, visitor] of visitors.entries()) {
    if (!visitor) {
      continue;
    }
    const before = previous[index];
    if (before) {
      assert.ok(Math.hypot(visitor.x - before.x, visitor.z - before.z) < 0.08, 'no teleporting');
      assert.ok(Math.cos(visitor.heading - before.heading) > 0.8, 'no abrupt turns');
    }
    for (const other of people.slice(index + 1)) {
      if (other) {
        assert.ok(Math.hypot(visitor.x - other.x, visitor.z - other.z) > 0.3, 'keep the walking lanes clear');
      }
    }
  }
  return visitors;
}

test('the near benches fill, empty and refill as the musician and family take turns on the lawn', () => {
  let frame = createStreetSimulation(4470, day);
  let previous = [];
  const seats = [[], [], []];
  const audience = [];
  const ball = [];
  let turnedPage = false;
  const rooks = [new Set(), new Set()];
  for (let tick = 0; tick < 880; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const { parkLife } = frame;
    previous = checkWalks(parkLife, previous);
    const { garden, time } = parkLife;
    for (const [index, history] of seats.entries()) {
      const person = previous[index];
      const seated = person?.sit === 1;
      if (history.at(-1) !== seated) {
        history.push(seated);
      }
      if (seated) {
        const bench = index === 0 ? GARDEN_BENCHES[0] : GARDEN_BENCHES[1];
        assert.ok(Math.abs(person.x - bench) < 0.2);
        assert.equal(person.z, gardenBenchDepth(bench));
        assert.equal(person.stride, 0);
      }
    }
    if (garden.show?.kind === 'music') {
      const settled = previous.slice(4).filter((person) => person?.settled === 1).length;
      if (audience.at(-1) !== settled) {
        audience.push(settled);
      }
    }
    const parts = paint(parkLife);
    turnedPage ||= parts.some(({ color }) => color === '#fffbe6');
    for (const [side, color] of ['#fffceb', '#25384a'].entries()) {
      const rook = parts.find((part) => part.color === color && Math.abs(part.x - GARDEN_BENCHES[1]) < 0.08);
      if (rook) {
        rooks[side].add(rook.x);
      }
    }
    const shot = parts.find(({ color }) => color === '#ec5932');
    if (shot) {
      ball.push(shot);
    }
    assert.equal(time, frame.walkingSeconds);
  }
  for (const history of seats) {
    assert.ok(history.slice(1).includes(false) && history.filter(Boolean).length >= 2);
  }
  assert.ok(turnedPage);
  assert.ok(rooks.every((positions) => positions.size > 2), 'both players move a piece');
  assert.deepEqual(audience.slice(0, 5), [0, 1, 2, 1, 0]);
  assert.ok(ball.some(({ y }) => y > 0.7), 'the ball rises above the children');
  assert.ok(ball.some(({ y }) => y < 0.3), 'the ball drops back into their hands');
});

test('a shower turns approaching visitors around and wet benches delay the next visit', () => {
  for (const untilRain of [2, 17]) {
    let frame = createStreetSimulation(4470, day);
    let previous = [];
    for (let tick = 0; tick < 10 * (untilRain + 30); tick++) {
      frame = advanceStreetSimulation(frame, tick < untilRain * 10 ? day : rain);
      previous = checkWalks(frame.parkLife, previous);
    }
    assert.equal(paint(frame.parkLife).length, 0);
    for (let tick = 0; tick < 179; tick++) {
      frame = advanceStreetSimulation(frame, day);
      assert.equal(frame.parkLife.garden.reading, undefined);
      assert.equal(frame.parkLife.garden.chess, undefined);
    }
    frame = advanceStreetSimulation(frame, day);
    assert.ok(frame.parkLife.garden.reading && frame.parkLife.garden.chess);
  }
});

test('the musician and child turn smoothly when a shower interrupts their arrival', () => {
  for (const [seed, dryTicks, visitor] of [[4470, 232, 0], [4471, 132, 1]]) {
    let frame = createStreetSimulation(seed, day);
    let previous = [];
    for (let tick = 0; tick < dryTicks + 90; tick++) {
      const weather = tick < dryTicks ? day : rain;
      frame = advanceStreetSimulation(frame, { ...weather, delta: 1 / 60 });
      previous = checkWalks(frame.parkLife, previous);
      if (tick === dryTicks) {
        const { garden, time } = frame.parkLife;
        assert.equal(garden.show.interruptedAt, time);
        assert.ok(lawnVisitors(garden.show, time)[visitor].stride > 0);
      }
    }
  }
});

test('a shower during a pass leaves time to catch the ball and take it back to the plaza', () => {
  let frame = createStreetSimulation(4471, day);
  let airborne = false;
  let caught = false;
  let before;
  for (let tick = 0; tick < 200; tick++) {
    frame = advanceStreetSimulation(frame, airborne ? rain : day);
    const shot = paint(frame.parkLife, true).find(({ color }) => color === '#ec5932');
    if (shot) {
      if (before) {
        assert.ok(Math.hypot(shot.x - before.x, shot.y - before.y, shot.z - before.z) < 0.23);
      }
      airborne ||= shot.y > 0.55;
      caught ||= airborne && shot.y < 0.3;
    } else if (before) {
      assert.ok(caught);
      assert.ok(Math.abs(before.x - parkPlaza.x) < 0.25, 'the child carries the ball away from the play area');
    }
    before = shot;
  }
  assert.ok(caught);
  assert.equal(before, undefined);
});

test('a paused first frame respects the local clock, then redraws preserve the group until the next tick', () => {
  const morning = { ...day, localHour: 9, weekend: false, reducedMotion: true };
  const still = advanceStreetSimulation(createStreetSimulation(4470, morning), morning);
  assert.ok(still.parkLife.garden.reading);
  assert.equal(still.parkLife.garden.chess, undefined);
  assert.equal(still.parkLife.garden.show, undefined);
  const paused = advanceStreetSimulation(still, { ...day, speed: 0 });
  assert.deepEqual(paused.parkLife, still.parkLife);
  const resumed = advanceStreetSimulation(paused, day);
  assert.ok(resumed.parkLife.garden.chess && resumed.parkLife.garden.show);
  const night = { ...day, localHour: 23, daylight: 0 };
  const asleep = advanceStreetSimulation(createStreetSimulation(4470, night), night);
  assert.equal(paint(asleep.parkLife).length, 0);
});

const taskbarHeight = 44;
function gardenView(width, height, zoom = 1, focus = 'park') {
  const aspect = width / height;
  const camera = new PerspectiveCamera(60, aspect, 0.1, 1000);
  const street = new Group();
  const scenery = new Group();
  frameCity({ street, scenery, vehicleBodies: new Group() }, {
    aspect, projectionX: camera.projectionMatrix.elements[0], height, taskbarHeight, zoom, focus,
  });
  return { camera, street, scenery, hidden: gardenBehindCamera(street.matrix) };
}

test('garden close-ups stay above the path and frame the seated visitors at every zoom step', () => {
  const visit = { start: 0, end: 30 };
  const { reader, white, black } = gardenSeats({ reading: visit, chess: visit }, 15);
  const subjects = { reading: [reader], chess: [white, black] };
  for (const [width, height] of [[1920, 1080], [2560, 1080], [1440, 900], [844, 390], [390, 844]]) {
    for (const [focus, visitors] of Object.entries(subjects)) {
      for (let zoom = 1.25; zoom <= 6; zoom += 0.25) {
        const { camera, street, scenery, hidden } = gardenView(width, height, zoom, focus);
        const view = `${focus} at ${width}×${height}, zoom ${zoom}`;
        const eye = scenery.worldToLocal(camera.position.clone());
        assert.ok(eye.y > PARK_WALKWAY_Y, `${view} above the path`);
        assert.equal(hidden, false, view);
        for (const { x, z } of visitors) {
          for (const y of [PARK_WALKWAY_Y, 0.6]) {
            const point = street.localToWorld(new Vector3(x, y, z)).project(camera);
            assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1, view);
            assert.ok((1 - point.y) * height / 2 < height - taskbarHeight, `${view} above the taskbar`);
          }
        }
      }
    }
  }
});

test('the landscape view skips the near path but still draws the performer and both listeners', () => {
  const wide = gardenView(1440, 900).hidden;
  const portrait = gardenView(390, 844).hidden;
  assert.equal(wide, true);
  assert.equal(portrait, false);
  let frame = createStreetSimulation(4470, day);
  for (let tick = 0; tick < 20; tick++) {
    frame = advanceStreetSimulation(frame, { ...day, speed: 8 });
  }
  const full = paint(frame.parkLife, portrait);
  const visible = paint(frame.parkLife, wide);
  assert.ok(full.length > visible.length);
  assert.deepEqual(visible, full.filter(({ z }) => z < 20));
  assert.ok(visible.some(({ color }) => color === '#b14d29'), 'the guitar is present');
  const group = lawnVisitors(frame.parkLife.garden.show, frame.walkingSeconds);
  for (const person of group) {
    assert.equal(person.settled, 1);
    assert.ok(visible.some(({ x, z }) => Math.hypot(person.x - x, person.z - z) < 0.05));
  }
  const [player, ...listeners] = group;
  for (const listener of listeners) {
    const towardPlayer = Math.atan2(listener.z - player.z, player.x - listener.x);
    assert.ok(Math.cos(listener.heading - towardPlayer) > 0.999);
  }
});
