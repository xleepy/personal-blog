/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { WebGLInfo } = require('three/src/renderers/webgl/WebGLInfo.js');
const { loadCanvas } = require('./load-source.cjs');

function mountProbe() {
  const TRIANGLES = 4;
  const info = WebGLInfo({ TRIANGLES });
  const canvas = new EventTarget();
  const context = {};
  const root = { gl: { info, domElement: canvas, getContext: () => context } };
  const finishedFrames = [];
  const contexts = [];
  let beforeFrame;
  let afterFrame;
  let unmount;
  let monitoring = true;

  const { WeatherPerformanceProbe } = loadCanvas('WeatherPerformanceProbe', {
    '@react-three/fiber': {
      addAfterEffect(callback) {
        afterFrame = callback;
        return () => {
          afterFrame = undefined;
        };
      },
      useFrame(callback) {
        beforeFrame = callback;
      },
      useThree: (select) => select(root),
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
    sceneInputs: {},
    readSceneState: () => ({}),
    profiler: {
      setContext: (next) => contexts.push(next),
      resetFrameInterval() {},
      beginFrame: () => monitoring,
      endFrame: (serial, work) => finishedFrames.push({ serial, ...work, autoReset: info.autoReset }),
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
    renderPass,
    setMonitoring: (enabled) => {
      monitoring = enabled;
    },
    beforeFrame: () => beforeFrame(root),
    afterFrame: () => afterFrame?.(),
    unmount: () => unmount(),
  };
}

test('the scene probe accumulates both renderer passes and restores normal counter resets', () => {
  const probe = mountProbe();
  probe.renderPass(90);

  probe.beforeFrame();
  assert.equal(probe.info.autoReset, false);
  probe.renderPass(2);
  probe.renderPass(8, 3);
  probe.afterFrame();

  assert.deepEqual(probe.finishedFrames, [
    { serial: 3, drawCalls: 3, triangles: 13, autoReset: true },
  ]);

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
