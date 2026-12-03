/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the frame callback with real R3F uniform handling. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
const { applyProps } = require('@react-three/fiber');

function load(name, overrides = {}) {
  const filename = path.join(__dirname, '../src/components/canvas', name);
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, require: (id) => overrides[id]
    ?? (id.startsWith('.') ? load(path.join(path.dirname(name), `${id}.ts`), overrides) : require(id)) }, { filename });
  return exports;
}

test('city outfits and ground snow follow forecasts and the local winter', () => {
  const { getCityAppearance } = load('metropolis/appearance.ts');
  const preview = (overrides = {}) => getCityAppearance({
    month: 11, latitude: 50, temperature: 0, condition: 'clear', precipitation: 'none', ...overrides,
  });
  assert.equal(preview().snowCover, true);
  assert.equal(preview().holidaySeason, true);
  assert.equal(preview().outfit, 'coat');
  assert.equal(preview({ month: 1 }).holidaySeason, false);
  assert.equal(preview({ temperature: 0.1 }).snowCover, false);
  assert.equal(preview({ temperature: undefined }).snowCover, false);
  assert.equal(preview({ latitude: -34 }).snowCover, false);
  assert.equal(preview({ latitude: -34, month: 6 }).snowCover, true);
  const rain = preview({ condition: 'rain', precipitation: 'rain' });
  assert.equal(rain.outfit, 'raincoat');
  assert.equal(rain.snowCover, false);
  assert.equal(rain.grip, 0.78);
  const snow = preview({ month: 2, condition: 'snow', precipitation: 'snow' });
  assert.equal(snow.snowCover, true);
  assert.equal(snow.grip, 0.66);
  const rainAndFog = preview({ condition: 'fog', precipitation: 'rain' });
  assert.equal(rainAndFog.grip, 0.57);
  assert.equal(rainAndFog.outfit, 'raincoat');
  assert.equal(rainAndFog.parkActivity, 0.52);
});

test('both side streets join their own lane and cars yield and recycle with lane clearance', () => {
  const street = load('metropolis/street.ts');
  const { advanceCityTraffic, CAR_CLEARANCE, createCityTraffic } = load('metropolis/traffic.ts');

  for (const { street: branch } of createCityTraffic()) {
    const { direction, startX, poseAt, length, crossing } = branch;
    const start = poseAt(0);
    const end = poseAt(length);
    const expectedHeading = street.streetHeading(startX, direction);
    assert.equal(start.x, startX);
    assert.equal(start.z, street.streetDepth(start.x) + direction * street.LANE_OFFSET);
    assert.ok(Math.cos(start.heading - expectedHeading) > 0.99999);
    assert.ok((end.z - start.z) * direction > 10);
    assert.ok(crossing.yieldAt < crossing.distance && crossing.distance < crossing.clearAt);
  }

  for (const fps of [12, 24]) {
    let traffic = createCityTraffic();
    const outcomes = new Map(traffic.map(({ street: branch }) =>
      [branch.direction, { yielded: false, returned: false, exits: 0 }]));
    for (let frame = 0; frame < 100 * fps; frame++) {
      const time = 5 + frame / fps;
      const crossingBusy = time < 28;
      const previous = traffic;
      traffic = advanceCityTraffic(traffic, {
        signal: street.streetSignal(time), delta: 1 / fps, time, grip: 0.78, daylight: 1,
        crossingBusy: { 1: crossingBusy, [-1]: crossingBusy },
      });
      const activeIds = [];
      for (const [index, { street: branch, cars, turning }] of traffic.entries()) {
        const oldTurn = previous[index].turning;
        const outcome = outcomes.get(branch.direction);
        activeIds.push(...cars.map((car) => car.id));
        if (turning) {
          assert.equal(turning.car.direction, branch.direction);
          activeIds.push(turning.car.id);
          if (oldTurn?.car.id !== turning.car.id) outcome.exits++;
          if (crossingBusy) {
            assert.ok(turning.distance <= branch.crossing.yieldAt);
            if (turning.car.speed < 0.02) {
              const pose = branch.poseAt(turning.distance);
              const cos = Math.cos(pose.heading);
              const sin = Math.sin(pose.heading);
              for (const across of [-0.27, 0.27]) {
                const frontX = pose.x + 0.66 * cos + across * sin;
                const frontZ = pose.z - 0.66 * sin + across * cos;
                const curbOffset = (frontZ - street.streetDepth(frontX)) * branch.direction;
                assert.ok(curbOffset < street.STREET_HALF_WIDTH, 'the van stays behind the sidewalk');
              }
              outcome.yielded = true;
            }
          }
        }
        if (oldTurn && turning?.car.id !== oldTurn.car.id) {
          assert.ok(cars.some((car) => car.id === oldTurn.car.id));
          outcome.returned = true;
        }
        const distances = cars.map((car) => car.distance).sort((a, b) => a - b);
        for (let car = 0; car < distances.length; car++) {
          const gap = (distances[(car + 1) % distances.length] - distances[car] + street.STREET_LENGTH) % street.STREET_LENGTH;
          assert.ok(gap >= CAR_CLEARANCE - 1e-7);
        }
      }
      assert.equal(activeIds.length, 12);
      assert.equal(new Set(activeIds).size, activeIds.length);
    }
    for (const [direction, { yielded, returned, exits }] of outcomes) {
      assert.ok(yielded && returned && exits >= 2, `street ${direction} works at ${fps} frames per second`);
    }
  }
});

