/* eslint-disable @typescript-eslint/no-require-imports -- Exercise both turns of the park walk. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas } = require('./load-source.cjs');
const { createPartPainter } = loadCanvas('metropolis/actorPainter');
const { parkVisitor, PARK_VISITS } = loadCanvas('metropolis/parkVisitors');
const { parkPathDepth } = loadCanvas('metropolis/parkRoutes');
const { drawDog, DOG_PARTS } = loadCanvas('metropolis/dogModel');
const { WALK_RAMP } = loadCanvas('metropolis/street');

test('the dog plants each paw on the path while trotting in either direction', (t) => {
  const { advanceStreetSimulation, createStreetSimulation } = loadCanvas('metropolis/streetSimulation');
  const day = { delta: 1 / 24, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1, raining: false, reducedMotion: false };
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), DOG_PARTS);
  t.after(() => {
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.dispose();
  });
  const paint = createPartPainter();
  const tint = new THREE.Color('white');
  const matrix = new THREE.Matrix4();
  function pawContacts(dog, time) {
    const { place, commit } = paint(mesh, tint);
    drawDog(place, dog, time);
    commit();
    const contacts = new Map();
    for (let index = 0; index < mesh.count; index++) {
      mesh.getMatrixAt(index, matrix);
      const bottom = new THREE.Vector3(0, -0.5, 0).applyMatrix4(matrix);
      if (Math.abs(bottom.y - dog.height) < 1e-6) {
        contacts.set(index, bottom);
      }
    }
    return contacts;
  }

  const outbound = new Set();
  const returning = new Set();
  let frame = createStreetSimulation(42, day);
  let previous;
  for (let tick = 0; tick < 24 * 26; tick++) {
    frame = advanceStreetSimulation(frame, day);
    const { dog, pose } = frame.parkVisitors[0];
    const contacts = pawContacts(dog, frame.walkingSeconds);
    assert.ok(contacts.size >= 2, 'at least one pair supports the dog');
    if (contacts.size === 2) {
      const [a, b] = contacts.values();
      const pair = a.clone().sub(b).applyAxisAngle(new THREE.Vector3(0, 1, 0), -dog.heading);
      assert.ok(Math.abs(pair.x) > 0.15 && Math.abs(pair.z) > 0.05, 'opposite front and hind paws land together');
    }
    if (pose.stride === 1 && previous?.pose.stride === 1) {
      const travel = Math.hypot(dog.x - previous.dog.x, dog.z - previous.dog.z);
      const planted = dog.x > previous.dog.x ? outbound : returning;
      for (const [index, paw] of contacts) {
        const last = previous.contacts.get(index);
        if (last) {
          // The path curves slightly under the dog.
          assert.ok(paw.distanceTo(last) < 0.02 * travel, 'a planted paw stays put as the body moves forward');
          planted.add(index);
        }
      }
    }
    previous = { dog, pose, contacts };
  }
  assert.equal(outbound.size, 4);
  assert.equal(returning.size, 4);
});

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
