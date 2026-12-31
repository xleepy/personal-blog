/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the frame callback with real R3F uniform handling. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { createElement } = require('react');
const THREE = require('three');
const { applyProps } = require('@react-three/fiber/legacy');

const { loadCanvas: load } = require('./load-source.cjs');
const { setupFiber } = require('./setup-fiber.cjs');

const root = setupFiber();

test('city animations share the elapsed time between draws, including after a pause', (t) => {
  const { CITY_FRAME_PRIORITY, CityFrames, useCityFrame } = load('cityFrame.tsx');
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const street = [], rain = [];
  function Animations() {
    useCityFrame((_, delta) => {
      street.push(delta);
      now += 2;
    }, { priority: CITY_FRAME_PRIORITY.streetActivity });
    useCityFrame((_, delta) => rain.push(delta));
    return null;
  }

  const store = root.render(createElement(CityFrames, null, createElement(Animations)));
  for (const timestamp of [142, 184, 1484]) {
    now = timestamp;
    store.getState().advance(timestamp);
  }
  assert.deepEqual(street, [0.042, 0.042, 1.3]);
  assert.deepEqual(rain, street);
});

test('city outfits and the winter season follow forecasts and the local hemisphere', () => {
  const { getCityAppearance } = load('metropolis/appearance.ts');
  const preview = (overrides = {}) => getCityAppearance({
    month: 11, latitude: 50, temperature: 0, condition: 'clear', precipitation: 'none', ...overrides,
  });
  assert.equal(preview().winter, true);
  assert.equal(preview().holidaySeason, true);
  assert.equal(preview().outfit, 'coat');
  assert.equal(preview({ month: 1 }).holidaySeason, false);
  assert.equal(preview({ latitude: -34 }).winter, false);
  assert.equal(preview({ latitude: -34, month: 6 }).winter, true);
  const rain = preview({ condition: 'rain', precipitation: 'rain' });
  assert.equal(rain.outfit, 'raincoat');
  assert.equal(rain.grip, 0.78);
  const snow = preview({ month: 2, condition: 'snow', precipitation: 'snow' });
  assert.equal(snow.winter, false);
  assert.equal(snow.grip, 0.66);
  const rainAndFog = preview({ condition: 'fog', precipitation: 'rain' });
  assert.equal(rainAndFog.grip, 0.57);
  assert.equal(rainAndFog.outfit, 'raincoat');
  assert.equal(rainAndFog.parkActivity, 0.52);
});

test('snow waits for the first forecast, then accumulates, survives dry frost and melts on the city clock', () => {
  const { getSnowConditions } = load('metropolis/snow.ts');
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const day = { delta: 0.1, reducedMotion: false, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1 };
  const step = (frame, weather = {}, playback = {}) => advanceStreetSimulation(frame, {
    ...day, ...playback,
    snow: getSnowConditions({ source: 'Prague', winter: true, temperature: 0, precipitation: 'none', intensity: 0, override: null, ...weather }),
  });
  const loading = step(createStreetSimulation(), { temperature: undefined });
  assert.equal(loading.snowCover, null);
  assert.equal(step(loading, { temperature: 0.1 }).snowCover, 0);
  assert.equal(step(loading, { winter: false }).snowCover, 0);
  assert.equal(step(loading, { precipitation: 'rain', intensity: 1 }).snowCover, 0);
  const frozen = step(loading);
  assert.equal(frozen.snowCover, 1);
  const bare = step(frozen, { override: 0 }, { speed: 0 });
  assert.equal(bare.snowCover, 0);
  assert.equal(bare.trafficSeconds, frozen.trafficSeconds);
  const reset = step(bare, { source: 'Prague after reset' }, { speed: 0 });
  assert.equal(reset.snowCover, 1);
  assert.equal(reset.residents, bare.residents);
  assert.equal(step(reset, { source: 'Sydney', winter: false }).snowCover, 0);
  const snowfall = { precipitation: 'snow', temperature: -2, intensity: 1 };
  assert.equal(step(bare, { ...snowfall, intensity: 0 }).snowCover, 0);
  assert.equal(step(bare, snowfall, { reducedMotion: true }).snowCover, 0);
  const fresh = step(bare, snowfall, { speed: 8 });
  assert.ok(fresh.snowCover > 0 && fresh.snowCover < 1);
  let ordinary = bare;
  for (let i = 0; i < 8; i++) {
    ordinary = step(ordinary, snowfall);
  }
  assert.deepEqual(fresh, ordinary);
  assert.equal(step(fresh, {}, { solarHour: 23, daylight: 0 }).snowCover, fresh.snowCover);
  assert.equal(step(fresh, { winter: false, temperature: undefined }).snowCover, fresh.snowCover);
  const warm = { temperature: 6 };
  const partial = step(frozen, warm);
  assert.ok(partial.snowCover > 0 && partial.snowCover < 1);
  assert.ok(step(frozen, { ...warm, precipitation: 'rain', intensity: 1 }).snowCover < partial.snowCover);
  assert.equal(step(frozen, { ...warm, override: 0.35 }, { reducedMotion: true }).snowCover, 0.35);
  let frame = fresh;
  for (let i = 0; i < 60; i++) {
    frame = step(frame, snowfall, { speed: 8 });
  }
  assert.equal(frame.snowCover, 1);
  for (let i = 0; i < 80; i++) {
    frame = step(frame, warm, { speed: 8 });
  }
  assert.equal(frame.snowCover, 0);
});

test('settled snow slows cars and walkers even after snowfall stops', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  function run(cover) {
    let frame = createStreetSimulation(0);
    for (let i = 0; i < 24; i++) {
      frame = advanceStreetSimulation(frame, {
        delta: 1 / 24, reducedMotion: false, daylight: 1, solarHour: 12, grip: 1, parkActivity: 1,
        snow: { source: 'Prague', initial: cover, changePerSecond: 0, override: null },
      });
    }
    return frame;
  }
  const dry = run(0);
  const half = run(0.5);
  const deep = run(1);
  assert.equal(dry.trafficSeconds, deep.trafficSeconds);
  assert.ok(dry.walkingSeconds > half.walkingSeconds && half.walkingSeconds > deep.walkingSeconds);
  assert.ok(deep.parkWalkers.length < dry.parkWalkers.length);
  // The cyclist can enter ahead of the cars once the first dry forecast arrives.
  const speed = (frame) => frame.traffic[1].vehicles.find((vehicle) => vehicle.taxi).speed;
  assert.ok(speed(dry) > speed(half) && speed(half) > speed(deep));
});

