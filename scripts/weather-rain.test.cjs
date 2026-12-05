/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real frame callback without WebGL. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { Group, Matrix4, PerspectiveCamera, Vector3 } = require('three');

const { loadCanvas } = require('./load-source.cjs');

function simulate(precipitation, intensity, windSpeed = 0, windDirection = 0, {
  yaw = 0, pitch = 14, reducedMotion = false, zoom = 1, random = () => 0.5,
} = {}) {
  const refs = [];
  let frame;
  const camera = new PerspectiveCamera(60, 16 / 9);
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
  const math = Object.create(Math);
  math.random = random;
  const { Rain } = loadCanvas('Rain.tsx', {
    '@react-three/fiber': { useFrame: (callback) => {
      frame = callback;
    } },
    react: {
      useLayoutEffect: (callback) => callback(),
      useRef: (value) => {
        const ref = { current: refs.length === 0 ? mesh : value };
        refs.push(ref);
        return ref;
      },
    },
  }, { Math: math });
  Rain({ precipitation, intensity, windSpeed, windDirection, reducedMotion, zoom });
  return {
    step: (delta) => frame({ camera }, delta),
    particleMatrix: () => first.toArray(),
    project: () => mesh.localToWorld(new Vector3().setFromMatrixPosition(first)).project(camera).toArray(),
    position: () => Array.from(refs[2].current.slice(0, 3)),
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

for (const [kind, intensity] of [['rain', 1], ['snow', 0.65]]) {
  const distancePerFrame = kind === 'snow' ? 0.045 * 1.3 : 0.35 * 4;
  const expectedSpeed = distancePerFrame * 60;
  test(`${kind} preserves fall speed at 30, 60 and 120 fps`, () => {
    const positions = [30, 60, 120].map((fps) => {
      const simulation = simulate(kind, intensity);
      for (let frame = 1; frame <= fps; frame++) {
        simulation.step(1 / fps);
      }
      return simulation.position();
    });
    for (const position of positions) {
      close(position, positions[1]);
      const unwrapped = 10 - expectedSpeed;
      const expectedY = unwrapped < -10 ? 25 - ((-10 - unwrapped) % 35) : unwrapped;
      assert.ok(Math.abs(position[1] - expectedY) < 0.001);
    }
  });

  test(`${kind} preserves overshoot and sway through repeated respawns`, () => {
    const positions = [30, 60, 120].map((fps) => {
      const simulation = simulate(kind, intensity);
      for (let frame = 1; frame <= fps * 30; frame++) {
        simulation.step(1 / fps);
      }
      return simulation.position();
    });
    for (const position of positions) {
      close(position, positions[1], 0.003);
    }
    const expected = 25 - ((-10 - (10 - expectedSpeed * 30)) % 35);
    assert.ok(Math.abs(positions[1][1] - expected) < 0.003);
  });

  test(`${kind} caps resumed frames and ignores detached meshes`, () => {
    const paused = simulate(kind, intensity);
    const normal = simulate(kind, intensity);
    paused.step(0.03);
    normal.step(0.03);
    paused.step(20);
    normal.step(0.05);
    close(paused.particleMatrix(), normal.particleMatrix());
    paused.detach();
    paused.step(1);
    close(paused.position(), normal.position());
  });
}


test('intensity changes particle count without changing fall speed', () => {
  for (const kind of ['rain', 'snow']) {
    const light = simulate(kind, 0.2);
    const heavy = simulate(kind, 1);
    light.step(0.05);
    heavy.step(0.05);
    close(light.position(), heavy.position());
  }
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
          const samples = [0.5, 0.68, 0.5, 0.5];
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
    }
  }
});

test('wind wraps both horizontal axes consistently at 30, 60 and 120 fps', () => {
  for (const [direction, axis, expected] of [[90, 0, -22.5], [270, 0, 22.5], [0, 2, -19.5], [180, 2, -4.5]]) {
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
