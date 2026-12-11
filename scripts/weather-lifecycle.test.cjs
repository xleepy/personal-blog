/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS regression harness. */
const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const { loadSource } = require('./load-source.cjs');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const response = (weatherCode = 0) => ({
  ok: true,
  json: async () => ({
    current: {
      weather_code: weatherCode,
      temperature_2m: 12,
      relative_humidity_2m: 55,
      wind_speed_10m: 8,
    },
  }),
});

function createHarness({
  fetcher, permissions, denied = false, pendingLocation = false, coords = { latitude: 1, longitude: 2 },
} = {}) {
  let state;
  const effects = [];
  let refresh = null;
  const locations = [];
  let now = 1000000;
  let timerId = 0;
  const listeners = new Map();
  const timers = new Map();
  const calls = [];
  const updates = [];
  const react = {
    ...React,
    useState: (initial) => {
      state ??= initial;
      return [state, (value) => {
        state = value;
        updates.push(value);
      }];
    },
    useEffect: (callback) => {
      effects.push(callback);
    },
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
  };
  const sandbox = {
    AbortController,
    DOMException,
    Date: { now: () => now },
    navigator: {
      permissions,
      geolocation: {
        getCurrentPosition: (success, failure, options) => {
          locations.push({ success, failure, options });
          if (pendingLocation) {
            return;
          }
          if (denied) {
            failure({ code: 1 });
            return;
          }
          success({ coords });
        },
      },
    },
    document,
    window: {
      setTimeout: (callback, delay) => {
        if (delay === 900000) {
          assert.equal(refresh, null);
          refresh = { callback, due: now + delay, id: ++timerId };
          return refresh.id;
        }
        assert.equal(delay, 10000);
        timers.set(++timerId, callback);
        return timerId;
      },
      clearTimeout: (id) => {
        if (id === refresh?.id) {
          refresh = null;
        }
        timers.delete(id);
      },
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name) => listeners.delete(name),
    },
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      return fetcher ? fetcher(url, options, calls.length) : response();
    },
  };
  const { WeatherProvider, useWeather } = loadSource('src/entities/weather/index.ts', { react }, sandbox);
  function Forecast({ reader }) {
    const { status, weather } = useWeather();
    return React.createElement('output', null, `${reader}:${weather?.condition ?? status}`);
  }
  function renderReaders() {
    return renderToStaticMarkup(React.createElement(WeatherProvider, null,
      React.createElement(Forecast, { reader: 'city' }),
      React.createElement(Forecast, { reader: 'taskbar' }),
    ));
  }

  const initialMarkup = renderReaders();
  const cleanups = effects.map((effect) => effect());
  const cleanup = () => {
    for (const stop of cleanups) {
      stop();
    }
  };
  return {
    get state() {
      return state;
    },
    get locationCalls() {
      return locations.length;
    },
    locations,
    get refresh() {
      return refresh;
    },
    calls,
    updates,
    listeners,
    timers,
    cleanup,
    completeLocation: () => locations.at(-1).success({ coords }),
    advance: (milliseconds) => {
      now += milliseconds;
    },
    tick: (clockCorrection = 0) => {
      const { callback, due } = refresh;
      assert.ok(now >= due);
      refresh = null;
      now += clockCorrection;
      callback();
    },
    emit: (name) => listeners.get(name)(),
    document,
    initialMarkup,
    renderReaders,
  };
}

test('snow showers 85 and 86 map to snow', async () => {
  for (const code of [85, 86]) {
    const h = createHarness({ fetcher: async () => response(code) });
    await flush();
    assert.equal(h.state.weather.condition, 'snow');
    assert.equal(h.state.source, 'location');
    assert.equal(h.calls.length, 1);
    assert.equal(h.locationCalls, 1);
    h.cleanup();
  }
});

test('the public provider gives both consumers one shared forecast', async (t) => {
  const h = createHarness({ fetcher: async () => response(61) });
  t.after(h.cleanup);
  assert.equal(h.initialMarkup, '<output>city:loading</output><output>taskbar:loading</output>');
  await flush();
  assert.equal(h.renderReaders(), '<output>city:rain</output><output>taskbar:rain</output>');
  assert.equal(h.calls.length, 1);
  assert.equal(h.locationCalls, 1);
});