test('asphalt holds rainwater after rain stops and dries on the city clock', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { advanceRoadWetness } = load('metropolis/roadWetness.ts');
  function step(previous, rainRate, options = {}) {
    return advanceStreetSimulation(previous, {
      delta: 0.1, daylight: 0, grip: 1, parkActivity: 1, solarHour: 22, raining: rainRate > 0, reducedMotion: false,
      roadWeather: { source: 'Prague', rainRate }, ...options,
    });
  }
  const initial = createStreetSimulation();
  assert.equal(step(initial, null).roadWetness, null);
  const dry = step(initial, 0);
  assert.equal(dry.roadWetness.amount, 0);
  const wet = step(initial, 8);
  assert.ok(wet.roadWetness.amount > step(initial, 2).roadWetness.amount);
  const gettingWet = step(dry, 8);
  assert.ok(gettingWet.roadWetness.amount > 0 && gettingWet.roadWetness.amount < wet.roadWetness.amount);

  const stopped = step(wet, 0, { delta: 0 });
  assert.equal(stopped.roadWetness.amount, wet.roadWetness.amount);
  assert.equal(step(stopped, 0, { speed: 0 }).roadWetness.amount, stopped.roadWetness.amount);
  assert.equal(step(stopped, null).roadWetness.amount, stopped.roadWetness.amount);
  const drying = step(stopped, 0);
  assert.ok(drying.roadWetness.amount > 0 && drying.roadWetness.amount < stopped.roadWetness.amount);
  assert.equal(step(stopped, 0, { delta: 15 }).roadWetness.amount, drying.roadWetness.amount);
  assert.ok(step(stopped, 0, { speed: 8 }).roadWetness.amount < drying.roadWetness.amount);
  assert.equal(step(stopped, 0, { reducedMotion: true }).roadWetness.amount, 0);
  assert.equal(step(stopped, 0, { roadWeather: { source: 'Oslo', rainRate: 0 } }).roadWetness.amount, 0);
  const dried = advanceRoadWetness(drying.roadWetness, { source: 'Prague', rainRate: 0 }, {
    seconds: 36, reducedMotion: false,
  });
  assert.equal(dried.amount, 0);
});

test('puddle impacts stop with the rain and existing ripples finish before the road dries', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const { puddleImpactAges } = load('metropolis/roadPuddles.ts');
  function step(previous, rainRate, options = {}) {
    return advanceStreetSimulation(previous, {
      delta: 0.1, daylight: 0, grip: 1, parkActivity: 1, solarHour: 22, raining: rainRate > 0, reducedMotion: false,
      roadWeather: { source: 'Prague', rainRate }, ...options,
    });
  }
  const initial = createStreetSimulation();
  const rain = step(initial, 8);
  assert.ok(rain.puddleRain.density > step(initial, 2).puddleRain.density);
  assert.equal(puddleImpactAges(rain.puddleRain, rain.trafficSeconds).youngest, 0);
  const paused = step(rain, 0, { speed: 0 });
  assert.equal(paused.puddleRain.end, rain.trafficSeconds);
  assert.equal(paused.trafficSeconds, rain.trafficSeconds);
  const stopped = step(rain, 0);
  const { youngest, oldest } = puddleImpactAges(stopped.puddleRain, stopped.trafficSeconds);
  assert.ok(youngest > 0 && oldest > youngest, 'only impacts from before the rain ended remain eligible');
  let drying = stopped;
  for (let frame = 0; frame < 9; frame++) {
    drying = step(drying, 0);
  }
  assert.equal(drying.puddleRain, null);
  assert.ok(drying.roadWetness.amount > 0.85, 'puddles outlast the rings');
  const calm = step(initial, 8, { reducedMotion: true });
  assert.equal(calm.puddleRain, null);
  assert.ok(calm.roadWetness.amount > 0.9);
  const moved = step(rain, 0, { roadWeather: { source: 'Oslo', rainRate: 0 } });
  assert.equal(moved.puddleRain, null);
});

test('lamp reflection anchors are over asphalt and stay constant within each triangle', (t) => {
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { CityLights } = load('metropolis/cityLights.ts');
  const body = new MeshBuilder();
  const asphalt = buildRoadNetwork(body, new CityLights(), new MeshBuilder());
  const pavement = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => {
    asphalt.dispose(); pavement.dispose(); material.dispose();
  });
  const mesh = new THREE.Mesh(asphalt, material);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const lamps = asphalt.getAttribute('lampReflection');
  assert.equal(pavement.hasAttribute('lampReflection'), false);
  assert.equal(lamps.count, asphalt.getAttribute('position').count);
  const anchors = new Map();
  function lamp(vertex) {
    return [lamps.getX(vertex), lamps.getY(vertex), lamps.getZ(vertex), lamps.getW(vertex)];
  }
  for (let vertex = 0; vertex < lamps.count; vertex += 3) {
    const [x, z, acrossX, acrossZ] = lamp(vertex);
    assert.deepEqual(lamp(vertex + 1), lamp(vertex));
    assert.deepEqual(lamp(vertex + 2), lamp(vertex));
    assert.ok(Math.abs(Math.hypot(acrossX, acrossZ) - 1) < 1e-6);
    anchors.set(`${x},${z}`, [x, z]);
  }
  assert.ok(anchors.size > 10);
  for (const [x, z] of anchors.values()) {
    ray.ray.origin.set(x, 0.5, z);
    assert.ok(ray.intersectObject(mesh).length > 0, 'every lamp reflection stays on the road');
  }
});

test('puddles stay inside the asphalt and keep the same patch across triangles', (t) => {
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { CityLights } = load('metropolis/cityLights.ts');
  const body = new MeshBuilder();
  const asphalt = buildRoadNetwork(body, new CityLights(), new MeshBuilder());
  const pavement = body.build();
  const material = new THREE.MeshBasicMaterial();
  t.after(() => {
    asphalt.dispose(); pavement.dispose(); material.dispose();
  });
  const mesh = new THREE.Mesh(asphalt, material);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const patches = asphalt.getAttribute('puddlePatch');
  assert.equal(pavement.hasAttribute('puddlePatch'), false);
  assert.equal(patches.count, asphalt.getAttribute('position').count);
  const layout = new Map();
  function patch(vertex) {
    return [patches.getX(vertex), patches.getY(vertex), patches.getZ(vertex), patches.getW(vertex)];
  }
  for (let vertex = 0; vertex < patches.count; vertex += 3) {
    const [x, z, width, depth] = patch(vertex);
    assert.deepEqual(patch(vertex + 1), patch(vertex));
    assert.deepEqual(patch(vertex + 2), patch(vertex));
    layout.set(`${x},${z}`, [x, z, width, depth]);
  }
  assert.ok(layout.size > 10);
  for (const [x, z, width, depth] of layout.values()) {
    for (const [dx, dz] of [[0, 0], [width * 0.8, 0], [-width * 0.8, 0], [0, depth * 0.8], [0, -depth * 0.8]]) {
      ray.ray.origin.set(x + dx, 0.5, z + dz);
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit, 'the puddle footprint lands on asphalt');
      assert.deepEqual(patch(hit.faceIndex * 3), [x, z, width, depth]);
    }
  }
});