test('a completed turn stays hidden until both ends of the boulevard entry are clear', () => {
  const { STREET_LENGTH } = load('metropolis/street.ts');
  const { advanceCityTraffic, createCityTraffic, getCarOnSideStreet } = load('metropolis/traffic.ts');
  const [lane] = createCityTraffic();
  const [returning, blocker, ...cars] = lane.cars;
  const frame = {
    delta: 1 / 24, time: 5, signal: 'green', grip: 1, daylight: 1, crossingBusy: { 1: false, [-1]: false },
  };

  for (const distance of [0.05, STREET_LENGTH - 0.05]) {
    const [blocked] = advanceCityTraffic([{
      ...lane, cars: [{ ...blocker, distance }, ...cars], turning: { car: returning, distance: lane.street.length },
    }], frame);
    assert.equal(blocked.turning?.car.id, returning.id);
    assert.equal(getCarOnSideStreet(blocked), null);
    assert.ok(blocked.cars.every((car) => car.id !== returning.id));

    const [rejoined] = advanceCityTraffic([{
      ...blocked, cars: blocked.cars.map((car) => car.id === blocker.id ? blocker : car),
    }], frame);
    assert.equal(rejoined.turning, null);
    assert.equal(rejoined.cars.filter((car) => car.id === returning.id).length, 1);
  }
});

test('daylight adds sidewalk walkers only when their crossing is available', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const initial = createStreetSimulation();
  const [lane, ...otherLanes] = initial.traffic;
  const { yieldAt, clearAt } = lane.street.crossing;
  const [car, ...cars] = lane.cars;
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1 };
  // At this walking time, walker 7 is about to reach the park-side crossing.
  const withTurningCar = (distance, sidewalkWalkers = []) => ({
    ...initial,
    walkingSeconds: 38,
    traffic: [{ ...lane, cars, turning: { car, distance } }, ...otherLanes],
    sidewalkWalkers,
  });
  const walkerIsVisible = (frame, index) => frame.sidewalkWalkers.some((walker) => walker.index === index);

  const nearlyClear = withTurningCar(clearAt - 0.01);
  const night = advanceStreetSimulation(nearlyClear, { ...day, delta: 0, daylight: 0 });
  assert.ok(!walkerIsVisible(night, 7));
  const clearing = advanceStreetSimulation(night, day);
  assert.ok(clearing.traffic[0].turning?.distance >= clearAt);
  assert.ok(!walkerIsVisible(clearing, 7), 'the walker is admitted based on the crossing at the start of the frame');
  assert.ok(walkerIsVisible(clearing, 6) && walkerIsVisible(clearing, 8), 'unaffected walkers can appear immediately');
  const cleared = advanceStreetSimulation(clearing, day);
  assert.ok(walkerIsVisible(cleared, 7), 'the walker appears after the car clears the crossing');

  const yielding = advanceStreetSimulation(withTurningCar(yieldAt), day);
  assert.ok(walkerIsVisible(yielding, 7), 'a car at the yield line can still wait for a new walker');
  assert.equal(yielding.traffic[0].turning?.distance, yieldAt);
  const atClearance = advanceStreetSimulation(withTurningCar(clearAt), { ...day, delta: 0 });
  assert.ok(walkerIsVisible(atClearance, 7), 'a car at the clearance point no longer blocks admission');
  const committed = advanceStreetSimulation(withTurningCar(lane.street.crossing.distance, cleared.sidewalkWalkers), day);
  assert.ok(walkerIsVisible(committed, 7), 'a pedestrian already visible stays visible during the turn');
});

