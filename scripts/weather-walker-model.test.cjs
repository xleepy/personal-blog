/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production pedestrian painter. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');

const { drawWalker, WALKER_PARTS } = loadCanvas('metropolis/walkerModel.ts');
const { walkingPhase } = loadCanvas('metropolis/walkingGait.ts');

function draw(pose, opening = 0) {
  const parts = [];
  const canopies = [];
  const collect = (target) => (position, size, paint, lean = 0) => target.push({ position, size, paint, lean });
  const umbrella = opening ? { opening, paint: collect(canopies) } : undefined;
  drawWalker(collect(parts), { index: 0, phase: 0, stride: 0, outfit: 'shirt', ...pose, umbrella });
  return { parts, canopies };
}

test('a sole on the ground stays in place as the walker advances', () => {
  const pace = 0.8;
  const plantedSteps = [0, 0];
  const uprightHeight = Math.max(...draw({}).parts.map(({ position, size }) => position[1] + size[1] / 2));
  let longestStep = 0;
  let previous = [];
  for (let frame = 0; frame < 180; frame++) {
    const distance = pace * frame / 60;
    const { parts } = draw({ phase: walkingPhase(distance), stride: 1 });
    const soles = parts.filter(({ paint }) => paint === '#e4d8ba').map(({ position, size }) => ({
      along: distance + position[0],
      onGround: position[1] - size[1] / 2 < 0.00051,
    }));
    assert.equal(soles.length, 2);
    longestStep = Math.max(longestStep, Math.abs(soles[0].along - soles[1].along));
    assert.ok(soles.some(({ onGround }) => onGround), 'one foot supports the walker throughout a step');
    for (const [side, sole] of soles.entries()) {
      if (sole.onGround && previous[side]?.onGround) {
        assert.ok(Math.abs(sole.along - previous[side].along) < 0.00001);
        plantedSteps[side]++;
      }
    }
    previous = soles;
  }
  assert.ok(plantedSteps.every((count) => count > 70), 'both feet spend successive frames on the ground');
  assert.ok(longestStep < uprightHeight * 2 / 3, 'a walker keeps a compact stride at full pace');
});

test('knees bend through the swing without shortening the legs or snapping straight', () => {
  for (const index of [0, 2, 3]) {
    const lengths = [];
    let previousKnee;
    for (let frame = 0; frame <= 120; frame++) {
      const { parts } = draw({ index, phase: frame * Math.PI / 60, stride: 1 });
      const [thigh, shin] = parts.filter(({ size }) => size[0] === 0.048 || size[0] === 0.04);
      lengths.push(thigh.size[1], shin.size[1]);
      // Follow the painted end of the thigh as it rotates about the hip.
      const knee = [
        thigh.position[0] - Math.sin(thigh.lean) * thigh.size[1] / 2,
        thigh.position[1] + Math.cos(thigh.lean) * thigh.size[1] / 2,
      ];
      if (previousKnee) {
        assert.ok(Math.hypot(knee[0] - previousKnee[0], knee[1] - previousKnee[1]) < 0.012);
      }
      previousKnee = knee;
    }
    assert.ok(Math.min(...lengths) > 0.86 * Math.max(...lengths), 'the thigh and shin keep their length');
  }
});

test('shoes roll through the air and land flat without clipping the path', () => {
  const pitches = [];
  for (let frame = 0; frame <= 120; frame++) {
    const { parts } = draw({ phase: frame * Math.PI / 60, stride: 1 });
    const [shoe, sole] = parts.filter(({ paint }) => paint === '#303945' || paint === '#e4d8ba');
    assert.equal(shoe.lean, sole.lean);
    const { size, position, lean } = sole;
    const bottom = position[1] - (Math.abs(Math.sin(lean)) * size[0] + Math.cos(lean) * size[1]) / 2;
    assert.ok(bottom >= 0);
    if (frame >= 60) {
      assert.ok(lean === 0, 'the planted sole stays flat');
    }
    pitches.push(lean);
  }
  assert.ok(pitches[15] < 0 && pitches[45] > 0, 'toe down after lift-off, heel first on approach');
});

test('standing still and sitting are independent of the last step', () => {
  for (const sit of [0, 1]) {
    const rest = draw({ sit }).parts;
    for (const [index, part] of draw({ sit, phase: 4.5 }).parts.entries()) {
      assert.deepEqual(part.position, rest[index].position);
      assert.ok(part.lean === rest[index].lean);
    }
  }
});

