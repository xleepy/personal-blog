/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real frame callback without WebGL. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { applyProps } = require('@react-three/fiber/legacy');
const { DoubleSide, Group, MathUtils, Matrix4, PerspectiveCamera, ShaderMaterial, Vector3 } = require('three');

const { loadCanvas } = require('./load-source.cjs');
const { setupFiber } = require('./setup-fiber.cjs');

setupFiber();

function simulate(precipitation, amount, windSpeed = 0, windDirection = 0, {
  yaw = 0, pitch = 14, reducedMotion = false, zoom = 1, random = () => 0.5,
} = {}) {
  const refs = [];
  const states = [];
  const isSnow = precipitation === 'snow';
  let stateIndex = 0;
  let refIndex = 0;
  let frame;
  const camera = new PerspectiveCamera(60, 16 / 9);
  const gl = { domElement: { height: 800 } };
  camera.rotation.set(pitch * Math.PI / 180, yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  const mesh = new Group();
  const first = new Matrix4();
  mesh.setMatrixAt = (index, matrix) => {
    if (index === 0) {
      first.copy(matrix);
    }
  };
  mesh.instanceMatrix = { needsUpdate: false };
  mesh.geometry = { instanceCount: 0 };
  mesh.material = new ShaderMaterial();
  const math = Object.create(Math);
  math.random = random;
  const source = isSnow ? 'Snow.tsx' : 'Rain.tsx';
  const component = isSnow ? 'Snow' : 'Rain';
  const renderComponent = loadCanvas(source, {
    './cityFrame': { useCityFrame: (callback) => {
      frame = callback;
    } },
    react: {
      useCallback: (callback) => callback,
      useLayoutEffect: (callback) => callback(),
      useRef: (value) => {
        const index = refIndex++;
        refs[index] ??= { current: index === 0 ? mesh : value };
        return refs[index];
      },
      useState: (initialize) => {
        const index = stateIndex++;
        states[index] ??= initialize();
        return [states[index]];
      },
    },
  }, { Math: math, process: { env: { NODE_ENV: 'test' } } })[component];

  let seeds;
  function render(value) {
    stateIndex = 0;
    refIndex = 0;
    const tree = renderComponent({ rate: value, intensity: value, windSpeed, windDirection, reducedMotion, zoom });
    if (!isSnow && !seeds) {
      const [geometry, material] = tree.props.children;
      seeds = geometry.props.children[2].props.args[0];
      applyProps(mesh.material, { uniforms: material.props.uniforms });
    }
    return tree;
  }
  render(amount);

  function position() {
    if (isSnow) {
      return Array.from(refs[2].current.slice(0, 3));
    }
    // Sample the trajectory described by the real frame uniforms. Browser captures exercise the GLSL itself.
    const { windOffset, fallPhase } = mesh.material.uniforms;
    const [x, y, z, size] = seeds;
    const wrap = (value) => MathUtils.euclideanModulo(value, 1);
    const speed = Math.round(12 + 16 * size);
    return [
      wrap(x + windOffset.value.x) * 50 - 25,
      wrap(y - fallPhase.value * speed) * 35 - 10,
      wrap(z + windOffset.value.y) * 20 - 22,
    ];
  }
  return {
    step: (delta) => frame({ camera, renderer: gl }, delta),
    render,
    position,
    motionSnapshot: () => isSnow ? first.toArray() : position(),
    project: () => {
      const sample = isSnow ? new Vector3().setFromMatrixPosition(first) : new Vector3(...position());
      return mesh.localToWorld(sample).project(camera).toArray();
    },
    count: () => mesh.geometry.instanceCount,
    visible: () => mesh.visible,
    wind: () => mesh.material.uniforms.windVelocity.value.toArray(),
    rotation: () => mesh.rotation.y,
    center: () => mesh.position.toArray(),
    scale: () => mesh.scale,
    detach: () => {
      refs[0].current = null;
    },
  };
}

function close(a, b, tolerance = 0.001) {
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i] - b[i]) < tolerance, `${a} vs ${b}`);
  }
}

