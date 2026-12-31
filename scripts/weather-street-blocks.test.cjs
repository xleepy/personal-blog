/* eslint-disable @typescript-eslint/no-require-imports -- Inspect the actual city meshes along resident routes. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

test('a sidestep on a shared bend leaves the route and other walkers unchanged', () => {
  const { roundedPavementRoute } = load('metropolis/residentRoutes.ts');
  const { SIDEWALK_Y } = load('metropolis/street.ts');
  const path = roundedPavementRoute([
    { x: 0, z: 0, height: SIDEWALK_Y },
    { x: 2, z: 0, height: SIDEWALK_Y },
    { x: 2, z: 2, height: SIDEWALK_Y },
  ]);
  const bend = path.distanceAt(1);
  const first = path.pose(bend);
  const original = { ...first };
  first.x += 0.2;
  first.heading += 0.5;
  const second = path.pose(bend);
  assert.deepEqual({ ...second }, original);
  assert.equal(path.pose(path.length).z, 2);
  assert.deepEqual({ ...second }, original);
  assert.deepEqual({ ...path.pose(bend) }, original);
});

test('open umbrellas clear the lamp posts on both home routes and every shop approach', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { HOME_ROUTES, LOCAL_ROUTES } = load('metropolis/residentRoutes.ts');
  const city = createMetropolisGeometry();
  t.after(() => city.dispose());
  const posts = city.lamps.filter(({ kind }) => kind === 'street')
    .map(({ x, z }) => ({ x, z: z - 0.11 }));
  assert.ok(posts.length > 0);
  const paths = [
    ...HOME_ROUTES.flatMap(({ out, back }) => [out, back]),
    ...LOCAL_ROUTES.flatMap(({ cafe, market }) => [...cafe, market]),
  ];
  for (const route of paths) {
    for (let distance = 0; distance < route.length; distance += 0.04) {
      const { x, z } = route.pose(distance);
      for (const post of posts) {
        assert.ok(Math.hypot(x - post.x, z - post.z) > 0.42, 'room for the canopy and hand offset');
      }
    }
  }
});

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
    city.dispose();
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

test('local visits keep to the pavement and the cafe chair supports the visitor under its awning', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { LOCAL_ROUTES } = load('metropolis/residentRoutes.ts');
  const { streetDepth, SIDEWALK_OUTSIDE, SIDEWALK_Y } = load('metropolis/street.ts');
  const { storefrontSite } = load('metropolis/buildings.ts');
  const { cafeFurniture } = load('metropolis/streetFurniture.ts');
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const walls = new THREE.Mesh(city.body, material);
  t.after(() => {
    material.dispose();
    city.dispose();
  });

  const furniture = cafeFurniture(storefrontSite(3));
  for (const routes of LOCAL_ROUTES) {
    for (const path of [...routes.cafe, routes.market]) {
      for (let distance = 0; distance <= path.length; distance += 0.1) {
        const { x, z } = path.pose(distance);
        assert.ok(z < streetDepth(x) - SIDEWALK_OUTSIDE);
      }
    }
    for (const [seat, route] of routes.cafe.entries()) {
      const chair = route.pose(route.stopAt);
      const expected = seat === 0 ? furniture.left : furniture.right;
      assert.equal(chair.x, expected.x);
      assert.equal(chair.z, expected.z);
      const cushion = new THREE.Raycaster(new THREE.Vector3(chair.x, 0.54, chair.z), new THREE.Vector3(0, -1, 0), 0, 0.45);
      const [groundContact] = cushion.intersectObject(walls);
      assert.ok(groundContact && Math.abs(groundContact.point.y - (SIDEWALK_Y + 0.138)) < 1e-6);
      const awning = new THREE.Raycaster(new THREE.Vector3(chair.x, 0.82, chair.z), new THREE.Vector3(0, -1, 0), 0, 0.15);
      assert.ok(awning.intersectObject(walls).length > 0);
    }
    const market = routes.market.pose(routes.market.stopAt);
    for (const offset of [-0.10, 0, 0.10]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(market.x + offset, 0.54, market.z), new THREE.Vector3(0, -1, 0), 0, 0.45);
      assert.equal(ray.intersectObject(walls).length, 0);
    }
  }
});

test('local routes turn gradually and stop facing the table or market stall', () => {
  const { LOCAL_ROUTES } = load('metropolis/residentRoutes.ts');
  for (const routes of LOCAL_ROUTES) {
    const [left, right] = routes.cafe;
    for (const [path, heading] of [[left, 0], [right, Math.PI], [routes.market, Math.PI / 2]]) {
      // Sample at the longest distance covered in one tick at ordinary walking pace.
      const ticks = Math.ceil(path.length / 0.016);
      const step = path.length / ticks;
      let previous = path.pose(0);
      for (let tick = 1; tick <= ticks; tick++) {
        const pose = path.pose(step * tick);
        const angle = pose.heading - previous.heading;
        const turn = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
        assert.ok(turn < Math.PI / 15, 'a walker turns less than twelve degrees per tick');
        assert.ok(Math.hypot(pose.x - previous.x, pose.z - previous.z) <= step * 1.001);
        previous = pose;
      }
      const stop = path.pose(path.stopAt);
      assert.equal(stop.sit, Number(path !== routes.market));
      assert.ok(Math.abs(stop.heading - heading) < 0.001);
    }
  }
});

test('daylight glass ignores room schedules until the lights become visible', (t) => {
  const { WindowLayer } = load('metropolis/windows.ts');
  const { HOMES, TOWERS } = load('metropolis/buildings.ts');
  const layer = new WindowLayer();
  layer.add({
    building: TOWERS.length + HOMES[0].block, floor: 0, column: 0, columns: 4,
    x: 0, y: 0, z: 0, halfWindow: 0.2, glass: new THREE.Color('#557582'), light: new THREE.Color('#ffb26b'),
  });
  const windows = layer.build();
  t.after(() => windows.geometry.dispose());
  const colors = windows.geometry.getAttribute('color');
  const noon = { hour: 12, seconds: 5, occupied: 0, darkness: 0, tint: new THREE.Color() };
  windows.update(noon);
  assert.ok(colors.getX(0) < colors.getX(2), 'the first draw shades the lower edge');
  const daylightVersion = colors.version;

  const afternoon = { ...noon, hour: 16, seconds: 6, occupied: 1, preparing: 1, darkness: 0.05 };
  windows.update(afternoon);
  assert.equal(colors.version, daylightVersion, 'no upload while the glow is zero');
  const sunset = { ...afternoon, tint: new THREE.Color('#7188ac') };
  windows.update(sunset);
  assert.equal(colors.version, daylightVersion + 1, 'a new sky tint still changes the glass');
  const unlit = colors.array.slice();
  windows.update({ ...sunset, darkness: 0.2 });
  assert.ok(colors.getX(0) > unlit[0], 'the occupied hallway lights up at dusk');
  windows.update(sunset);
  assert.deepEqual(colors.array, unlit, 'returning to daylight clears the glow');
});

test('the second row has independent evening lights and snow above its apartments', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { COURTYARD_BLOCKS } = load('metropolis/buildings.ts');
  const city = createMetropolisGeometry();
  const material = new THREE.MeshBasicMaterial();
  const roofs = new THREE.Mesh(city.snow, material);
  t.after(() => {
    material.dispose();
    city.dispose();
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
    city.dispose();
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
    const outsideTowerFootprint = Math.abs(center.x - x) > width / 2
      || center.z < z
      || center.z > z + width;
    if (outsideTowerFootprint) {
      continue;
    }

    const tooSmallForPanoramicPane = upper.x - lower.x < width * 0.09 || upper.y - lower.y < 0.2;
    if (tooSmallForPanoramicPane) {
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