test('optional measurements are requested, bounded, and absent fields remain optional', async () => {
  const h = createHarness({ fetcher: async () => ({
    ok: true,
    json: async () => ({ utc_offset_seconds: 3600, current: {
      weather_code: 61, temperature_2m: 12, relative_humidity_2m: 55, wind_speed_10m: 8,
      cloud_cover: 125, cloud_cover_low: -5, cloud_cover_mid: 42, cloud_cover_high: 105,
      precipitation: -2, wind_direction_10m: -10,
    } }),
  }) });
  await flush();
  assert.match(h.calls[0].url, /cloud_cover,precipitation,wind_direction_10m/);
  assert.match(h.calls[0].url, /timezone=auto/);
  assert.equal(h.state.weather.utcOffsetSeconds, 3600);
  assert.match(h.calls[0].url, /cloud_cover_low,cloud_cover_mid,cloud_cover_high/);
  assert.equal(h.state.weather.cloudCover, 100);
  assert.equal(h.state.weather.cloudCoverLow, 0);
  assert.equal(h.state.weather.cloudCoverMid, 42);
  assert.equal(h.state.weather.cloudCoverHigh, 100);
  assert.equal(h.state.weather.precipitation, 0);
  assert.equal(h.state.weather.windDirection, 350);
  assert.equal(h.state.weather.latitude, 1);
  assert.equal(h.state.weather.longitude, 2);
  h.cleanup();

  const missing = createHarness();
  await flush();
  assert.equal(missing.state.status, 'ready');
  assert.equal(missing.state.weather.cloudCover, undefined);
  assert.equal(missing.state.weather.cloudCoverLow, undefined);
  assert.equal(missing.state.weather.cloudCoverMid, undefined);
  assert.equal(missing.state.weather.cloudCoverHigh, undefined);
  assert.equal(missing.state.weather.precipitation, undefined);
  assert.equal(missing.state.weather.windDirection, undefined);
  assert.equal(missing.state.weather.utcOffsetSeconds, undefined);
  missing.cleanup();
});

test('high cloud cover remains distinct from a clear lower sky', async () => {
  const h = createHarness({ fetcher: async () => ({
    ok: true,
    json: async () => ({ current: {
      weather_code: 2, temperature_2m: 12, relative_humidity_2m: 55, wind_speed_10m: 8,
      cloud_cover_low: 0, cloud_cover_mid: 0, cloud_cover_high: 100,
    } }),
  }) });
  await flush();
  assert.equal(h.state.status, 'ready');
  assert.equal(h.state.weather.cloudCoverLow, 0);
  assert.equal(h.state.weather.cloudCoverMid, 0);
  assert.equal(h.state.weather.cloudCoverHigh, 100);
  h.cleanup();
});

test('precipitation accumulation is converted to an hourly equivalent', async () => {
  for (const [interval, amount] of [[900, 1], [3600, 4], [undefined, 1], [0, 1]]) {
    const h = createHarness({ fetcher: async () => ({
      ok: true,
      json: async () => ({ current: {
        weather_code: 61, temperature_2m: 12, relative_humidity_2m: 55, wind_speed_10m: 8,
        precipitation: amount, interval,
      } }),
    }) });
    await flush();
    assert.equal(h.state.weather.precipitation, 4, `interval ${interval}`);
    h.cleanup();
  }
});

test('invalid required measurements trigger fallback and non-finite optional precipitation is omitted', async (t) => {
  for (const invalid of [{ relative_humidity_2m: 155 }, { wind_speed_10m: -8 }]) {
    const h = createHarness({ fetcher: async (url, options, count) => {
      const { current } = await response(61).json();
      if (count === 1) {
        return Response.json({ current: { ...current, ...invalid } });
      }
      return Response.json({ current: { ...current, precipitation: 1e308, interval: 900 } });
    } });
    t.after(h.cleanup);
    await flush();
    assert.equal(h.state.source, 'prague');
    assert.equal(h.calls.length, 2);
    assert.equal(h.state.status, 'ready');
    assert.equal(h.state.weather.humidity, 55);
    assert.equal(h.state.weather.windSpeed, 8);
    assert.equal(h.state.weather.precipitation, undefined);
  }
});

test('location request failure falls back to Prague; denied location fetches Prague once', async () => {
  const fallback = createHarness({ fetcher: async (url, options, count) => {
    if (count === 1) {
      throw new Error('network');
    }
    return response(61);
  } });
  await flush();
  assert.equal(fallback.state.source, 'prague');
  assert.equal(fallback.state.weather.latitude, 50.0755);
  assert.equal(fallback.state.weather.longitude, 14.4378);
  assert.deepEqual({ ...fallback.state.location }, { latitude: 1, longitude: 2 });
  assert.equal(fallback.calls.length, 2);
  assert.match(fallback.calls[1].url, /latitude=50\.0755/);
  fallback.cleanup();
  const denied = createHarness({ denied: true });
  await flush();
  assert.equal(denied.state.source, 'prague');
  assert.equal(denied.calls.length, 1);
  denied.cleanup();
});