test('snow patches cover the requested fraction and use stable coordinates across shared edges', (t) => {
  const { createSnowMask, setSnowCoordinates } = load('metropolis/snowSurface.ts');
  const mask = createSnowMask();
  const geometry = new THREE.BoxGeometry();
  t.after(() => {
    mask.dispose(); geometry.dispose();
  });
  const green = mask.image.data.filter((_, index) => index % 4 === 1);
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const covered = green.filter(value => value / 255 >= 1 - fraction).length / green.length;
    assert.ok(Math.abs(covered - fraction) < 0.01);
  }
  setSnowCoordinates(geometry);
  const { position, uv } = geometry.attributes;
  const seen = new Map();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getZ(i)].join(',');
    const coords = [uv.getX(i), uv.getY(i)];
    if (seen.has(key)) {
      assert.deepEqual(coords, seen.get(key));
    }
    seen.set(key, coords);
  }
  assert.equal(new Set([...seen.values()].map(String)).size, 4);
});

test('apartment windows follow their resident and other rooms follow the solar hour', (t) => {
  const { createMetropolisGeometry } = load('metropolis/geometry.ts');
  const { occupiedApartments } = load('metropolis/residents.ts');
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const city = createMetropolisGeometry();
  t.after(city.dispose);
  const tint = new THREE.Color('#7188ac');
  const colors = city.windows.geometry.getAttribute('color');
  function lit(hour, seconds, occupied, darkness = 1) {
    city.windows.update({ hour, seconds, occupied, darkness, tint });
    const windows = [];
    for (let i = 0; i < colors.count; i += 6) {
      if (colors.getX(i) > 0.24) {
        windows.push(i);
      }
    }
    return windows;
  }
  const evening = lit(19, 5, 0);
  assert.ok(evening.length > lit(3, 5, 0).length);
  assert.notDeepEqual(lit(19, 90, 0), evening);
  assert.equal(lit(12, 5, 4095, 0).length, 0);
  const initial = createStreetSimulation();
  const settings = { delta: 0.05, reducedMotion: false, daylight: 0, solarHour: 19, grip: 1, parkActivity: 1 };
  for (const person of initial.residents) {
    const atHome = { ...person, activity: { kind: 'home', since: 0, until: 5.01 } };
    const occupied = occupiedApartments([atHome], 5, 19);
    assert.ok(lit(19, 5, occupied).length > evening.length);
    const frame = advanceStreetSimulation({ ...initial, residents: [atHome] }, settings);
    assert.equal(frame.residents[0].activity.kind, 'out');
    assert.deepEqual(lit(19, 5, occupiedApartments(frame.residents, frame.trafficSeconds, 19)), evening);
  }
  const version = colors.version;
  lit(19, 5.5, 0);
  assert.equal(colors.version, version, 'unchanged windows do not upload another buffer every frame');
});

test('city close-ups keep people above the taskbar and reset to the night skyline', () => {
  const { frameCity } = load('metropolis/framing.ts');
  const { BUS_STOP, curbPose, queuePosition, QUEUE_CAPACITY } = load('metropolis/transit.ts');
  const { CROSSING_X, streetDepth } = load('metropolis/street.ts');
  const { PARK_BENCHES, benchDepth } = load('metropolis/parkRoutes.ts');
  const queueEnd = queuePosition(QUEUE_CAPACITY - 1);
  const subjects = {
    stop: [[BUS_STOP.x, curbPose(BUS_STOP.x).z], [queueEnd, curbPose(queueEnd).z]],
    crossing: [[CROSSING_X, streetDepth(CROSSING_X)]],
    park: [[PARK_BENCHES[1], benchDepth(PARK_BENCHES[1])]],
    homes: [[-2.48, 1.7]],
  };
  for (const [width, height] of [[390, 844], [1512, 753], [1280, 720], [844, 390], [568, 320]]) {
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(60, aspect);
    const projectionX = camera.projectionMatrix.elements[0];
    const district = new THREE.Group();
    const street = new THREE.Group();
    const vehicleBodies = new THREE.Group();
    const composition = new THREE.Group();
    composition.add(district, street);
    street.add(vehicleBodies);
    const groups = { scenery: district, street, vehicleBodies };
    let night;
    for (const pitch of [14, 57, 72]) {
      camera.rotation.set(pitch * Math.PI / 180, pitch / 10, 0, 'YXZ');
      camera.updateMatrixWorld();
      composition.quaternion.copy(camera.quaternion);
      const overview = { aspect, projectionX, height, taskbarHeight: 44, zoom: 1, focus: 'stop' };
      frameCity(groups, overview);
      const project = (group, x, y, z) => group.localToWorld(new THREE.Vector3(x, y, z)).project(camera);
      const origin = project(district, 0, 0, 0);
      night ??= origin;
      assert.ok(origin.distanceTo(night) < 1e-10);
      for (const x of PARK_BENCHES) {
        const feet = project(district, x, 0.035, benchDepth(x));
        assert.ok((1 - feet.y) * height / 2 < height - 44);
      }
      const doorHeight = () => project(vehicleBodies, BUS_STOP.x, 0.6, curbPose(BUS_STOP.x).z).y
        - project(vehicleBodies, BUS_STOP.x, 0, curbPose(BUS_STOP.x).z).y;
      const initialHeight = doorHeight();
      for (const [focus, points] of Object.entries(subjects)) {
        for (let zoom = 1.25; zoom <= 6; zoom += 0.25) {
          frameCity(groups, { ...overview, zoom, focus });
          for (const [x, z] of points) {
            for (const y of [0, 0.6]) {
              const screen = project(street, x, y, z);
              const aboveTaskbar = (1 - screen.y) * height / 2 < height - 44;
              const insideViewportAboveTaskbar = aboveTaskbar
                && Math.abs(screen.x) < 1
                && Math.abs(screen.y) < 1
                && Math.abs(screen.z) < 1;
              assert.ok(insideViewportAboveTaskbar,
                `${focus} at ${width}×${height}, zoom ${zoom}: ${screen.toArray()}`);
            }
          }
        }
        if (focus === 'stop') {
          assert.ok(doorHeight() > 4 * initialHeight);
        }
      }
      frameCity(groups, overview);
      const wide = aspect > 1;
      const halfWidth = 16 / projectionX;
      const widthFraction = wide ? 0.60 : 0.86;
      const centre = wide ? 0.21 : 0.08;
      const scale = Math.min(0.69, 2 * halfWidth * widthFraction / 29);
      const original = new THREE.Vector3(halfWidth * centre, -1.03 - scale * 0.35, -16)
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), -14 * Math.PI / 180).project(new THREE.PerspectiveCamera(60, aspect));
      if (height >= 720) {
        assert.ok(project(district, 0, 0, 0).distanceTo(original) < 1e-10);
      }
      assert.ok(project(district, 0, 0, 0).distanceTo(night) < 1e-10);
      assert.equal(doorHeight(), initialHeight);
    }
  }
});

// Reconstruct the camera view before the overview straightens verticals.
function perspectiveView(street) {
  const view = new THREE.Group();
  view.position.copy(street.position);
  view.quaternion.copy(street.quaternion);
  view.scale.copy(street.scale);
  return view;
}