for (const [kind, amount, startY, expectedSpeed] of [['rain', 2, 7.5, 20], ['snow', 0.65, 10, 0.045 * 1.3 * 60]]) {
  test(`${kind} preserves fall speed at 30, 60 and 120 fps`, () => {
    const positions = [30, 60, 120].map((fps) => {
      const simulation = simulate(kind, amount);
      for (let frame = 1; frame <= fps; frame++) {
        simulation.step(1 / fps);
      }
      return simulation.position();
    });
    for (const position of positions) {
      close(position, positions[1]);
      const unwrapped = startY - expectedSpeed;
      const expectedY = unwrapped < -10 ? 25 - ((-10 - unwrapped) % 35) : unwrapped;
      assert.ok(Math.abs(position[1] - expectedY) < 0.001);
    }
  });

  test(`${kind} preserves overshoot and sway through repeated respawns`, () => {
    const positions = [30, 60, 120].map((fps) => {
      const simulation = simulate(kind, amount);
      for (let frame = 1; frame <= fps * 36; frame++) {
        simulation.step(1 / fps);
      }
      return simulation.position();
    });
    for (const position of positions) {
      close(position, positions[1], 0.003);
    }
    const expected = 25 - ((-10 - (startY - expectedSpeed * 36)) % 35);
    assert.ok(Math.abs(positions[1][1] - expected) < 0.003);
  });

  test(`${kind} caps resumed frames and ignores detached meshes`, () => {
    const paused = simulate(kind, amount);
    const normal = simulate(kind, amount);
    paused.step(0.03);
    normal.step(0.03);
    paused.step(20);
    normal.step(0.05);
    close(paused.motionSnapshot(), normal.motionSnapshot());
    paused.detach();
    paused.step(1);
    close(paused.position(), normal.position());
  });
}

test('flat snowflakes keep both sides visible in one transparent pass', () => {
  const scene = simulate('snow', 0.2);
  const [flake, material] = scene.render(1).props.children;
  assert.equal(flake.type, 'circleGeometry');
  assert.equal(material.props.transparent, true);
  assert.equal(material.props.side, DoubleSide);
  assert.equal(material.props.forceSinglePass, true);
});

test('changing intensity does not change the trajectory of existing drops', () => {
  for (const kind of ['rain', 'snow']) {
    const light = simulate(kind, 0.2);
    const heavy = simulate(kind, 1);
    light.step(0.05);
    heavy.step(0.05);
    close(light.position(), heavy.position());
  }
});

test('rain blends density in and out while retaining the same trajectory', () => {
  const scene = simulate('rain', 2);
  const reference = simulate('rain', 2);
  scene.step(0);
  const steady = scene.count();
  scene.render(8);
  scene.step(0.05);
  reference.step(0.05);
  assert.ok(scene.count() > steady);
  assert.ok(scene.count() < 2800);
  close(scene.position(), reference.position());

  scene.render(0);
  scene.step(0.05);
  assert.ok(scene.visible(), 'rain fades when the forecast stops');
  for (let frame = 0; frame < 60; frame++) {
    scene.step(0.05);
  }
  assert.equal(scene.count(), 0);
  assert.equal(scene.visible(), false);
});

test('steady rain, heavy rain and downpour have distinct densities under the rendering limit', () => {
  const rates = [0, 0.2, 2, 4, 8, 12, 100];
  const counts = rates.map((rate) => {
    const scene = simulate('rain', rate, 0, 0, { reducedMotion: true });
    scene.step(0);
    return scene.count();
  });
  assert.equal(counts[0], 0);
  assert.ok(counts.slice(1, -1).every((count, i) => count > counts[i]));
  assert.equal(counts.at(-2), 3100);
  assert.equal(counts.at(-1), 3100);
});

test('rain follows the camera heading while north wind still blows south', () => {
  const turned = simulate('rain', 1, 50, 0, { yaw: Math.PI / 2 });
  const initial = turned.position();
  turned.step(0.05);
  assert.ok(Math.abs(turned.rotation() - Math.PI / 2) < 1e-6);
  close(turned.center(), [-5, 0, 0]);
  assert.ok(turned.position()[0] > initial[0]);
  assert.equal(turned.position()[2], initial[2]);
});