test('total failure and unsupported weather codes leave weather unavailable', async () => {
  for (const fetcher of [async () => {
    throw new Error('offline');
  }, async () => response(83)]) {
    const h = createHarness({ fetcher });
    await flush();
    assert.equal(h.state.status, 'unavailable');
    assert.equal(h.state.weather, null);
    assert.equal(h.state.updatedAt, null);
    assert.equal(h.calls.length, 2);
    h.cleanup();
  }
});

test('15 minute refresh retains failed data as stale; visibility/focus recover only stale data', async () => {
  let failing = false;
  const h = createHarness({ fetcher: async () => {
    if (failing) {
      throw new Error('offline');
    }
    return response();
  } });
  await flush();
  const previous = h.state.weather;
  const updatedAt = h.state.updatedAt;
  failing = true;
  h.advance(900001);
  h.tick();
  await flush();
  assert.equal(h.state.status, 'stale');
  assert.equal(h.state.weather, previous);
  assert.equal(h.state.updatedAt, updatedAt);
  failing = false;
  h.emit('visibilitychange');
  await flush();
  assert.equal(h.state.status, 'ready');
  assert.ok(h.state.updatedAt > updatedAt);
  const count = h.calls.length;
  h.emit('focus');
  await flush();
  assert.equal(h.calls.length, count);
  h.document.visibilityState = 'hidden';
  h.advance(900001);
  h.tick();
  await flush();
  assert.equal(h.calls.length, count);
  h.document.visibilityState = 'visible';
  h.emit('focus');
  await flush();
  assert.equal(h.calls.length, count + 1);
  assert.equal(h.locationCalls, 4);
  h.cleanup();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.refresh, null);
});

const pendingFetch = (url, { signal }) => new Promise((resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('aborted')));
});

test('unmount aborts requests without state updates or fallback; pending geolocation cannot fetch', async () => {
  const h = createHarness({ fetcher: pendingFetch });
  await flush();
  const previous = h.state;
  h.cleanup();
  await flush();
  assert.equal(h.calls[0].signal.aborted, true);
  assert.equal(h.state, previous);
  assert.equal(h.calls.length, 1);
  assert.equal(h.timers.size, 0);
  const location = createHarness({ pendingLocation: true });
  assert.equal(location.timers.size, 1);
  location.cleanup();
  await flush();
  assert.equal(location.calls.length, 0);
  assert.equal(location.timers.size, 0);
  location.completeLocation();
  await flush();
  assert.equal(location.calls.length, 0);
});

test('resuming a location lookup after unmount never starts another forecast', async () => {
  const h = createHarness({ pendingLocation: true });
  h.completeLocation();
  await Promise.resolve();
  const requestsBeforeUnmount = h.calls.length;
  h.cleanup();
  await flush();
  assert.equal(h.calls.length, requestsBeforeUnmount);
  assert.equal(h.timers.size, 0);
});

test('late location permission replaces Prague without waiting for the next refresh', async () => {
  const h = createHarness({ pendingLocation: true });
  await flush();
  assert.equal(h.state.status, 'loading');
  assert.equal(h.calls.length, 0);
  assert.equal(h.timers.size, 1);
  h.timers.values().next().value();
  await flush();
  assert.equal(h.state.status, 'ready');
  assert.equal(h.state.source, 'prague');
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /latitude=50\.0755/);
  assert.equal(h.timers.size, 0);
  h.completeLocation();
  await flush();
  assert.equal(h.calls.length, 2);
  assert.match(h.calls[1].url, /latitude=1&longitude=2/);
  assert.equal(h.state.source, 'location');
  assert.deepEqual({ ...h.state.location }, { latitude: 1, longitude: 2 });
  h.cleanup();
});