test('city overview straightens distant facades without moving the ground plane', () => {
  const { frameCity } = load('metropolis/framing.ts');
  const { STREET_BLOCKS, streetFootprint } = load('metropolis/buildings.ts');
  const scenery = new THREE.Group();
  const street = new THREE.Group();
  const vehicleBodies = new THREE.Group();
  street.add(vehicleBodies);
  for (const [width, height] of [[1512, 731], [390, 710], [844, 390]]) {
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(60, aspect);
    const view = { aspect, height, taskbarHeight: 44, projectionX: camera.projectionMatrix.elements[0], focus: 'homes' };
    const project = (group, x, y, z) => group.localToWorld(new THREE.Vector3(x, y, z)).project(camera);
    for (const zoom of [1, 1.5, 2.5, 1]) {
      frameCity({ scenery, street, vehicleBodies }, { ...view, zoom });
      const original = perspectiveView(street);
      for (const index of [0, STREET_BLOCKS.length - 1]) {
        const { x, front } = streetFootprint(index);
        const ground = project(scenery, x, 0, front);
        const facade = project(scenery, x, 1.9, front);
        const originalGround = project(original, x, 0, front);
        const originalFacade = project(original, x, 1.9, front);
        assert.ok(ground.distanceTo(originalGround) < 1e-10, 'the ground plane keeps its projection');
        if (zoom === 1) {
          assert.ok(Math.abs(ground.x - facade.x) < 1e-10, 'overview keeps facades vertical');
        } else if (zoom === 2.5) {
          assert.ok(facade.distanceTo(originalFacade) < 1e-10, 'close-ups retain full perspective');
        } else {
          assert.ok(Math.abs(ground.x - facade.x) < Math.abs(originalGround.x - originalFacade.x),
            'the correction fades while zooming');
        }
      }
    }
  }
});

test('walkers stay upright across the overview and retain their apparent height at different depths', () => {
  const { frameCity } = load('metropolis/framing.ts');
  const { gardenPathDepth, parkPathDepth, PARK_WALKWAY_Y } = load('metropolis/parkRoutes.ts');
  const scenery = new THREE.Group();
  const street = new THREE.Group();
  const vehicleBodies = new THREE.Group();
  street.add(vehicleBodies);
  for (const [width, height] of [[1440, 900], [844, 390], [390, 844], [390, 710]]) {
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(60, aspect);
    const projectionX = camera.projectionMatrix.elements[0];
    const path = width < height ? gardenPathDepth : parkPathDepth;
    for (const zoom of [1, 1.5, 2.5, 1]) {
      frameCity({ scenery, street, vehicleBodies }, { aspect, height, taskbarHeight: 44, projectionX, zoom, focus: 'park' });
      const original = perspectiveView(street);
      for (const x of [-9, 0, 5]) {
        for (const z of [0, path(x)]) {
          const project = (group, y) => group.localToWorld(new THREE.Vector3(x, y, z)).project(camera);
          const feet = project(street, PARK_WALKWAY_Y);
          const head = project(street, PARK_WALKWAY_Y + 0.5);
          const oldFeet = project(original, PARK_WALKWAY_Y);
          const oldHead = project(original, PARK_WALKWAY_Y + 0.5);
          assert.ok(project(street, 0).distanceTo(project(scenery, 0)) < 1e-10);
          if (zoom === 1) {
            assert.ok(Math.abs(head.x - feet.x) < 1e-10, 'verticals through the feet align with the skyline');
            const heightRatio = (head.y - feet.y) / (oldHead.y - oldFeet.y);
            assert.ok(Math.abs(heightRatio - 1) < 0.03, 'straightening preserves the walker’s proportions');
            assert.ok((1 - feet.y) * height / 2 < height - 44, 'the feet clear the taskbar');
          } else if (zoom === 2.5) {
            assert.ok(head.distanceTo(oldHead) < 1e-10 && feet.distanceTo(oldFeet) < 1e-10);
          } else {
            assert.ok(Math.abs(head.x - feet.x) < Math.abs(oldHead.x - oldFeet.x));
          }
        }
      }
    }
  }
});

test('the overview straightens vehicle bodies on both sides of the street', () => {
  const { frameCity } = load('metropolis/framing.ts');
  const { boulevardVehiclePose } = load('metropolis/street.ts');
  const { BUS_DOOR } = load('metropolis/transit.ts');
  const scenery = new THREE.Group();
  const street = new THREE.Group();
  const vehicleBodies = new THREE.Group();
  street.add(vehicleBodies);
  const aspect = 1738 / 900;
  const camera = new THREE.PerspectiveCamera(60, aspect);
  const view = { aspect, height: 900, taskbarHeight: 44, projectionX: camera.projectionMatrix.elements[0], focus: 'homes' };
  const samples = [
    { direction: 1, lower: BUS_DOOR.sill, upper: BUS_DOOR.header },
    { direction: -1, lower: 0.21, upper: 0.35 },
  ];
  const project = (group, { x, z }, y) => group.localToWorld(new THREE.Vector3(x, y, z)).project(camera);

  for (const zoom of [1, 1.5, 2.5, 1]) {
    frameCity({ scenery, street, vehicleBodies }, { ...view, zoom });
    const original = perspectiveView(street);
    for (const x of [-20, 7]) {
      for (const { direction, lower, upper } of samples) {
        const pose = boulevardVehiclePose(x, direction);
        const bottom = project(vehicleBodies, pose, pose.height + lower);
        const top = project(vehicleBodies, pose, pose.height + upper);
        const roadContact = project(scenery, pose, pose.height);
        assert.ok(project(vehicleBodies, pose, pose.height).distanceTo(roadContact) < 1e-10);
        const naturalBottom = project(original, pose, pose.height + lower);
        const naturalTop = project(original, pose, pose.height + upper);
        if (zoom === 1) {
          assert.ok(Math.abs(top.x - bottom.x) < 1e-10, 'the body edge is vertical on screen');
          assert.ok(Math.abs(naturalTop.x - naturalBottom.x) > 1e-4, 'the original camera tilts the body');
        } else if (zoom === 1.5) {
          const correctedShift = Math.abs(top.x - bottom.x);
          assert.ok(correctedShift > 1e-8 && correctedShift < Math.abs(naturalTop.x - naturalBottom.x));
        } else {
          assert.ok(bottom.distanceTo(naturalBottom) < 1e-10 && top.distanceTo(naturalTop) < 1e-10);
        }
      }
    }
  }
});