test('rain and snow reach the upper sky at every solar pitch and keep falling towards the street', () => {
  for (const kind of ['rain', 'snow']) {
    for (const zoom of [1, 6]) {
      let reference;
      for (const pitch of [14, 57, 72]) {
        for (const yaw of [0, 1.7]) {
          // Place the first particle near the top of the night view.
          const sampleY = kind === 'snow' ? 0.68 : 25.4 / 35;
          const samples = [0.5, sampleY, 0.5, 0.5];
          const scene = simulate(kind, 0.5, 0, 0, { zoom, pitch, yaw, random: () => samples.shift() ?? 0.5 });
          scene.step(0);
          const screen = scene.project();
          assert.ok(screen[1] > 0.85 && screen[1] < 1 && Math.abs(screen[2]) < 1);
          reference ??= screen;
          close(screen, reference);
          scene.step(0.03);
          assert.ok(scene.project()[1] < screen[1]);
        }
      }
    }
  }
});

test('close-ups keep foreground precipitation ahead of the street without changing its angular size', () => {
  for (const kind of ['rain', 'snow']) {
    for (const zoom of [1, 3, 6]) {
      const scene = simulate(kind, 0.6, 0, 0, { zoom, reducedMotion: true });
      scene.step(0);
      const scale = scene.scale();
      assert.equal(scale.x, scale.z);
      const near = -scene.center()[2] + 2 * scale.z;
      assert.ok(near > 0.1 && near < 10 / zoom, 'near particles lie between the camera and the street');
      assert.ok(Math.abs(scale.x / near - 1 / 7) < 1e-8);
      if (zoom === 6) {
        assert.ok(-scene.center()[2] + 12 * scale.z < 1.8, 'the middle of the volume reaches the foreground');
      }
    }
  }
});

test('reduced motion freezes precipitation when the scene is redrawn', () => {
  for (const kind of ['rain', 'snow']) {
    const frozen = simulate(kind, 1, 50, 45, { reducedMotion: true });
    const initial = frozen.position();
    frozen.step(0.5);
    frozen.step(9.5);
    assert.deepEqual(frozen.position(), initial);
  }
  const rain = simulate('rain', 0.2, 20, 270, { reducedMotion: true });
  rain.step(0);
  const initial = rain.position();
  const lightCount = rain.count();
  rain.render(8);
  rain.step(10);
  assert.deepEqual(rain.position(), initial);
  assert.ok(rain.count() > lightCount * 4);
});

test('wind direction controls drift on both axes while zero wind remains calm', () => {
  for (const kind of ['rain', 'snow']) {
    const calm = simulate(kind, 1, 0, 90);
    calm.step(0.05);
    const calmPosition = calm.position();
    for (const [direction, axis, sign] of [[90, 0, 1], [270, 0, -1], [0, 2, -1], [180, 2, 1]]) {
      const windy = simulate(kind, 1, 50, direction);
      windy.step(0.05);
      assert.ok((windy.position()[axis] - calmPosition[axis]) * sign > 0, `${kind} ${direction}`);
      if (kind === 'rain') {
        const wind = windy.wind()[axis === 0 ? 0 : 1];
        assert.ok(wind * sign > 0, 'the streak and the trajectory use the same wind direction');
      }
    }
  }
});

test('wind wraps both horizontal axes consistently at 30, 60 and 120 fps', () => {
  for (const [direction, axis, expected] of [[90, 0, -6.5], [270, 0, 6.5], [0, 2, -5.5], [180, 2, -18.5]]) {
    const positions = [30, 60, 120].map((fps) => {
      const simulation = simulate('rain', 1, 50, direction);
      // Avoid landing exactly on the depth boundary due to Float32 rounding.
      for (let frame = 1; frame <= fps * 11; frame++) {
        simulation.step(1 / fps);
      }
      return simulation.position();
    });
    for (const position of positions) {
      close(position, positions[1], 0.003);
      assert.ok(Math.abs(position[axis] - expected) < 0.003);
    }
  }
});
