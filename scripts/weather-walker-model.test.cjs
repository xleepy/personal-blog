/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production pedestrian painter. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');

const { drawWalker, WALKER_PARTS } = loadCanvas('metropolis/walkerModel.ts');

function draw(pose, opening = 0) {
  const parts = [];
  const canopies = [];
  const collect = (target) => (position, size, paint, lean = 0) => target.push({ position, size, paint, lean });
  const umbrella = opening ? { opening, paint: collect(canopies) } : undefined;
  drawWalker(collect(parts), { index: 0, phase: 0, stride: 0, outfit: 'shirt', ...pose, umbrella });
  return { parts, canopies };
}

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

test('walking, sitting and waving through weather transitions stay inside the shared instance budget', () => {
  for (let index = 0; index < 35; index++) {
    for (const outfit of ['shirt', 'coat', 'raincoat']) {
      for (const sit of [0, 0.5, 1]) {
        const pose = { index, outfit, sit, phase: 1, stride: 1 - sit, gesture: { heading: 1, lift: 1, nod: 0 } };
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