test('the street redraws for weather changes while paused and caps the first resumed step', () => {
  const { advanceStreetSimulation, createStreetSimulation } = load('metropolis/streetSimulation.ts');
  const day = { delta: 1 / 24, reducedMotion: false, grip: 1, daylight: 1, parkActivity: 1 };
  const moving = advanceStreetSimulation(createStreetSimulation(), day);
  const paused = advanceStreetSimulation(moving, {
    ...day, delta: 60, reducedMotion: true, daylight: 0, grip: 0.78, parkActivity: 0.52,
  });
  assert.equal(paused.trafficSeconds, moving.trafficSeconds);
  assert.equal(paused.walkingSeconds, moving.walkingSeconds);
  assert.equal(paused.traffic, moving.traffic);
  assert.equal(paused.signal, moving.signal);
  assert.ok(paused.sidewalkWalkers.length < moving.sidewalkWalkers.length);
  assert.ok(paused.parkWalkerCount < moving.parkWalkerCount);

  const resumed = advanceStreetSimulation(paused, { ...day, delta: 60 });
  const bounded = advanceStreetSimulation(paused, { ...day, delta: 0.10 });
  assert.deepEqual(resumed, bounded);
  assert.ok(resumed.trafficSeconds > paused.trafficSeconds);
  assert.ok(resumed.walkingSeconds > paused.walkingSeconds);
});

test('park walkers pause and turn around on their path', () => {
  const { WALK_RAMP } = load('metropolis/street.ts');
  const { PARK_WALKERS, parkPathDepth, parkWalkerPose } = load('metropolis/parkRoutes.ts');
  const walk = PARK_WALKERS[0];
  const arrives = (walk.end - walk.start) / walk.pace + WALK_RAMP - walk.offset;
  const waiting = parkWalkerPose(walk, arrives + walk.rest / 2);
  assert.equal(waiting.stride, 0);
  assert.equal(waiting.x, walk.end);
  assert.ok(Math.abs(waiting.z - parkPathDepth(walk.end) - walk.laneOffset) < 1e-8);
  const leaving = parkWalkerPose(walk, arrives + walk.rest + 0.5);
  assert.ok(leaving.stride > 0 && leaving.x < walk.end);
  assert.ok(Math.abs(leaving.z - parkPathDepth(leaving.x) - walk.laneOffset) < 1e-8);
});

test('walkers sharing a park path stay apart through passing and reversals', () => {
  const { PARK_WALKERS, parkPathDepth, gardenPathDepth, parkWalkerPose } = load('metropolis/parkRoutes.ts');
  for (const [pathName, depth, halfWidth] of [['park', parkPathDepth, 0.51], ['garden', gardenPathDepth, 0.58]]) {
    const walks = PARK_WALKERS.filter((walk) => walk.path === pathName);
    for (let frame = 0; frame < 100 * 24; frame++) {
      const poses = walks.map((walk) => parkWalkerPose(walk, frame / 24));
      for (const [index, first] of poses.entries()) {
        assert.ok(Math.abs(first.z - depth(first.x)) + 0.12 <= halfWidth, 'the walker stays on the pavement');
        for (const second of poses.slice(index + 1)) {
          assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0.22, 'walkers keep their distance');
        }
      }
    }
  }
});