test('each car silhouette fits within the clearance used for turning', () => {
  const { createCityTraffic, carBody } = load('metropolis/traffic.ts');
  const { CAR_PARTS, drawVehicle } = load('metropolis/vehicleModels.ts');
  const { LONGEST_CAR_HALF_LENGTH, LONGEST_CAR_HALF_WIDTH } = load('metropolis/street.ts');
  const partBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const transform = new THREE.Object3D();
  const lampPaint = new THREE.Color('white');
  const silhouettes = new Map();
  for (const { vehicles } of createCityTraffic()) {
    for (const car of vehicles.filter(({ kind }) => kind === 'car')) {
      const bounds = new THREE.Box3();
      let parts = 0;
      drawVehicle((position, size, _paint, lean = 0) => {
        parts++;
        transform.position.fromArray(position);
        transform.scale.fromArray(size);
        transform.rotation.z = lean;
        transform.updateMatrix();
        bounds.union(partBox.clone().applyMatrix4(transform.matrix));
      }, car, 1, lampPaint);
      assert.ok(parts <= CAR_PARTS);
      assert.ok(bounds.min.x >= -LONGEST_CAR_HALF_LENGTH && bounds.max.x <= LONGEST_CAR_HALF_LENGTH);
      assert.ok(bounds.min.z >= -LONGEST_CAR_HALF_WIDTH && bounds.max.z <= LONGEST_CAR_HALF_WIDTH);
      silhouettes.set(carBody(car), bounds.getSize(new THREE.Vector3()).toArray().join(','));
    }
  }
  assert.equal(new Set(silhouettes.values()).size, 4);
});

test('street colors follow changing light without tinting lamps or mutating shared paint', (t) => {
  const { createPartPainter } = load('metropolis/actorPainter.ts');
  const paint = createPartPainter();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
  t.after(() => {
    mesh.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
  });
  const body = '#d76c35';
  const shared = new THREE.Color();
  const tint = new THREE.Color();
  for (const [light, accent] of [['#688573', '#a4b7c1'], ['#faf7f0', '#ffe8ad']]) {
    tint.set(light);
    shared.set(accent);
    const { place, commit } = paint(mesh, tint);
    const part = place({ x: 0, z: 0, height: 0, heading: 0 });
    part([0, 0, 0], [1, 1, 1], body);
    part([1, 0, 0], [1, 1, 1], body, 0, true);
    part([2, 0, 0], [1, 1, 1], shared);
    commit();

    const expected = [
      ...new THREE.Color(body).multiply(tint).toArray(),
      ...new THREE.Color(body).toArray(),
      ...new THREE.Color(accent).multiply(tint).toArray(),
    ];
    assert.deepEqual(mesh.instanceColor.array, new Float32Array(expected));
    assert.ok(shared.equals(new THREE.Color(accent)));
  }
});

test('a full street scene fits all vehicle parts and pedestrian umbrellas', (t) => {
  let step;
  let prepareMeshes;
  let cursor = 0;
  const slots = [];
  const cleanups = [];
  const { StreetActivity } = load('metropolis/StreetActivity.tsx', {
    react: {
      useRef: (current) => slots[cursor++] ??= { current },
      useState: (initialize) => slots[cursor++] ??= [initialize()],
      useEffect: (effect) => {
        slots[cursor++] ??= cleanups.push(effect());
      },
      useLayoutEffect: (effect) => {
        prepareMeshes = effect;
      },
    },
    '../cityFrame': {
      ...load('cityFrame.tsx'),
      useCityFrame(callback, { priority }) {
        assert.ok(priority > 0, 'actors are positioned before the shadow pass');
        step = callback;
      },
    },
  });
  const { WindowLayer } = load('metropolis/windows.ts');
  const windows = new WindowLayer().build();
  const windowUpdates = t.mock.method(windows, 'update');
  t.after(() => windows.geometry.dispose());
  const state = { camera: new THREE.PerspectiveCamera(), size: { width: 1280, height: 720 } };
  let reading;
  let drawnSurfaces;
  const conditions = {
    vehicleBodiesRef: { current: null },
    onSeconds: (_, observation) => {
      reading = observation;
    },
    windows, seed: 0, steps: 0, weekend: false, solarHour: 11, localDay: 0, localHour: 12, speed: 1, raining: true,
    snow: { source: 'Prague', initial: 0, changePerSecond: 0, override: null },
    roadWeather: { source: 'Prague', rainRate: 8 },
    drawSurfaces: (surfaces) => {
      drawnSurfaces = surfaces;
    },
    tint: new THREE.Color('white'), headlamps: 0, grip: 1, outfit: 'raincoat', daylight: 1, parkActivity: 1, reducedMotion: false,
  };
  const scene = StreetActivity(conditions);
  const material = new THREE.MeshBasicMaterial();
  t.after(() => {
    for (const cleanup of cleanups) {
      cleanup?.();
    }
    material.dispose();
  });
  const [actors, vehicleBodies, umbrellas, shadows] = scene.props.children.map(({ props }) => {
    const [geometry, , capacity] = props.args;
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    const setMatrixAt = mesh.setMatrixAt.bind(mesh);
    mesh.setMatrixAt = (index, matrix) => {
      assert.ok(index < capacity, 'the painter cannot write a part beyond the instance buffer');
      setMatrixAt(index, matrix);
    };
    props.ref.current = mesh;
    return mesh;
  });
  prepareMeshes();
  for (const mesh of [actors, vehicleBodies, umbrellas, shadows]) {
    assert.ok(mesh.instanceColor, 'compile the same variant before and after the first frame');
  }
  function checkUploads(mesh) {
    for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
      const expected = mesh.count ? [{ start: 0, count: mesh.count * attribute.itemSize }] : [];
      assert.deepEqual(attribute.updateRanges, expected);
    }
  }
  step(state, 1 / 24);
  const { frame } = reading;
  assert.equal(windowUpdates.mock.calls[0].arguments[0].hour, conditions.localHour);
  assert.equal(reading.mesh, actors, 'resident labels use the pedestrian mesh projection');
  assert.equal(drawnSurfaces, frame, 'the clock supplies road and snow values to the painter');
  const { getCarOnSideStreet } = load('metropolis/traffic.ts');
  const { BUS_PARTS } = load('metropolis/vehicleModels.ts');
  const pedestrians = frame.sidewalkWalkers.length + frame.parkWalkers.length
    + frame.sideStreetWalkers.length + frame.walkingResidents.length;
  const vehicles = frame.traffic.reduce((count, lane) =>
    count + lane.vehicles.length + Number(!!getCarOnSideStreet(lane)), 0);
  assert.equal(vehicles, 10);
  assert.deepEqual(Array.from(frame.parkVisitors, ({ kind }) => kind), ['dog', 'run']);
  const parkGroup = frame.parkVisitors.length + 1; // Both people and the dog.
  assert.equal(shadows.count, vehicles + pedestrians + parkGroup, 'each visible actor has a ground contact');
  assert.ok(actors.count + vehicleBodies.count > 350, 'the full street scene is painted');
  assert.ok(vehicleBodies.count > BUS_PARTS, 'the corrected mesh contains the bus and cars');
  assert.equal(umbrellas.count, 14, 'umbrellas stay open on the way to the bus and in the queue');
  for (const mesh of [actors, vehicleBodies, umbrellas, shadows]) {
    checkUploads(mesh);
  }
  cursor = 0;
  StreetActivity({ ...conditions, raining: false, outfit: 'coat' });
  step(state, 0.1);
  assert.ok(umbrellas.count > 0, 'people finish folding umbrellas after changing outfits');
  for (let i = 0; i < 22; i++) {
    step(state, 0.1);
  }
  assert.equal(umbrellas.count, 0, 'the last canopy disappears from the instance buffer');
  checkUploads(umbrellas);
  const foldedVersion = umbrellas.instanceMatrix.version;
  step(state, 0.1);
  assert.equal(umbrellas.instanceMatrix.version, foldedVersion);

  function redraw(changes) {
    cursor = 0;
    StreetActivity({ ...conditions, speed: 0, ...changes });
    step(state, 1 / 24);
    return {
      actors: actors.instanceMatrix.version,
      vehicles: vehicleBodies.instanceMatrix.version,
      vehicleColors: vehicleBodies.instanceColor.version,
      umbrellas: umbrellas.instanceMatrix.version,
      shadows: shadows.instanceMatrix.version,
    };
  }
  const paused = redraw({});
  assert.ok(umbrellas.count > 0);
  checkUploads(umbrellas);
  assert.deepEqual(redraw({}), paused);
  assert.deepEqual(redraw({}), paused);
  const windy = redraw({ wind: 1, windDirection: 90 });
  assert.ok(windy.umbrellas > paused.umbrellas);
  checkUploads(umbrellas);
  const canopy = new THREE.Matrix4();
  umbrellas.getMatrixAt(0, canopy);
  const reversed = redraw({ wind: 1, windDirection: 270 });
  const opposite = new THREE.Matrix4();
  umbrellas.getMatrixAt(0, opposite);
  assert.ok(reversed.umbrellas > windy.umbrellas && !opposite.equals(canopy));
  assert.deepEqual(redraw({ wind: 1, windDirection: 270 }), reversed);
  const stepped = redraw({ steps: 1 });
  assert.ok(stepped.actors > paused.actors && stepped.vehicles > paused.vehicles);
  const changed = redraw({ steps: 1, reducedMotion: true, raining: false, outfit: 'coat' });
  assert.ok(changed.actors > stepped.actors);
  assert.equal(umbrellas.count, 0);
  const lit = redraw({ steps: 1, reducedMotion: true, raining: false, outfit: 'coat', headlamps: 1 });
  assert.ok(lit.vehicleColors > changed.vehicleColors);

  cursor = 0;
  StreetActivity({ ...conditions, steps: 1, speed: 8, raining: false, outfit: 'shirt' });
  let bicycleFrames = 0;
  let deliveryFrames = 0;
  for (let i = 0; i < 160; i++) {
    step(state, 0.1);
    const { frame } = reading;
    bicycleFrames += Number(frame.traffic.some(({ vehicles }) => vehicles.some(({ kind }) => kind === 'bicycle')));
    deliveryFrames += Number(frame.traffic.some(({ turning }) => turning?.delivery?.phase === 'unloading'));
    if (bicycleFrames && deliveryFrames) {
      break;
    }
  }
  assert.ok(bicycleFrames, 'the painter fits a cyclist in the active fleet');
  assert.ok(deliveryFrames, 'the painter fits the unloading van and cargo');
});