test('seasonal layers preserve the auburn walker, tote and signature scarf / umbrella colour', () => {
  const summer = draw({}).parts;
  const winter = draw({ outfit: 'coat' }).parts;
  const rain = draw({ outfit: 'raincoat' }, 1);
  for (const parts of [summer, winter, rain.parts]) {
    const colours = new Set(parts.map(({ paint }) => paint));
    assert.ok(colours.has('#ae512d'), 'hair');
    assert.ok(colours.has('#edb58b'), 'skin');
    assert.ok(colours.has('#f1d8a9'), 'tote');
  }
  assert.ok(winter.some(({ paint }) => paint === rain.canopies[0].paint));
  assert.notDeepEqual(summer, draw({ index: 1 }).parts);
});

test('a speaker lowers the right hand, grips an opening umbrella and keeps gesturing on the left', () => {
  const { createStreetSimulation, advanceStreetSimulation } = loadCanvas('metropolis/streetSimulation');
  const { umbrellaOpening } = loadCanvas('metropolis/residentMotion');
  const { STOP_ROUTE } = loadCanvas('metropolis/residentRoutes');
  const day = {
    delta: 1 / 60, solarHour: 13, daylight: 1, weekend: true, reducedMotion: false,
    grip: 1, parkActivity: 1, raining: false, outfit: 'shirt',
  };
  const rain = { ...day, grip: 0.78, parkActivity: 0.52, raining: true, outfit: 'raincoat' };
  // Keep the intended speaker in a two-person queue. A third
  // neighbour would move their first turn until after the shower begins.
  const initial = createStreetSimulation(42, day);
  const residents = initial.residents.slice(8, 10).map((person, place) => ({
    ...person, distance: STOP_ROUTE.queueDistance(place),
    activity: { kind: 'stop', joinedAt: initial.trafficSeconds },
  }));
  let frame = { ...initial, residents };
  let previous;
  let raisedRight = false;
  let raisedLeft = false;
  let opened = false;
  let opening;
  for (let tick = 0; tick < 300; tick++) {
    const weather = tick >= 102 && tick < 204 ? rain : day;
    frame = advanceStreetSimulation(frame, weather);
    const { pose, lookIndex, gesture } = frame.walkingResidents.find(({ id }) => id === 9);
    opening = umbrellaOpening(lookIndex, frame.umbrellaOpen, pose.umbrella);
    const { parts, canopies } = draw({ ...pose, index: lookIndex, gesture, outfit: weather.outfit }, opening);
    const hands = parts.filter(({ size }) => size[0] === 0.034 && size[1] === 0.038);
    assert.equal(hands.length, 2);
    if (previous) {
      for (const [side, { position }] of hands.entries()) {
        const change = position.map((value, axis) => value - previous[side].position[axis]);
        assert.ok(Math.hypot(...change) < 0.04, `hand ${side} jumped at tick ${tick}`);
      }
    }
    previous = hands;
    const [left, right] = hands;
    raisedRight ||= opening === 0 && right.position[0] > 0.12;
    raisedLeft ||= opening > 0 && left.position[0] > 0.12;
    opened ||= opening === 1;
    if (opening > 0) {
      const shaft = parts.find(({ paint }) => paint === '#3c4752');
      const top = canopies[0].position;
      const handle = shaft.position.map((center, axis) => 2 * center - top[axis]);
      assert.ok(handle.every((value, axis) => Math.abs(value - right.position[axis]) < 1e-8));
    }
  }
  assert.ok(raisedRight, 'the right hand first gestures in clear weather');
  assert.ok(raisedLeft, 'the left hand takes over during the shower');
  assert.ok(opened, 'the umbrella opens fully');
  assert.equal(opening, 0, 'the umbrella closes again');
});

test('walking, sitting and waving through weather transitions stay inside the shared instance budget', () => {
  for (let index = 0; index < 35; index++) {
    for (const outfit of ['shirt', 'coat', 'raincoat']) {
      for (const sit of [0, 0.5, 1]) {
        const pose = { index, outfit, sit, phase: 1, stride: 1 - sit, gesture: { leftHand: false, lift: 1, nod: 0 } };
        for (const opening of [0, 0.4, 1]) {
          const { parts, canopies } = draw(pose, opening);
          assert.ok(parts.length <= WALKER_PARTS);
          assert.equal(canopies.length, opening ? 1 : 0);
          for (const { position, size, lean } of [...parts, ...canopies]) {
            assert.ok(position.every(Number.isFinite) && Number.isFinite(lean));
            assert.ok(size.every((value) => Number.isFinite(value) && value > 0));
          }
        }
      }
    }
  }
});

