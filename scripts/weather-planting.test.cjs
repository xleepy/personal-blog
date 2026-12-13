/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production planting geometry and camera. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

test('stacked planters vary by floor and keep their shape between seasons', (t) => {
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { fillPlanter } = load('metropolis/planting.ts');
  function profile(y, season) {
    const body = new MeshBuilder();
    fillPlanter(body, new MeshBuilder(), [2, y, 1], 0.4, season);
    const geometry = body.build();
    t.after(() => geometry.dispose());
    geometry.computeBoundingBox();
    return geometry.boundingBox.max.y - y;
  }
  const heights = new Set();
  for (const y of [1, 2, 3, 4, 5, 6]) {
    const height = profile(y, 'winter');
    assert.equal(profile(y, 'summer'), height);
    heights.add(height.toFixed(2));
  }
  assert.ok(heights.size > 1);
});

test('partially visible plots stay intact while offscreen plants can cast a shadow without drawing their snow', (t) => {
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { buildPlantedSurfaces } = load('metropolis/plantingVisibility.ts');
  const body = new MeshBuilder();
  const snow = new MeshBuilder();
  const paint = new THREE.Color();
  const plantings = [5, 1.3, 1.05, 0].map((x) => () => {
    body.triangle([x - 0.1, 0, 0], [x + 0.1, 0, 0], [x, 0.3, 0], paint);
    snow.triangle([x - 0.1, 0.2, 0], [x + 0.1, 0.2, 0], [x, 0.32, 0], paint);
  });
  const plots = buildPlantedSurfaces({ body, snow, plantings });
  t.after(() => {
    plots.body.dispose();
    plots.snow.dispose();
  });

  const clip = new THREE.Matrix4();
  plots.framePlantings(clip, 0);
  function visible(geometry) {
    return Array.from(geometry.index.array.slice(0, geometry.drawRange.count));
  }
  const inView = [6, 7, 8, 9, 10, 11];
  assert.deepEqual(visible(plots.body), inView);
  assert.deepEqual(visible(plots.snow), inView);
  plots.selectPlantings(null, { overrideMaterial: {} });
  assert.deepEqual(visible(plots.body), [...inView, 3, 4, 5]);
  plots.selectPlantings(null, { overrideMaterial: null });
  assert.deepEqual(visible(plots.body), inView);

  // Only the tips clear the taskbar, then the whole plant disappears.
  plots.framePlantings(clip, 0.65);
  assert.deepEqual(visible(plots.body), inView);
  plots.framePlantings(clip, 0.67);
  assert.deepEqual(visible(plots.body), []);
  assert.deepEqual(visible(plots.snow), []);
  clip.makeTranslation(-5, 0, 0);
  plots.framePlantings(clip, 0);
  assert.deepEqual(visible(plots.body), [0, 1, 2]);
  assert.deepEqual(visible(plots.snow), [0, 1, 2]);
});

test('changing the camera hides and restores foreground beds without uploading indices on a steady frame', (t) => {
  const { frameCity } = load('metropolis/framing.ts');
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { createCitySunlight } = load('citySunlight.ts');
  const city = createMetropolisGeometry('winter');
  const sunlight = createCitySunlight();
  t.after(() => {
    city.dispose();
    sunlight.dispose();
  });
  const groups = { scenery: new THREE.Group(), street: new THREE.Group(), vehicleBodies: new THREE.Group() };
  function frame(width, height, zoom) {
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(60, aspect);
    const projectionX = camera.projectionMatrix.elements[0];
    frameCity(groups, { aspect, height, projectionX, taskbarHeight: 44, zoom, focus: 'park' });
    const clip = sunlight.frameGround(groups.scenery.matrix, camera.projectionMatrix);
    city.framePlantings(clip, 44 / height);
    return [city.body, city.snow].map((layer) => layer.drawRange.count);
  }
  const portrait = frame(390, 844, 1);
  const versions = [city.body.index.version, city.snow.index.version];
  assert.deepEqual(frame(390, 844, 1), portrait);
  assert.deepEqual([city.body.index.version, city.snow.index.version], versions);
  const desktop = frame(1440, 900, 1);
  const zoomed = frame(390, 844, 2.5);
  for (let i = 0; i < portrait.length; i++) {
    assert.ok(zoomed[i] < desktop[i] && desktop[i] < portrait[i]);
  }
  assert.deepEqual(frame(390, 844, 1), portrait);
});
