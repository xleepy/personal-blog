/* eslint-disable @typescript-eslint/no-require-imports -- Inspect the actual city meshes along resident routes. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

test('home routes reach the facade and occupied rooms remain visible behind balcony details', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { HOME_ROUTES } = load('metropolis/residentRoutes.ts');
  const { HOMES, APARTMENTS_PER_HOME } = load('metropolis/buildings.ts');
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const walls = new THREE.Mesh(city.body, material);
  const windows = new THREE.Mesh(city.windows.geometry, material);
  const snow = new THREE.Mesh(city.snow, material);
  t.after(() => {
    material.dispose();
    for (const geometry of [city.body, city.lights, city.windows.geometry, city.snow]) {
      geometry.dispose();
    }
  });

  const { position, color } = windows.geometry.attributes;
  const evening = { hour: 19, seconds: 5, darkness: 1, tint: new THREE.Color('#7188ac') };
  city.windows.update({ ...evening, occupied: 0 });
  const empty = color.array.slice();
  for (const [home, routes] of HOME_ROUTES.entries()) {
    const door = routes.out.pose(0);
    const origin = new THREE.Vector3(door.x, door.height + 0.3, door.z + 0.35);
    const entrance = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1)).intersectObject(walls)[0];
    assert.ok(Math.abs(entrance.point.z - door.z) < 0.025, 'resident starts at the entrance');
    for (let unit = 0; unit < APARTMENTS_PER_HOME; unit++) {
      city.windows.update({ ...evening, occupied: 1 << (home * APARTMENTS_PER_HOME + unit) });
      let visible = false;
      for (let i = 0; i < color.count; i += 6) {
        if (color.getX(i) <= empty[i * 3]) {
          continue;
        }
        const center = new THREE.Vector3().fromBufferAttribute(position, i)
          .lerp(new THREE.Vector3().fromBufferAttribute(position, i + 2), 0.5);
        assert.ok(Math.abs(center.z - door.z) < 0.05, 'light belongs to the correct building');
        // A lamp or curtain can cover the middle of a pane.
        for (const offset of [-0.09, 0, 0.09]) {
          const eye = center.clone().add(new THREE.Vector3(offset, 0.06, 1));
          const ray = new THREE.Raycaster(eye, new THREE.Vector3(0, 0, -1));
          visible ||= ray.intersectObjects([walls, windows, snow])[0]?.object === windows;
        }
      }
      assert.ok(visible, `home ${home}, unit ${unit} has a visible light in winter`);
    }
  }
  assert.equal(HOME_ROUTES.length, HOMES.length);
});

test('local visits keep clear of the furniture and the cafe stop is under its awning', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { LOCAL_ROUTES } = load('metropolis/residentRoutes.ts');
  const { streetDepth, SIDEWALK_OUTSIDE } = load('metropolis/street.ts');
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const walls = new THREE.Mesh(city.body, material);
  t.after(() => {
    material.dispose();
    for (const geometry of [city.body, city.lights, city.windows.geometry, city.snow]) {
      geometry.dispose();
    }
  });

  for (const routes of LOCAL_ROUTES) {
    for (const path of Object.values(routes)) {
      for (let distance = 0; distance <= path.length; distance += 0.1) {
        const { x, z } = path.pose(distance);
        assert.ok(z < streetDepth(x) - SIDEWALK_OUTSIDE);
      }
      const { x, z } = path.pose(path.stopAt);
      for (const offset of [-0.10, 0, 0.10]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x + offset, 0.54, z), new THREE.Vector3(0, -1, 0), 0, 0.45);
        assert.equal(ray.intersectObject(walls).length, 0);
      }
    }
  }
  const { cafe } = LOCAL_ROUTES[0];
  const spot = cafe.pose(cafe.stopAt);
  const awning = new THREE.Raycaster(new THREE.Vector3(spot.x, 0.82, spot.z), new THREE.Vector3(0, -1, 0), 0, 0.15);
  assert.ok(awning.intersectObject(walls).length > 0);
});

test('the second row has independent evening lights and snow above its apartments', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { COURTYARD_BLOCKS } = load('metropolis/buildings.ts');
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const roofs = new THREE.Mesh(city.snow, material);
  t.after(() => {
    material.dispose();
    for (const geometry of [city.body, city.lights, city.windows.geometry, city.snow]) {
      geometry.dispose();
    }
  });
  const { position, color } = city.windows.geometry.attributes;
  const evening = { hour: 19, seconds: 5, darkness: 1, tint: new THREE.Color('#7188ac') };
  city.windows.update({ ...evening, occupied: 0 });
  const empty = color.array.slice();
  city.windows.update({ ...evening, occupied: 4095 });
  for (const { x, z, width } of COURTYARD_BLOCKS) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 12, z), new THREE.Vector3(0, -1, 0));
    const roof = ray.intersectObject(roofs)[0];
    assert.ok(roof, 'snow covers each courtyard roof');
    let lit = false;
    for (let i = 0; i < position.count; i += 6) {
      if (Math.abs(position.getX(i) - x) > width / 2 || Math.abs(position.getZ(i) - z) > 1) {
        continue;
      }
      assert.ok(position.getY(i) < roof.point.y);
      assert.equal(color.getX(i), empty[i * 3], 'front-row residents cannot switch courtyard lights');
      lit ||= color.getX(i) > 0.24;
    }
    assert.ok(lit, 'courtyard has lit rooms in the evening');
  }
});

test('the tallest stepped office has visible panoramic glazing and keeps its workweek lighting schedule', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { TOWERS } = load('metropolis/buildings.ts');
  const [x, z, width, height] = TOWERS.reduce((tallest, tower) => tower[3] > tallest[3] ? tower : tallest);
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const walls = new THREE.Mesh(city.body, material);
  const windows = new THREE.Mesh(city.windows.geometry, material);
  t.after(() => {
    material.dispose();
    for (const geometry of [city.body, city.lights, city.windows.geometry, city.snow]) {
      geometry.dispose();
    }
  });

  const { position, color } = windows.geometry.attributes;
  // Hold the sky and clock constant so only the office schedule changes.
  const lighting = { hour: 16, seconds: 5, occupied: 0, darkness: 1, tint: new THREE.Color('#7188ac') };
  city.windows.update({ ...lighting, weekend: false });
  const weekday = color.array.slice();
  city.windows.update({ ...lighting, weekend: true });

  const forward = new THREE.Vector3(0, 0, -1);
  let shaftGlass;
  for (let i = 0; i < position.count; i += 6) {
    if (weekday[i * 3] <= color.getX(i)) {
      continue;
    }
    const lower = new THREE.Vector3().fromBufferAttribute(position, i);
    const upper = new THREE.Vector3().fromBufferAttribute(position, i + 2);
    const center = lower.clone().lerp(upper, 0.5);
    if (Math.abs(center.x - x) > width / 2 || center.z < z || center.z > z + width) {
      continue;
    }
    if (upper.x - lower.x < width * 0.09 || upper.y - lower.y < 0.2) {
      continue;
    }
    const eye = new THREE.Vector3(center.x, center.y, z + width);
    const ray = new THREE.Raycaster(eye, forward);
    if (ray.intersectObjects([walls, windows])[0]?.object === windows) {
      shaftGlass = ray.intersectObject(walls)[0];
      break;
    }
  }
  assert.ok(shaftGlass, 'a visible wide office pane switches off at the weekend');

  // Compare the recessed facade with the glass behind the scheduled panes.
  // This distinguishes repeated glazing from a single bright roof trim.
  const paint = (hit) => new THREE.Color().fromBufferAttribute(city.body.attributes.color, hit.face.a);
  const glass = paint(shaftGlass);
  let bands = 0;
  let inGlass = false;
  for (let y = height * 0.81; y < height * 0.95; y += 0.04) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z + width), forward);
    const hit = ray.intersectObject(walls)[0];
    assert.ok(hit && hit.point.z < shaftGlass.point.z && hit.point.z > z, 'upper facade is set back');
    const glazed = paint(hit).equals(glass);
    if (glazed && !inGlass) {
      bands++;
    }
    inGlass = glazed;
  }
  assert.ok(bands >= 2, 'multiple rows of glazing break up the upper facade');
});
