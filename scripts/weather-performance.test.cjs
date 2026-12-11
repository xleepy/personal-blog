/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadCanvas } = require('./load-source.cjs');

function fakeClock() {
  let now = 100;
  let nextTimer = 0;
  const timers = new Map();
  const setTimeout = (callback, delay = 0) => {
    const timer = ++nextTimer;
    timers.set(timer, { time: now + delay, callback });
    return timer;
  };
  const clearTimeout = (timer) => timers.delete(timer);
  function advance(milliseconds) {
    const target = now + milliseconds;
    while (true) {
      const next = [...timers.entries()]
        .filter(([, timer]) => timer.time <= target)
        .sort(([, first], [, second]) => first.time - second.time)[0];
      if (!next) {
        break;
      }
      const [id, timer] = next;
      timers.delete(id);
      now = timer.time;
      timer.callback();
    }
    now = target;
  }

  return { globals: { performance: { now: () => now }, setTimeout, clearTimeout }, advance };
}

function setupPerformance(createGpuFrameTimer = () => null) {
  const { globals, advance } = fakeClock();
  const { createWeatherPerformance } = loadCanvas('weatherPerformance', {
    './gpuFrameTimer': { createGpuFrameTimer },
  }, globals);
  return { monitor: createWeatherPerformance(), advance };
}

test('records completed frames for ten seconds and waits for their asynchronous GPU samples', async () => {
  const pendingGpu = [];
  const { monitor, advance } = setupPerformance(() => ({
    begin: () => ({}),
    end: () => new Promise((resolve) => pendingGpu.push(resolve)),
    dispose() {},
  }));
  monitor.setContext({});
  monitor.setMonitoring(true);
  monitor.startRecording();
  assert.equal(monitor.getSnapshot().isRecording, true);

  monitor.beginFrame(10);
  advance(4);
  monitor.endFrame(11);
  advance(38);
  monitor.beginFrame(11);
  advance(8);
  monitor.endFrame(12);
  assert.equal(monitor.getSnapshot().summary.gpu, null);
  pendingGpu[1](6);
  await Promise.resolve();

  advance(9_949);
  assert.equal(monitor.getSnapshot().isRecording, true);
  advance(1);
  assert.equal(monitor.getRecording(), null);

  monitor.beginFrame(12);
  advance(9);
  monitor.endFrame(13);
  pendingGpu[0](2);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(monitor.getSnapshot().isRecording, false);
  assert.equal(monitor.getSnapshot().hasRecording, true);

  const recording = monitor.getRecording();
  assert.equal(recording.durationMs, 10_000);
  assert.equal(recording.frames.length, 2);
  assert.equal(recording.frames[0].cpuMs, 4);
  assert.equal(recording.frames[0].gpuMs, 2);
  assert.equal(recording.frames[0].frameIntervalMs, null);
  assert.equal(recording.frames[1].cpuMs, 8);
  assert.equal(recording.frames[1].gpuMs, 6);
  assert.equal(recording.frames[1].frameIntervalMs, 46);
  assert.equal(recording.summary.cpu.meanMs, 6);
  assert.equal(recording.summary.gpu.sampleCount, 2);
  assert.equal(recording.summary.frameInterval.p95Ms, 46);
});

test('ignores callbacks without a renderer draw and restarts the interval after a visibility change', async () => {
  const { monitor, advance } = setupPerformance();
  monitor.setMonitoring(true);
  monitor.setContext({});
  monitor.startRecording();

  monitor.beginFrame(1);
  advance(3);
  monitor.endFrame(1);
  assert.equal(monitor.getSnapshot().summary.frameCount, 0);
  assert.equal(monitor.getSnapshot().gpuSupported, false);

  monitor.beginFrame(1);
  advance(2);
  monitor.endFrame(2);
  monitor.resetFrameInterval();
  advance(1_500);
  monitor.beginFrame(2);
  advance(3);
  monitor.endFrame(3);
  advance(9_000);
  await new Promise((resolve) => setImmediate(resolve));

  const recording = monitor.getRecording();
  assert.equal(recording.summary.frameCount, 2);
  assert.equal(recording.summary.frameInterval, null);
  assert.equal(recording.summary.gpu, null);
  assert.equal(recording.frames[1].frameIntervalMs, null);
});

test('reads GPU queries only once available and discards results after a GPU disjoint', async () => {
  const { globals, advance } = fakeClock();
  const { createGpuFrameTimer } = loadCanvas('gpuFrameTimer', {}, globals);
  const query = {};
  const deleted = [];
  let available = false;
  let disjoint = false;
  let readings = 0;
  const timer = createGpuFrameTimer({
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
    getParameter: () => disjoint,
    isContextLost: () => false,
    createQuery: () => query,
    beginQuery() {},
    endQuery() {},
    deleteQuery: (value) => deleted.push(value),
    getQueryParameter: (_query, parameter) => {
      if (parameter === 1) {
        return available;
      }
      readings += 1;
      return 2_500_000;
    },
  });
  const result = timer.end(timer.begin());
  advance(50);
  assert.equal(readings, 0);
  available = true;
  advance(50);
  assert.equal(await result, 2.5);
  assert.equal(readings, 1);

  const invalidated = timer.end(timer.begin());
  disjoint = true;
  advance(50);
  assert.equal(await invalidated, null);
  assert.equal(readings, 1);
  assert.deepEqual(deleted, [query, query]);
  timer.dispose();
});
