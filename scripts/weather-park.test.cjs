/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production city geometry. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

function parkLayers(season) {
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { CityLights } = load('metropolis/cityLights.ts');
  const { buildPark } = load('metropolis/landscape.ts');
  const layers = { body: new MeshBuilder(), snow: new MeshBuilder(), lights: new CityLights(), season, plantings: [] };
  buildPark(layers);
  return layers;
}

test('planting turns with the local calendar while holiday decorations stay in December and January', () => {
  const { getSolarVisuals } = load('solar.ts');
  const { getCityAppearance } = load('metropolis/appearance.ts');
  const seasons = ['winter', 'spring', 'summer', 'autumn'];
  for (const [index, month] of [11, 2, 5, 8].entries()) {
    const midnight = Date.UTC(2026, month, 1) - 3600000;
    for (const latitude of [50, -34]) {
      const localSeason = latitude > 0 ? index : (index + 2) % 4;
      for (const seconds of [-1, 0]) {
        const time = new Date(midnight + seconds * 1000);
        const sky = getSolarVisuals(time, latitude, 14, 3600);
        const appearance = getCityAppearance({ month: sky.calendarMonth, latitude, precipitation: 'none' });
        const expected = seconds < 0 ? seasons.at(localSeason - 1) : seasons[localSeason];
        assert.equal(appearance.season, expected);
        assert.equal(appearance.winter, expected === 'winter');
        assert.equal(appearance.holidaySeason, month === 11 && seconds === 0);
      }
    }
  }
});

test('the park cherry blossoms, fills out, turns gold and sheds its crown, while firs stay green', (t) => {
  const { buildPlantedSurfaces } = load('metropolis/plantingVisibility.ts');

  function planting(season) {
    const { body: park, snow: cover } = buildPlantedSurfaces(parkLayers(season));
    t.after(() => {
      park.dispose();
      cover.dispose();
    });

    // Sample the two existing trees beside the footpaths, above the flower beds.
    function crown(geometry, x, z) {
      const { position, color } = geometry.attributes;
      const bounds = new THREE.Box3();
      const paint = new THREE.Color(0);
      const point = new THREE.Vector3();
      const tint = new THREE.Color();
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i);
        if (point.y > 0.5 && Math.abs(point.x - x) < 0.7 && Math.abs(point.z - z) < 0.7) {
          bounds.expandByPoint(point);
          paint.add(tint.fromBufferAttribute(color, i));
        }
      }
      assert.ok(!bounds.isEmpty());
      return { paint, width: bounds.max.x - bounds.min.x };
    }
    const fir = crown(park, 3.8, 10.05);
    assert.ok(fir.paint.g > fir.paint.r);
    const cherry = crown(park, -5.2, 16.7);
    const covered = crown(cover, -5.2, 16.7);
    assert.ok(covered.width > 0, 'snow follows branches as well as foliage');
    return cherry;
  }

  const spring = planting('spring');
  const summer = planting('summer');
  const autumn = planting('autumn');
  const winter = planting('winter');
  assert.ok(spring.paint.r > spring.paint.b && spring.paint.b > spring.paint.g);
  assert.ok(summer.paint.g > summer.paint.r && summer.width > spring.width);
  assert.ok(autumn.paint.r > autumn.paint.g && autumn.paint.g > autumn.paint.b);
  assert.ok(winter.width < summer.width && winter.paint.r < autumn.paint.r);
});

test('the holly by the plaza shows separate berry clusters below the snow line', (t) => {
  const { buildPlantedSurfaces } = load('metropolis/plantingVisibility.ts');
  const { body, snow } = buildPlantedSurfaces(parkLayers('winter'));
  const material = new THREE.MeshBasicMaterial();
  const shrubs = new THREE.Mesh(body, material);
  const cover = new THREE.Mesh(snow, material);
  t.after(() => {
    body.dispose();
    snow.dispose();
    material.dispose();
  });

  // Sample visible red faces, not just vertices that might be hidden behind leaves or snow.
  const { color, position } = body.attributes;
  const visibleFruit = [];
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 0, 1);
  for (let i = 0; i < position.count; i += 3) {
    const x = position.getX(i);
    if (Math.abs(x + 3.6) > 0.6 || Math.abs(position.getZ(i) - 15.3) > 0.31 || color.getX(i) < 5 * color.getY(i)) {
      continue;
    }
    const face = new THREE.Triangle().setFromAttributeAndIndices(position, i, i + 1, i + 2);
    face.getMidpoint(ray.ray.origin);
    ray.ray.origin.z = 16;
    const hit = ray.intersectObjects([shrubs, cover])[0];
    if (hit?.object === shrubs && hit.face.a === i) {
      visibleFruit.push(hit.point.x);
      assert.ok(hit.point.y < 0.35);
    }
  }
  // Neighbouring clusters have a gap of at least one berry diameter.
  visibleFruit.sort((a, b) => a - b);
  const gaps = visibleFruit.filter((x, i) => i > 0 && x - visibleFruit[i - 1] > 0.045);
  assert.ok(gaps.length >= 2);
});