for (const outcome of ['success', 'failure']) {
  test(`a late location grant replaces the pending Prague ${outcome} with exactly one local forecast`, async (t) => {
    const prague = Promise.withResolvers();
    const local = Promise.withResolvers();
    const h = createHarness({
      pendingLocation: true,
      fetcher: (url) => url.includes('latitude=50.0755') ? prague.promise : local.promise,
    });
    t.after(h.cleanup);
    h.timers.values().next().value();
    await flush();
    h.completeLocation();
    await flush();
    assert.equal(h.state.location.latitude, 1);
    assert.equal(h.calls.length, 1);
    assert.match(h.calls[0].url, /latitude=50\.0755/);
    const updatesBeforePragueFinished = h.updates.length;

    if (outcome === 'success') {
      prague.resolve(response(61));
    } else {
      prague.reject(new Error('offline'));
    }
    await flush();

    assert.equal(h.calls.length, 2);
    assert.match(h.calls[1].url, /latitude=1&longitude=2/);
    assert.deepEqual(h.updates.slice(updatesBeforePragueFinished).map(({ status }) => status), ['loading']);
    assert.equal(h.state.weather, null);
    assert.equal(h.state.source, null);

    local.resolve(response());
    await flush();
    assert.equal(h.calls.length, 2);
    assert.equal(h.state.status, 'ready');
    assert.equal(h.state.source, 'location');
    assert.equal(h.state.weather.condition, 'clear');
  });
}

test('location timeout is retried on the next scheduled refresh', async () => {
  const h = createHarness({ pendingLocation: true });
  h.timers.values().next().value();
  await flush();
  h.advance(900000);
  h.tick();
  assert.equal(h.locationCalls, 2);
  h.completeLocation();
  await flush();
  assert.equal(h.state.source, 'location');
  h.cleanup();
});

test('fetch timeout aborts both attempts and ends unavailable', async () => {
  const h = createHarness({ fetcher: pendingFetch });
  await flush();
  h.timers.values().next().value();
  await flush();
  assert.equal(h.calls[0].signal.aborted, true);
  assert.equal(h.calls.length, 2);
  h.timers.values().next().value();
  await flush();
  assert.equal(h.calls[1].signal.aborted, true);
  assert.equal(h.state.status, 'unavailable');
  h.cleanup();
  assert.equal(h.timers.size, 0);
});

test('only rounded device coordinates reach the forecast service and the shared state', async () => {
  const h = createHarness({ coords: { latitude: 50.087123, longitude: -0.126755 } });
  await flush();
  assert.match(h.calls[0].url, /latitude=50\.09&longitude=-0\.13&/);
  assert.deepEqual({ ...h.state.location }, { latitude: 50.09, longitude: -0.13 });
  h.cleanup();
});

function locationPermission(state) {
  const status = new EventTarget();
  status.state = state;
  return {
    query: async ({ name }) => {
      assert.equal(name, 'geolocation');
      return status;
    },
    change(next) {
      status.state = next;
      status.dispatchEvent(new Event('change'));
    },
  };
}

test('returning to a visible tab starts one fresh lookup and resets the 15 minute deadline', async (t) => {
  const coords = { latitude: 48.15, longitude: 17.11 };
  const h = createHarness({ coords });
  t.after(h.cleanup);
  await flush();
  const oldTimer = h.refresh;
  assert.equal(h.locations[0].options.maximumAge, 0);
  coords.latitude = 35.6762;
  coords.longitude = 139.6503;
  h.advance(24 * 3600000 - 1000);
  h.emit('visibilitychange');
  h.emit('focus');
  await flush();
  assert.equal(h.locationCalls, 2);
  assert.match(h.calls[1].url, /latitude=35\.68&longitude=139\.65&/);
  assert.deepEqual({ ...h.state.location }, { latitude: 35.68, longitude: 139.65 });
  assert.equal(h.state.weather.latitude, 35.68);
  assert.equal(h.refresh.due, oldTimer.due + 24 * 3600000 - 1000);
  h.advance(1000);
  oldTimer.callback();
  await flush();
  assert.equal(h.calls.length, 2);
  h.advance(899000);
  h.tick();
  await flush();
  assert.equal(h.locationCalls, 3);
  assert.equal(h.calls.length, 3);
});

test('a clock correction cannot stop the scheduled refresh', async (t) => {
  const h = createHarness();
  t.after(h.cleanup);
  await flush();
  const scheduled = h.refresh;
  h.advance(900000);
  h.tick(-1000);
  await flush();
  assert.equal(h.calls.length, 2);
  assert.notEqual(h.refresh.id, scheduled.id);
});

test('revocation while Prague is loading reuses that request and ignores a late position', async (t) => {
  const permissions = locationPermission('prompt');
  const prague = Promise.withResolvers();
  const h = createHarness({ permissions, pendingLocation: true, fetcher: () => prague.promise });
  t.after(h.cleanup);
  await flush();
  h.timers.values().next().value();
  await flush();
  permissions.change('denied');
  h.completeLocation();
  prague.resolve(response());
  await flush();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].signal.aborted, false);
  assert.equal(h.state.source, 'prague');
  assert.equal(h.state.location, null);
});

