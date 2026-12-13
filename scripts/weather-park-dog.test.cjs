/* eslint-disable @typescript-eslint/no-require-imports -- Exercise both turns of the park walk. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { parkVisitor, PARK_VISITS } = loadCanvas('metropolis/parkVisitors');
const { parkPathDepth } = loadCanvas('metropolis/parkRoutes');
const { drawDog, DOG_PARTS } = loadCanvas('metropolis/dogModel');
const { WALK_RAMP } = loadCanvas('metropolis/street');

test('the dog rounds both ends on foot and the leash pivots with the collar', () => {
  const walk = PARK_VISITS[0];
  const duration = (walk.end - walk.start) / walk.pace + WALK_RAMP;
  for (const turn of [duration - walk.offset, 2 * duration + walk.rest - walk.offset]) {
    let previous;
    let moving = 0;
    for (let frame = -15; frame <= 24 * walk.rest + 15; frame++) {
      const time = turn + frame / 24;
      const { pose, dog } = parkVisitor(0, time);
      assert.ok(Math.abs(dog.z - parkPathDepth(dog.x)) < 0.51);
      if (previous) {
        assert.ok(Math.cos(dog.heading - previous.heading) > 0.98);
        const dx = dog.x - previous.x;
        const dz = dog.z - previous.z;
        if (!pose.stride && Math.hypot(dx, dz) > 0.005) {
          moving++;
          assert.ok(dog.stride > 0 && dog.phase > previous.phase);
          assert.ok(dx * Math.cos(dog.heading) - dz * Math.sin(dog.heading) > 0);
        }
      }
      const parts = [];
      drawDog((actor) => (...args) => parts.push({ actor, args }), dog, time);
      assert.equal(parts.length, DOG_PARTS);
      const { actor: leash, args: [, size, , tilt] } = parts.at(-1);
      assert.ok(Math.abs(leash.x - pose.x - 0.105 * Math.cos(pose.heading) - 0.08 * Math.sin(pose.heading)) < 1e-8);
      assert.ok(Math.abs(leash.z - pose.z + 0.105 * Math.sin(pose.heading) - 0.08 * Math.cos(pose.heading)) < 1e-8);
      const reach = size[0] * Math.cos(tilt);
      const collarX = leash.x + reach * Math.cos(leash.heading);
      const collarZ = leash.z - reach * Math.sin(leash.heading);
      assert.ok(Math.abs(collarX - dog.x - 0.086 * Math.cos(dog.heading)) < 1e-8);
      assert.ok(Math.abs(collarZ - dog.z + 0.086 * Math.sin(dog.heading)) < 1e-8);
      previous = dog;
    }
    assert.ok(moving > 40);
  }
});