for (const season of ['summer', 'winter']) {
  test(`park planting and the shelter leave seated residents and the bus queue visible in ${season}`, (t) => {
    checkSightLines(t, season);
  });
}

function checkSightLines(t, season) {
  const { buildPlantedSurfaces } = load('metropolis/plantingVisibility.ts');
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { frameCity } = load('metropolis/framing.ts');
  const { PARK_ROUTES } = load('metropolis/residentRoutes.ts');
  const { QUEUE_CAPACITY, queuePosition, curbPose } = load('metropolis/transit.ts');
  const layers = parkLayers(season);
  const asphalt = buildRoadNetwork(layers.body, layers.lights, layers.snow);
  const { body, snow } = buildPlantedSurfaces(layers);
  const material = new THREE.MeshBasicMaterial();
  const scenery = [body, snow, asphalt].map((layer) => new THREE.Mesh(layer, material));
  t.after(() => {
    for (const mesh of scenery) {
      mesh.geometry.dispose();
    }
    material.dispose();
  });

  const subjects = {
    stop: Array.from({ length: QUEUE_CAPACITY }, (_, i) => curbPose(queuePosition(i))),
    park: PARK_ROUTES.map((route) => route.pose(route.seat)),
  };
  for (const [width, height] of [[390, 844], [1512, 753], [1280, 720], [1440, 900], [768, 1024]]) {
    const aspect = width / height;
    const projectionX = new THREE.PerspectiveCamera(60, aspect).projectionMatrix.elements[0];
    for (const [focus, people] of Object.entries(subjects)) {
      const headHeight = focus === 'park' ? 0.35 : 0.44;
      for (const zoom of [1, 2.5]) {
        const sceneryGroup = new THREE.Group();
        const street = new THREE.Group();
        const vehicleBodies = new THREE.Group();
        street.add(vehicleBodies);
        frameCity({ scenery: sceneryGroup, street, vehicleBodies },
          { aspect, projectionX, height, taskbarHeight: 44, zoom, focus });
        const camera = sceneryGroup.worldToLocal(new THREE.Vector3());
        for (const { x, z, height: ground } of people) {
          const head = sceneryGroup.worldToLocal(street.localToWorld(new THREE.Vector3(x, ground + headHeight, z)));
          const ray = new THREE.Raycaster(camera, head.clone().sub(camera).normalize(), 0, camera.distanceTo(head));
          const hit = ray.intersectObjects(scenery)[0];
          assert.ok(!hit, `${focus} at ${x}, ${width}×${height}, zoom ${zoom} obscured by ${hit?.point.toArray()}`);
        }
      }
    }
  }
}

test('full snow cover is visible on the upper edges of bare boughs and leaves the fork dark', (t) => {
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { buildTree } = load('metropolis/planting.ts');
  const body = new MeshBuilder();
  const snow = new MeshBuilder();
  buildTree(body, snow, [0, 0, 0], 1, 0, 'winter');
  const material = new THREE.MeshBasicMaterial();
  const bark = new THREE.Mesh(body.build(), material);
  const cover = new THREE.Mesh(snow.build(), material);
  t.after(() => {
    bark.geometry.dispose();
    cover.geometry.dispose();
    material.dispose();
  });

  // Look straight into the first pair of boughs, halfway up from the fork.
  function visibleSurface(x) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 0.445, 2), new THREE.Vector3(0, 0, -1));
    return ray.intersectObjects([bark, cover])[0]?.object;
  }
  assert.equal(visibleSurface(0), bark);
  for (const side of [-1, 1]) {
    assert.equal(visibleSurface(side * 0.08), cover);
    assert.equal(visibleSurface(side * 0.1), bark);
  }
});