test('a denied permission skips device lookups until a new grant', async () => {
  const permissions = locationPermission('denied');
  const h = createHarness({ permissions });
  await flush();
  h.advance(900000);
  h.tick();
  await flush();
  assert.equal(h.locationCalls, 0);
  assert.equal(h.calls.length, 2);
  assert.equal(h.state.source, 'prague');
  permissions.change('prompt');
  assert.equal(h.locationCalls, 0);
  permissions.change('granted');
  await flush();
  assert.equal(h.locationCalls, 1);
  assert.equal(h.state.source, 'location');
  h.cleanup();
  permissions.change('denied');
  await flush();
  assert.equal(h.calls.length, 3);
  assert.equal(h.refresh, null);
});

test('an explicit denial without Permissions support forgets the previous local forecast', async (t) => {
  for (const permissions of [undefined, { query: async () => {
    throw new TypeError('unsupported');
  } }]) {
    const h = createHarness({ permissions, pendingLocation: true });
    t.after(h.cleanup);
    await flush();
    h.completeLocation();
    await flush();
    assert.equal(h.state.source, 'location');
    h.advance(900000);
    h.tick();
    h.locations[1].failure({ code: 1 });
    assert.equal(h.state.weather, null);
    assert.equal(h.state.location, null);
    await flush();
    assert.equal(h.state.source, 'prague');
    h.advance(900000);
    h.tick();
    await flush();
    assert.equal(h.locationCalls, 2);
    assert.equal(h.calls.length, 3);
    assert.match(h.calls[2].url, /latitude=50\.0755/);
  }
});

for (const state of ['denied', 'prompt']) {
  test(`changing a grant to ${state} discards a late forecast even if Prague fails`, async (t) => {
    const permissions = locationPermission('granted');
    const local = Promise.withResolvers();
    const h = createHarness({
      permissions,
      fetcher: (url, options, count) => {
        if (count === 1) {
          return response(61);
        }
        if (count === 2) {
          return local.promise;
        }
        throw new Error('offline');
      },
    });
    t.after(h.cleanup);
    await flush();
    assert.equal(h.state.source, 'location');
    h.advance(900000);
    h.tick();
    await flush();
    assert.equal(h.state.status, 'refreshing');
    permissions.change(state);
    assert.equal(h.calls[1].signal.aborted, true);
    assert.equal(h.state.location, null);
    assert.equal(h.state.weather, null);
    assert.equal(h.state.source, null);
    assert.equal(h.state.updatedAt, null);
    await flush();
    assert.equal(h.state.status, 'unavailable');
    const fallback = h.state;
    local.resolve(response(73));
    await flush();
    assert.equal(h.state, fallback);
    assert.equal(h.calls.length, 3);
    assert.match(h.calls[2].url, /latitude=50\.0755/);
  });
}

test('a timed-out location cannot replace a newer lookup or survive revocation', async (t) => {
  const permissions = locationPermission('granted');
  const h = createHarness({ permissions, pendingLocation: true });
  t.after(h.cleanup);
  await flush();
  h.timers.values().next().value();
  await flush();
  h.advance(900000);
  h.tick();
  h.locations[0].success({ coords: { latitude: 3, longitude: 4 } });
  await flush();
  assert.equal(h.state.location, null);
  assert.equal(h.calls.length, 1);
  permissions.change('denied');
  h.completeLocation();
  await flush();
  assert.equal(h.state.source, 'prague');
  assert.equal(h.state.location, null);
  assert.equal(h.calls.length, 2);
  assert.match(h.calls[1].url, /latitude=50\.0755/);
});

test('unmounting during permission discovery does not start a lookup', async () => {
  const permissions = locationPermission('granted');
  const h = createHarness({ permissions });
  h.cleanup();
  await flush();
  permissions.change('denied');
  assert.equal(h.locationCalls, 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.refresh, null);
});

test('revoking access after a timeout keeps the Prague forecast and its next refresh', async (t) => {
  const permissions = locationPermission('granted');
  const h = createHarness({ permissions, pendingLocation: true });
  t.after(h.cleanup);
  await flush();
  h.timers.values().next().value();
  await flush();
  assert.equal(h.state.source, 'prague');
  permissions.change('denied');
  h.completeLocation();
  await flush();
  assert.equal(h.calls.length, 1);
  assert.equal(h.state.location, null);
  h.advance(900000);
  h.tick();
  await flush();
  assert.equal(h.calls.length, 2);
  assert.equal(h.locationCalls, 1);
  assert.match(h.calls[1].url, /latitude=50\.0755/);
});
