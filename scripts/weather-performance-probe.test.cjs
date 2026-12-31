/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PerspectiveCamera } = require('three');
const { WebGLInfo } = require('three/src/renderers/webgl/WebGLInfo.js');
const { loadCanvas } = require('./load-source.cjs');

function mountProbe() {
  const TRIANGLES = 4;
  const info = WebGLInfo({ TRIANGLES });
  const canvas = new EventTarget();
  const context = { drawingBufferWidth: 2560, drawingBufferHeight: 1440 };
  const root = {
    renderer: { info, domElement: canvas, getContext: () => context, getPixelRatio: () => 2 },
    size: { width: 1280, height: 720 },
    camera: new PerspectiveCamera(60, 1280 / 720),
  };
  const finishedFrames = [];
  const scenes = [];
  const contexts = [];
  let intervalResets = 0;
  const subscribers = new Set();
  let beforeFrame;
  let afterFrame;
  let unmount;
  let monitoring = true;

  const { WeatherPerformanceProbe } = loadCanvas('WeatherPerformanceProbe', {
    '@react-three/fiber/legacy': {
      useFrame(callback, { phase }) {
        if (phase === 'start') {
          beforeFrame = callback;
          return;
        }
        assert.equal(phase, 'finish');
        afterFrame = callback;
      },
      useThree: (select) => select(root),
      useStore: () => ({
        subscribe(listener) {
          subscribers.add(listener);
          return () => subscribers.delete(listener);
        },
      }),
    },
    react: {
      useCallback: (callback) => callback,
      useLayoutEffect: (mount) => {
        unmount = mount();
      },
      useMemo: (read) => read(),
      useRef: (current) => ({ current }),
    },
  }, { document: new EventTarget() });

  WeatherPerformanceProbe({
    skyPixelBudget: 576 * 324,
    sceneInputs: {},
    readSceneState: () => ({}),
    profiler: {
      setContext: (next) => contexts.push(next),
      resetFrameInterval() {
        intervalResets++;
      },
      beginFrame: () => monitoring,
      endFrame: (serial, work, readScene) => {
        finishedFrames.push({ serial, ...work, autoReset: info.autoReset });
        if (readScene) {
          scenes.push(readScene().read());
        }
      },
    },
  });

  function renderPass(...draws) {
    info.render.frame += 1;
    if (info.autoReset) {
      info.reset();
    }
    for (const triangles of draws) {
      info.update(triangles * 3, TRIANGLES, 1);
    }
  }

  return {
    info,
    context,
    contexts,
    finishedFrames,
    scenes,
    renderPass,
    changeSchedule(frameloop, previous) {
      for (const listener of subscribers) {
        listener({ frameloop }, { frameloop: previous });
      }
      return intervalResets;
    },
    setMonitoring: (enabled) => {
      monitoring = enabled;
    },
    beforeFrame: () => beforeFrame(root),
    afterFrame: () => afterFrame?.(),
    unmount: () => unmount(),
  };
}

test('the scene probe excludes time spent behind a covering window from frame intervals', () => {
  const probe = mountProbe();
  assert.equal(probe.changeSchedule('demand', 'demand'), 0);
  assert.equal(probe.changeSchedule('never', 'demand'), 1);
  assert.equal(probe.changeSchedule('demand', 'never'), 1);
  probe.unmount();
  assert.equal(probe.changeSchedule('never', 'demand'), 1);
});

test('the scene probe records the sky budget and counts sky, shadow and city draws together', () => {
  const probe = mountProbe();
  probe.renderPass(90);

  probe.beforeFrame();
  assert.equal(probe.info.autoReset, false);
  probe.renderPass(2);
  probe.renderPass(5);
  probe.renderPass(8, 3);
  probe.afterFrame();

  assert.deepEqual(probe.finishedFrames, [
    { serial: 4, drawCalls: 4, triangles: 18, autoReset: true },
  ]);
  assert.deepEqual({ ...probe.scenes[0].skyPass }, { width: 576, height: 324, marchSteps: 24 });

  probe.setMonitoring(false);
  probe.beforeFrame();
  probe.renderPass(4);
  probe.afterFrame();

  assert.equal(probe.finishedFrames.length, 1);
  assert.equal(probe.info.render.calls, 1);
  assert.equal(probe.info.render.triangles, 4);
  probe.unmount();
});

test('the scene probe discards an interrupted frame when rendering resumes and releases counters on unmount', () => {
  const probe = mountProbe();
  probe.beforeFrame();
  probe.renderPass(90);

  probe.beforeFrame();
  probe.renderPass(3);
  probe.afterFrame();

  probe.beforeFrame();
  probe.renderPass(50);
  probe.unmount();
  probe.afterFrame();

  assert.deepEqual(probe.finishedFrames, [
    { serial: 0, drawCalls: 0, triangles: 0, autoReset: true },
    { serial: 2, drawCalls: 1, triangles: 3, autoReset: true },
    { serial: 2, drawCalls: 0, triangles: 0, autoReset: true },
  ]);
  assert.equal(probe.info.autoReset, true);
  assert.deepEqual(probe.contexts, [probe.context, null]);
});