test('a forward spacing adjustment keeps a planted sole in place', () => {
  const { createResidents, residentPose } = loadCanvas('metropolis/residents.ts');
  const { placeResidents } = loadCanvas('metropolis/pedestrianSpacing.ts');
  const { walkingFoot, walkingPhase } = loadCanvas('metropolis/walkingGait.ts');
  const [resident] = createResidents({ seed: 0, time: 5, daylight: 1, parkActivity: 1, localHour: 12, weekend: false });
  const person = {
    ...resident, distance: 2, phase: walkingPhase(0.10), stride: 1,
    activity: { kind: 'local', place: 'cafe', seat: 1, restUntil: null },
  };
  const before = residentPose(person);
  const cos = Math.cos(before.heading);
  const sin = Math.sin(before.heading);
  const passing = [{ x: before.x - 0.21 * cos, z: before.z + 0.21 * sin }];
  const [{ pose, offset }] = placeResidents([person], passing, [], 1 / 60);
  const travel = offset.x * cos - offset.z * sin;
  const footBefore = walkingFoot(before.phase, 1);
  const footAfter = walkingFoot(pose.phase, 1);
  assert.ok(travel > 0.05, 'passing pedestrians shift the visible body forward');
  assert.equal(footBefore.lift, 0);
  assert.equal(footAfter.lift, 0);
  assert.ok(Math.abs(travel + footAfter.along - footBefore.along) < 1e-8);
});

test('ground contacts follow seated feet and the rising road on both side streets', () => {
  const { walkerShadow, sideStreetIncline, vehicleShadow } = loadCanvas('metropolis/contactShadows.ts');
  const { cityStreet, parkStreet } = loadCanvas('metropolis/sideStreet.ts');
  const contacts = [];
  const part = (position, size, paint, lean) => contacts.push({ position, size, lean });
  walkerShadow(part, 0);
  walkerShadow(part, 1);
  assert.ok(contacts[1].position[0] > contacts[0].position[0], 'seated feet extend forward');
  for (const street of [cityStreet, parkStreet]) {
    let uphill = false;
    for (let distance = 1; distance < street.length - 1; distance += 0.1) {
      const pose = street.poseAt(distance);
      const incline = sideStreetIncline(street, distance);
      vehicleShadow(part, { kind: 'car' }, incline);
      const { position, lean } = contacts.at(-1);
      uphill ||= lean > 0;
      for (const offset of [-0.65, 0, 0.65]) {
        const surface = street.poseAt(distance + offset).height;
        assert.ok(pose.height + position[1] + Math.tan(lean) * offset > surface, 'shadow clears the slope');
      }
    }
    assert.ok(uphill);
  }
});

test('watch, coffee and groceries travel with a hand and the wind changes the canopy angle', () => {
  function prop(action, color) {
    return draw(action).parts.find(({ paint }) => paint === color);
  }
  const watch = '#d7e3ed';
  assert.ok(prop({ waiting: 5.5 }, watch).position[1] > prop({ waiting: 2 }, watch).position[1] + 0.1);
  const drink = '#663825';
  assert.ok(prop({ sip: 1, sit: 1 }, drink).position[1] > prop({ sip: 0, sit: 1 }, drink).position[1] + 0.065);
  const groceries = '#e3b46e';
  assert.ok(!prop({}, groceries));
  assert.ok(prop({ shoppingBag: true, stride: 1 }, groceries).position[1] > 0.06);
  const lean = (windAlong) => draw({ wind: 1, windAlong }, 1).canopies[0].lean;
  assert.ok(lean(-1) > lean(0) && lean(0) > lean(1));
  const cap = draw({ index: 1, wind: 1 }).parts;
  const brim = cap.find(({ paint }) => paint === '#344563');
  assert.ok(cap.some(({ position, size }) => size[1] === 0.038 && Math.abs(position[1] - brim.position[1]) < 0.025));
});
