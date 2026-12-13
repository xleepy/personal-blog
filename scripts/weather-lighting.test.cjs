/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production Three.js materials. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

test('lamps light the park, storefronts, bus stop and street without wrapping across the city', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { createNightLighting } = load('metropolis/nightLighting.ts');
  const city = createMetropolisGeometry('winter');
  const night = createNightLighting();
  t.after(city.dispose);
  t.after(night.dispose);
  night.setLamps(city.lamps);
  const shader = { ...THREE.ShaderLib.basic, uniforms: {} };
  night.receive(shader);
  const { data, width, height } = shader.uniforms.lampMap.value.image;

  const kinds = new Set();
  for (const lamp of city.lamps) {
    kinds.add(lamp.kind);
    // Sample the city-space footprint directly below the lamp on the 64 × 64 map.
    const column = Math.floor((lamp.x + 36) * width / 64);
    const row = Math.floor((lamp.z + 16) * height / 64);
    const pixel = (row * width + column) * 4;
    const red = data[pixel];
    const blue = data[pixel + 2];
    assert.ok(red + blue > 80, `missing light below ${lamp.kind} at ${lamp.x}, ${lamp.z}`);
    if (lamp.kind === 'shelter') {
      assert.ok(blue > red);
    }
    if (lamp.kind === 'park') {
      assert.ok(red > blue);
    }
  }
  assert.deepEqual(kinds, new Set(['shop', 'park', 'street', 'shelter']));
  for (let row = 0; row < height; row++) {
    assert.equal(data[row * width * 4], 0);
    assert.equal(data[((row + 1) * width - 1) * 4], 0);
  }
});

test('static surfaces and actors share a gradual dusk transition without rebuilding the light map', (t) => {
  const { createNightLighting } = load('metropolis/nightLighting.ts');
  const night = createNightLighting();
  t.after(night.dispose);
  const ground = { ...THREE.ShaderLib.basic, uniforms: {} };
  const actor = { ...THREE.ShaderLib.basic, uniforms: {} };
  night.receive(ground);
  night.receive(actor);
  const map = ground.uniforms.lampMap.value;
  assert.equal(map, actor.uniforms.lampMap.value);
  const lamp = { kind: 'park', x: 0, y: 0.54, z: 12, color: new THREE.Color('#ffcb80') };
  night.setLamps([lamp]);
  const version = map.version;
  assert.equal(ground.uniforms.lampStrength.value, 0);
  night.setIntensity(0.5);
  const dusk = actor.uniforms.lampStrength.value;
  night.setIntensity(1);
  assert.ok(dusk > 0 && dusk < ground.uniforms.lampStrength.value);
  night.setIntensity(0);
  assert.equal(actor.uniforms.lampStrength.value, 0);
  assert.equal(map.version, version);
  assert.ok(map.image.data.some(Boolean));
  night.setLamps([]);
  assert.ok(!map.image.data.some(Boolean), 'a new layout clears the previous light pools');
});