function createSkySimulation(t) {
  const { CITY_FRAME_PRIORITY } = load('cityFrame.tsx');
  let cursor = 0, mounted = false;
  const frames = new Map();
  function registerFrame(callback, { priority }) {
    frames.set(priority, callback);
  }
  const cityTiltRef = { current: 0 };
  const slots = [], materials = [], cleanups = [], draws = [];
  const slot = (initialize) => {
    const index = cursor++;
    if (!(index in slots)) {
      slots[index] = initialize();
    }
    return slots[index];
  };
  const previousTarget = new THREE.WebGLRenderTarget();
  t.after(() => {
    for (const cleanup of cleanups) {
      cleanup?.();
    }
    for (const material of materials) {
      material.dispose();
    }
    previousTarget.dispose();
  });
  let boundTarget = previousTarget;
  const gl = {
    domElement: new EventTarget(),
    extensions: { has: () => true },
    getDrawingBufferSize: (size) => size.set(3024, 1506),
    getRenderTarget: () => boundTarget,
    setRenderTarget: (target) => {
      boundTarget = target;
    },
    render: (scene, camera) => draws.push({ scene, camera, target: boundTarget }),
  };
  const { SkyDome } = load('SkyDome.tsx', {
    react: {
      useRef: (value) => slot(() => ({ current: value })),
      useState: (initialize) => [slot(() => typeof initialize === 'function' ? initialize() : initialize)],
      useMemo: (initialize) => initialize(),
      useLayoutEffect: (effect) => effect(),
      useEffect: (effect) => {
        if (!mounted) {
          cleanups.push(effect());
        }
      },
    },
    './cityFrame': { CITY_FRAME_PRIORITY, useCityFrame: registerFrame },
    '@react-three/fiber/legacy': {
      useThree: (select) => select({ renderer: gl, invalidate: () => {} }),
      useFrame: registerFrame,
      createPortal: (children) => children,
    },
  });
  const { getAtmosphere } = load('atmosphere.ts');
  const { getSkyPixelBudget } = load('skyPass.ts');
  const sky = load('solar.ts').getSolarVisuals(new Date('2026-03-20T11:00:00Z'));
  const state = { size: { width: 1512, height: 753 }, camera: new THREE.PerspectiveCamera(60, 1512 / 753) };
  const sunlight = load('citySunlight.ts').createCitySunlight();
  t.after(() => sunlight.dispose());
  const receiver = { ...THREE.ShaderLib.basic, uniforms: {} };
  sunlight.receive(receiver, gl);
  const mountMaterials = (node) => {
    if (!node || typeof node !== 'object') {
      return;
    }
    if (node.type === 'shaderMaterial') {
      const material = new THREE.ShaderMaterial();
      // R3F clones uniform wrappers, but retains Vector/Color values by reference.
      applyProps(material, { uniforms: node.props.uniforms });
      node.props.ref.current = material;
      materials.push(material);
    }
    for (const child of [].concat(node.props?.children ?? [])) {
      mountMaterials(child);
    }
  };
  const render = (condition, options = {}) => {
    cursor = 0;
    const cloudCover = condition === 'clear' ? 0 : undefined;
    const visuals = options.visuals ?? getAtmosphere({ condition, cloudCover });
    const skyPixelBudget = getSkyPixelBudget(condition, visuals, (options.sky ?? sky).elevation);
    const tree = SkyDome({ sky, sunlight, visuals, skyPixelBudget, cityTiltRef, reducedMotion: false, ...options });
    if (!mounted) {
      mountMaterials(tree);
    }
    mounted = true;
    return visuals;
  };

  function step(delta, frameCity) {
    if (frameCity) {
      frames.set(CITY_FRAME_PRIORITY.cityFraming, () => {
        cityTiltRef.current = frameCity();
      });
    }
    for (const [, drawFrame] of [...frames].sort(([first], [second]) => second - first)) {
      drawFrame(state, delta);
    }
  }
  return { render, materials, state, draws, previousTarget, gl, step, sunlight, shadows: receiver.uniforms };
}

