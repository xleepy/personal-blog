/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const test = require('node:test');

const { loadSource, loadCanvas } = require('./load-source.cjs');

test('the production sky covers all seven periods in Prague and stays continuous across midnight', () => {
  const { getSolarVisuals, getCityTime } = loadCanvas('solar');
  for (let month = 0; month < 12; month++) {
    const periods = new Set();
    for (let minute = 0; minute < 1440; minute += 10) {
      const now = new Date(Date.UTC(2028, month, 15, 0, minute));
      const sky = getSolarVisuals(now, 50, 14, 3600);
      const city = getCityTime(now, 50, 14, 3600);
      periods.add(sky.period);
      assert.equal(city.daylight, sky.daylight);
      assert.equal(city.weekend, new Date(now.getTime() + 3600000).getUTCDay() % 6 === 0);
    }
    assert.equal(periods.size, 7);
    const midnight = Date.UTC(2028, month + 1, 1);
    const before = getSolarVisuals(new Date(midnight - 1000));
    const after = getSolarVisuals(new Date(midnight));
    assert.equal(before.timeVisuals.zenithColor, after.timeVisuals.zenithColor);
    assert.ok(Math.abs(before.elevation - after.elevation) < 0.1);
    assert.notEqual(before.solarHour, after.solarHour);
  }
});

test('time hook refreshes on timer, focus and visible resume, then cleans up', () => {
  const listeners = new Map();
  const intervals = new Map();
  let cleanup;
  let updates = 0;
  const document = {
    visibilityState: 'hidden',
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
  };
  const window = {
    setInterval: (callback, delay) => {
      intervals.set(1, { callback, delay });
      return 1;
    },
    clearInterval: (id) => intervals.delete(id),
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
  };
  const { useTimeOfDay } = loadSource('src/widgets/city/ui/useTimeOfDay.ts', {
    './canvas/solar': { getSolarVisuals: (date, latitude, longitude) => ({ date, latitude, longitude }) },
    react: {
      useMemo: (compute) => compute(),
      useState: (initialize) => [initialize(), (date) => {
        assert.ok(date instanceof Date);
        updates++;
      }],
      useEffect: (callback) => {
        cleanup = callback();
      },
    },
  }, { Date, window, document });
  const result = useTimeOfDay(50, 14);
  assert.equal(result.latitude, 50);
  assert.equal(result.longitude, 14);
  assert.ok(result.date instanceof Date);
  assert.equal(updates, 0, 'effect must not synchronously set state');
  assert.equal(intervals.size, 1);
  const { callback, delay } = intervals.get(1);
  assert.equal(delay, 30_000);
  callback();
  listeners.get('focus')();
  listeners.get('visibilitychange')();
  assert.equal(updates, 2);
  document.visibilityState = 'visible';
  listeners.get('visibilitychange')();
  assert.equal(updates, 3);
  cleanup();
  assert.equal(listeners.size, 0);
  assert.equal(intervals.size, 0);
});