function createSkySimulation(t) {
  let frame, cursor = 0, mounted = false;
  const slots = [], materials = [], cleanups = [], draws = [];
  const slot = (initialize) => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initialize();
    return slots[index];
  };
  const previousTarget = new THREE.WebGLRenderTarget();
  t.after(() => {
    for (const cleanup of cleanups) cleanup?.();
    for (const material of materials) material.dispose();
    previousTarget.dispose();
  });
  let boundTarget = previousTarget;
  const gl = {
    extensions: { has: () => true },
    getDrawingBufferSize: (size) => size.set(3024, 1506),
    getRenderTarget: () => boundTarget,
    setRenderTarget: (target) => { boundTarget = target; },
    render: (scene, camera) => draws.push({ scene, camera, target: boundTarget }),
  };
  const { SkyDome } = load('SkyDome.tsx', {
    react: {
      useRef: (value) => slot(() => ({ current: value })),
      useState: (initialize) => [slot(() => typeof initialize === 'function' ? initialize() : initialize)],
      useMemo: (initialize) => initialize(),
      useEffect: (effect) => { if (!mounted) cleanups.push(effect()); },
    },
    '@react-three/fiber': {
      useThree: (select) => select({ gl, invalidate: () => {} }),
      useFrame: (callback) => { frame = callback; },
      createPortal: (children) => children,
    },
  });
  const { getAtmosphere } = load('atmosphere.ts');
  const sky = load('solar.ts').getSolarVisuals(new Date('2026-03-20T11:00:00Z'));
  const state = { size: { width: 1512, height: 753 }, camera: new THREE.PerspectiveCamera() };
  const mountMaterials = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'shaderMaterial') {
      const material = new THREE.ShaderMaterial();
      // R3F clones uniform wrappers, but retains Vector/Color values by reference.
      applyProps(material, { uniforms: node.props.uniforms });
      node.props.ref.current = material;
      materials.push(material);
    }
    for (const child of [].concat(node.props?.children ?? [])) mountMaterials(child);
  };
  const render = (condition, options = {}) => {
    cursor = 0;
    const visuals = getAtmosphere({ condition, cloudCover: condition === 'fog' ? 100 : 0 });
    const tree = SkyDome({ sky, visuals, reducedMotion: false, ...options });
    if (!mounted) mountMaterials(tree);
    mounted = true;
    return visuals;
  };

  return { render, materials, state, draws, previousTarget, gl, step: (delta) => frame(state, delta) };
}

test('solar composite follows clear → fog → clear with independent R3F scalar uniforms', (t) => {
  const { render, materials, state, draws, previousTarget, gl, step } = createSkySimulation(t);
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
    }
    assert.ok(Math.abs(composite.uniforms.sunVisibility.value - visuals.sunVisibility) < 0.000001);
    assert.equal(gl.getRenderTarget(), previousTarget, 'offscreen rendering must restore the caller target');
  }
  assert.equal(draws.length, 360);
  assert.equal(draws.at(-1).camera, state.camera);
  const target = draws.at(-1).target;
  assert.ok(target.width * target.height <= 640 * 360, 'cloud work must retain its pixel budget');
  assert.equal(composite.uniforms.skyTexture.value, target.texture);
  assert.deepEqual(composite.uniforms.outputResolution.value.toArray(), [3024, 1506]);
});

test('strong wind produces the same cloud drift rate at 24 and 12 fps', (t) => {
  const { render, materials, step } = createSkySimulation(t);
  render('overcast', { windSpeed: 40, windDirection: 270 });
  const { value: offset } = materials.find((material) => material.uniforms.cloudOffset).uniforms.cloudOffset;
  const advanceOneSecond = (fps) => {
    const start = offset.x;
    for (let tick = 0; tick < fps; tick++) step(1 / fps);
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