test('the Sun crosses the screen and stays visible on the first frame after rotation', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { render, state, step, shadows } = createSkySimulation(t);
  const { camera } = state;
  // Fiber attaches the camera to the city, outside the sky pass's scene.
  new THREE.Scene().add(camera);
  for (const hour of [7, 11, 15]) {
    const sky = getSolarVisuals(new Date(Date.UTC(2026, 2, 20, hour)), 50.0755, 14.4378);
    render('clear', { sky });
    for (const [width, height] of [[1440, 900], [390, 844], [844, 390]]) {
      state.size = { width, height };
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      step(0);
      const sun = new THREE.Vector3(...sky.direction).multiplyScalar(500).project(camera);
      const uv = new THREE.Vector2(sun.x, sun.y).multiplyScalar(0.5).addScalar(0.5);
      assert.ok(shadows.sunUV.value.distanceTo(uv) < 1e-6);
      assert.ok(Math.abs(sun.x) < 0.8 && Math.abs(sun.y) < 0.9, sun.toArray());
      if (hour === 11) {
        assert.ok(Math.abs(sun.x) < 0.05 && sun.y > 0.25, sun.toArray());
      } else {
        const side = hour < 11 ? -1 : 1;
        assert.ok(side * sun.x > 0.3, sun.toArray());
        assert.ok(side * shadows.shadowSlope.value.x < 0, 'shadows point away from the Sun');
      }
    }
  }
});

test('small clock changes ease the Sun and shadows together until a reduced-motion redraw', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { render, step, shadows, materials } = createSkySimulation(t);
  const sky = getSolarVisuals(new Date('2026-03-20T11:15:00Z'));
  const target = new THREE.Vector3(...sky.direction);
  render('clear');
  step(0);
  const composite = materials.find((material) => material.uniforms.skyTexture);
  const direction = composite.uniforms.sunDirection.value;
  const initialAngle = direction.angleTo(target);
  const initialSlope = shadows.shadowSlope.value.x;
  render('clear', { sky });
  step(1 / 24);
  const remainingAngle = direction.angleTo(target);
  assert.ok(remainingAngle > 0 && remainingAngle < initialAngle);
  const intermediateSlope = shadows.shadowSlope.value.x;
  assert.ok(intermediateSlope < initialSlope);
  assert.equal(composite.uniforms.sunUV.value, shadows.sunUV.value);
  render('clear', { sky, reducedMotion: true });
  step(0);
  assert.ok(direction.distanceTo(target) < 1e-6);
  assert.ok(shadows.shadowSlope.value.x < intermediateSlope);
});

test('a dark first frame binds depth without drawing and a failed shadow pass restores the view', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { render, state, step, gl, previousTarget, sunlight, shadows } = createSkySimulation(t);
  const scene = new THREE.Scene();
  const { camera } = state;
  const view = { renderer: gl, camera, scene };
  const mask = camera.layers.mask;
  let initialized;
  gl.initRenderTarget = (target) => {
    initialized = target;
  };
  render('clear', { sky: getSolarVisuals(new Date('2026-03-20T23:00:00Z')), reducedMotion: true });
  step(0);
  sunlight.render(view);
  assert.equal(shadows.directLight.value, 0);
  assert.equal(initialized.depthTexture, shadows.cityDepth.value);
  assert.equal(gl.getRenderTarget(), previousTarget);

  render('clear', { reducedMotion: true });
  step(0);
  assert.ok(shadows.directLight.value > 0.9);
  gl.render = () => {
    assert.equal(gl.getRenderTarget(), initialized);
    assert.notEqual(camera.layers.mask, mask);
    assert.equal(scene.overrideMaterial.uniforms.shadowSlope.value, shadows.shadowSlope.value);
    throw new Error('incomplete frame');
  };
  assert.throws(() => sunlight.render(view), /incomplete frame/);
  assert.equal(scene.overrideMaterial, null);
  assert.equal(camera.layers.mask, mask);
  assert.equal(gl.getRenderTarget(), previousTarget);
});

test('solar composite follows clear → fog → clear with independent R3F scalar uniforms', (t) => {
  const { render, materials, state, draws, previousTarget, gl, step, shadows } = createSkySimulation(t);
  render('clear');
  const cloud = materials.find((material) => material.uniforms.cloudNoise);
  const composite = materials.find((material) => material.uniforms.skyTexture);
  assert.notEqual(cloud.uniforms.sunVisibility, composite.uniforms.sunVisibility);
  for (const condition of ['clear', 'fog', 'clear']) {
    const visuals = render(condition);
    for (let tick = 0; tick < 120; tick++) {
      step(1 / 24);
      assert.equal(composite.uniforms.sunVisibility.value, cloud.uniforms.sunVisibility.value,
        `${condition}: solar disc and cloud lighting disagree`);
      assert.ok(shadows.directLight.value <= composite.uniforms.sunVisibility.value);
    }
    assert.ok(Math.abs(composite.uniforms.sunVisibility.value - visuals.sunVisibility) < 0.000001);
    assert.equal(shadows.directLight.value === 0, condition === 'fog');
    assert.equal(gl.getRenderTarget(), previousTarget, 'offscreen rendering must restore the caller target');
  }
  assert.equal(draws.at(-1).camera, state.camera);
  const target = draws.at(-1).target;
  assert.ok(target.width * target.height <= 640 * 360, 'cloud work must retain its pixel budget');
  assert.equal(composite.uniforms.skyTexture.value, target.texture);
  assert.equal(shadows.citySky.value, target.texture);
  assert.deepEqual(composite.uniforms.outputResolution.value.toArray(), [3024, 1506]);
});

test('a settled clear sky reuses its texture until a view or sky change', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { render, state, draws, gl, step } = createSkySimulation(t);
  render('clear');
  step(0);
  assert.equal(draws.length, 1, 'render even at zero delta');
  step(5);
  step(1 / 24);
  assert.equal(draws.length, 2, 'reuse the settled sky');

  state.size = { width: 320, height: 480 };
  step(0);
  assert.equal(draws.at(-1).target.width, 320);
  assert.equal(draws.length, 3);
  state.camera.aspect = 320 / 480;
  state.camera.updateProjectionMatrix();
  step(0);
  assert.equal(draws.length, 4, 'reproject the sky on rotation');
  gl.domElement.dispatchEvent(new Event('webglcontextrestored'));
  step(0);
  assert.equal(draws.length, 5, 'rebuild the texture after WebGL restoration');

  render('clear', { sky: getSolarVisuals(new Date('2026-03-20T11:05:00Z')) });
  step(1 / 24);
  step(1 / 24);
  step(60);
  step(1 / 24);
  assert.equal(draws.length, 8, 'redraw until the new clock settles, including a resumed frame');
  render('clear', { reducedMotion: true });
  step(0);
  assert.equal(draws.length, 9);

  render('partly-cloudy', { windSpeed: 30 });
  step(5);
  step(1 / 24);
  assert.equal(draws.length, 11, 'moving clouds keep updating sunlight transmission');
});

test('a settled southern sky stays cached when the shortest turn wraps past zero', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { render, draws, step } = createSkySimulation(t);
  const sky = getSolarVisuals(new Date('2026-12-21T13:00:00Z'), -10, 0);
  render('clear', { sky });
  step(0);
  step(5);
  for (let frame = 0; frame < 10; frame++) {
    step(1 / 24);
  }
  assert.equal(draws.length, 2);
});

test('fallback and calm clouds reuse their texture until the sky changes or wind resumes', (t) => {
  const { getAtmosphere } = load('atmosphere.ts');
  const { render, draws, step, gl } = createSkySimulation(t);
  render(undefined, { visuals: getAtmosphere(null) });
  step(0);
  step(5);
  step(1 / 24);
  assert.equal(draws.length, 2, 'the fallback clouds have no drift');

  const visuals = render('partly-cloudy', { windSpeed: 0 });
  step(1 / 24);
  step(5);
  step(1 / 24);
  assert.equal(draws.length, 4, 'finish the forecast transition before reusing the texture');

  step(1 / 24, () => 0.13);
  step(1 / 24);
  assert.equal(draws.length, 5, 'redraw the cloud horizon at the new city tilt');
  gl.domElement.dispatchEvent(new Event('webglcontextrestored'));
  step(0);
  assert.equal(draws.length, 6, 'restore the calm sky after losing the texture');

  for (const windDirection of [90, 270]) {
    const before = draws.length;
    render('partly-cloudy', { visuals, windSpeed: 20, windDirection });
    step(5);
    step(1 / 24);
    assert.equal(draws.length, before + 2, 'drift in either direction keeps the texture moving');
    render('partly-cloudy', { visuals, windSpeed: 0 });
    step(5);
    step(1 / 24);
    assert.equal(draws.length, before + 3, 'cache the settled sky again when the wind stops');
  }
});

test('a calm sky follows the camera and sampling changes even at the same target resolution', (t) => {
  const { render, state, draws, step } = createSkySimulation(t);
  state.size = { width: 599, height: 1198 };
  state.camera.aspect = 0.5;
  state.camera.updateProjectionMatrix();
  render('overcast', { windSpeed: 0 });
  step(0);
  step(5);
  const { width, height } = draws.at(-1).target;
  state.size = { width: 600, height: 1200 };
  step(1 / 24);
  assert.equal(draws.length, 3, 'switch to desktop cloud samples');
  assert.equal(draws.at(-1).target.width, width);
  assert.equal(draws.at(-1).target.height, height);
  state.camera.position.x = 1;
  step(1 / 24);
  step(1 / 24);
  assert.equal(draws.length, 4, 'draw once from the new camera position');
});

test('only broken lower clouds in daylight use the smaller sky texture', (t) => {
  const { getSolarVisuals } = load('solar.ts');
  const { getAtmosphere } = load('atmosphere.ts');
  const { render, state, draws, step } = createSkySimulation(t);
  state.size = { width: 1280, height: 720 };
  const targetSize = (condition, options = {}) => {
    render(condition, { reducedMotion: true, ...options });
    step(0);
    const { width, height } = draws.at(-1).target;
    return [width, height];
  };
  const night = getSolarVisuals(new Date('2026-03-20T23:00:00Z'));
  const cirrus = getAtmosphere({ condition: 'partly-cloudy', cloudCover: 52 }, 'cirrus');
  assert.deepEqual(targetSize('partly-cloudy'), [576, 324]);
  assert.deepEqual(targetSize('partly-cloudy', { sky: night }), [640, 360]);
  assert.deepEqual(targetSize('partly-cloudy', { visuals: cirrus }), [640, 360]);
  assert.deepEqual(targetSize('overcast'), [640, 360]);
  assert.deepEqual(targetSize('clear'), [640, 360]);
});

test('cloud rendering switches between 24 desktop and 22 mobile steps on resize', (t) => {
  const { render, materials, state, step } = createSkySimulation(t);
  render('overcast');
  const cloud = materials.find((material) => material.uniforms.cloudNoise);
  for (const [width, steps] of [[1512, 24], [599, 22], [600, 24]]) {
    state.size.width = width;
    step(1 / 24);
    assert.equal(cloud.uniforms.marchSteps.value, steps, `cloud samples at ${width}px`);
  }
});

test('cloud fade follows the city tilt in the same frame after resize and zoom', (t) => {
  const { render, materials, state, gl, step } = createSkySimulation(t);
  const partlyCloudy = render('partly-cloudy', { reducedMotion: true });
  const { cloudHorizonFade, cloudHorizonBand } = materials.find((material) => material.uniforms.cloudNoise).uniforms;
  let bandAtRender, skyHeight;
  gl.render = () => {
    skyHeight = gl.getRenderTarget().height;
    bandAtRender = cloudHorizonBand.value.toArray();
  };

  const { camera } = state;
  for (const [width, height, cityTilt] of [[1512, 731, -14], [390, 844, 28], [844, 390, -10]]) {
    state.size = { width, height };
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    step(0, () => THREE.MathUtils.degToRad(cityTilt));
    const axis = new THREE.Vector3(1, 0, 0);
    for (const [index, elevation] of [1, 13].entries()) {
      const ray = new THREE.Vector3(0, 0, -1).applyAxisAngle(axis, THREE.MathUtils.degToRad(cityTilt + elevation));
      const ndc = ray.applyMatrix4(camera.projectionMatrix);
      assert.ok(Math.abs(bandAtRender[index] - (1 + ndc.y) * skyHeight * 0.5) < 1e-8);
    }
    assert.equal(cloudHorizonFade.value, partlyCloudy.cloudHorizonFade);
  }
  render('overcast', { reducedMotion: true });
  step(0);
  assert.equal(cloudHorizonFade.value, 0);
});

test('strong wind produces the same cloud drift rate at 24 and 12 fps', (t) => {
  const { render, materials, step } = createSkySimulation(t);
  render('overcast', { windSpeed: 40, windDirection: 270 });
  const { value: offset } = materials.find((material) => material.uniforms.cloudOffset).uniforms.cloudOffset;
  const advanceOneSecond = (fps) => {
    const start = offset.x;
    for (let tick = 0; tick < fps; tick++) {
      step(1 / fps);
    }
    return offset.x - start;
  };

  const initialY = offset.y;
  const drift = advanceOneSecond(24);
  assert.ok(drift >= 0.12, 'westerly wind should shift the cloud pattern east at a perceptible rate');
  assert.equal(offset.y, initialY);
  assert.ok(Math.abs(advanceOneSecond(12) - drift) < 1e-9);

  const beforePause = offset.x;
  step(60);
  assert.ok(Math.abs(offset.x - beforePause - drift / 10) < 1e-9);

  render('overcast', { windSpeed: 40, reducedMotion: true });
  assert.equal(advanceOneSecond(24), 0, 'reduced motion should stop cloud movement even in strong wind');

  render('overcast', { windSpeed: 0 });
  assert.equal(advanceOneSecond(24), 0);
});
