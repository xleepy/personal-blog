/* eslint-disable @typescript-eslint/no-require-imports -- Exercise TypeScript modules in Node. */
const assert = require('node:assert/strict');
const test = require('node:test');

const { loadCanvas: load } = require('./load-source.cjs');

const { getAtmosphere } = load('atmosphere');
const { cycleInstant, DEFAULT_DEBUG_SETTINGS, getDebugWeather, getDebugTime, getTimePresets, isWeatherDebugActive } = load('debug');
const { getSolarVisuals } = load('solar');
const live = Object.freeze({
  condition: 'partly-cloudy', weatherCode: 2, temperature: 12, humidity: 55, windSpeed: 8,
  cloudCover: 60, cloudCoverLow: 40, cloudCoverMid: 0, cloudCoverHigh: 50,
  latitude: 89, longitude: 0,
});
const settings = (overrides = {}) => ({ ...DEFAULT_DEBUG_SETTINGS, ...overrides });

test('observed cloud layers select cirrus, stratus, and mixed skies', () => {
  const cirrus = getAtmosphere({ ...live, cloudCoverLow: 0, cloudCoverMid: 0, cloudCoverHigh: 100 });
  assert.equal(cirrus.cloudProfile, 'cirrus');
  assert.equal(cirrus.lowCloudCover, 0);
  assert.equal(cirrus.highCloudCover, 1);
  const stratus = getAtmosphere({ ...live, condition: 'overcast', weatherCode: 3, cloudCoverLow: 100, cloudCoverHigh: 0 });
  assert.equal(stratus.cloudProfile, 'stratus');
  assert.equal(stratus.cloudDepth, 0.28);
  assert.equal(stratus.lowCloudCover, 1);
  assert.equal(stratus.highCloudCover, 0);
  const mixed = getAtmosphere(live);
  assert.equal(mixed.cloudProfile, 'mixed');
  assert.equal(mixed.lowCloudCover, 0.4);
  assert.equal(mixed.highCloudCover, 0.5);
});

test('city horizon fade is limited to broken clouds in partly cloudy weather', () => {
  const normal = getAtmosphere(live).cloudHorizonFade;
  const mostlyCovered = getAtmosphere({ ...live, cloudCoverLow: 88 }).cloudHorizonFade;
  assert.ok(normal > 0);
  assert.ok(mostlyCovered > 0 && mostlyCovered < normal);
  assert.equal(getAtmosphere({ ...live, cloudCoverLow: 100 }).cloudHorizonFade, 0);
  for (const condition of ['clear', 'overcast', 'fog', 'rain', 'snow', 'thunderstorm']) {
    assert.equal(getAtmosphere({ ...live, condition }).cloudHorizonFade, 0, condition);
  }
});

test('thunderstorm and shower codes produce deep convective clouds', () => {
  const fair = getAtmosphere({ ...live, cloudCoverHigh: 0 });
  for (const [condition, weatherCode] of [['thunderstorm', 95], ['rain', 80], ['rain', 81], ['rain', 82], ['snow', 85], ['snow', 86]]) {
    const cloud = getAtmosphere({ ...live, condition, weatherCode, cloudCoverLow: 100, cloudCoverHigh: 0 });
    assert.equal(cloud.cloudProfile, 'cumulus', `${condition} ${weatherCode}`);
    assert.equal(cloud.cloudDepth, 1, `${condition} ${weatherCode}`);
    assert.ok(fair.cloudDepth < cloud.cloudDepth / 2, 'fair-weather clouds must stay shallower than storm towers');
  }
});

test('partial layer data falls back to total cover rather than assuming clear lower layers', () => {
  const cloud = getAtmosphere({ ...live, cloudCover: 80, cloudCoverLow: undefined, cloudCoverMid: undefined, cloudCoverHigh: 100 });
  assert.equal(cloud.lowCloudCover, 0.8);
  assert.equal(cloud.highCloudCover, 1);
  assert.equal(cloud.cloudProfile, 'mixed');
  const noHigh = getAtmosphere({ ...live, cloudCover: 50, cloudCoverLow: 0, cloudCoverMid: 0, cloudCoverHigh: undefined });
  assert.equal(noHigh.lowCloudCover, 0.5);
  assert.equal(noHigh.highCloudCover, 0.1);
});

test('convective conditions retain a lower cloud body even with high-only layer reports', () => {
  for (const [condition, weatherCode] of [['thunderstorm', 95], ['rain', 80], ['snow', 86]]) {
    const weather = { ...live, condition, weatherCode, cloudCover: 20, cloudCoverLow: 0, cloudCoverMid: 0, cloudCoverHigh: 100 };
    const cloud = getAtmosphere(weather);
    assert.ok(['cumulus', 'mixed'].includes(cloud.cloudProfile), `${condition} ${weatherCode}`);
    assert.equal(cloud.lowCloudCover, 0.55);
    assert.equal(cloud.cloudDepth, 1);
    const manual = getAtmosphere(weather, 'cirrus');
    assert.equal(manual.cloudProfile, 'cirrus');
    assert.equal(manual.lowCloudCover, 0);
    assert.equal(getAtmosphere(weather, 'stratocumulus').cloudDepth, 0.18);
  }
});

test('manual cloud profiles change the selected layers and geometry', () => {
  const base = getDebugWeather(live, settings({ clouds: 'cirrus' }));
  const cirrus = getAtmosphere(base, 'cirrus');
  const stratus = getAtmosphere(getDebugWeather(live, settings({ clouds: 'stratus' })), 'stratus');
  assert.equal(cirrus.cloudProfile, 'cirrus');
  assert.equal(cirrus.lowCloudCover, 0);
  assert.ok(cirrus.highCloudCover > 0);
  assert.equal(stratus.cloudProfile, 'stratus');
  assert.ok(stratus.lowCloudCover > 0);
  assert.equal(stratus.highCloudCover, 0);
  assert.notEqual(cirrus.cloudDepth, stratus.cloudDepth);
});

test('stratus variants and stratocumulus expose distinct shape parameters', () => {
  const profile = (name) => getAtmosphere(live, name);
  const uniform = profile('stratus');
  const fractus = profile('stratus-fractus');
  const waves = profile('stratus-undulatus');
  const thin = profile('stratus-translucidus');
  const stratocumulus = profile('stratocumulus');
  assert.ok(fractus.cloudRaggedness > uniform.cloudRaggedness);
  assert.ok(waves.cloudWaves > uniform.cloudWaves);
  assert.ok(thin.cloudOpticalDepth < uniform.cloudOpticalDepth);
  assert.ok(stratocumulus.cloudFlatness > 0);
  assert.ok(stratocumulus.cloudFlatness < uniform.cloudFlatness);
  assert.ok(stratocumulus.cloudDepth > 0);
  assert.ok(stratocumulus.cloudDepth < getAtmosphere({ ...live, condition: 'thunderstorm', weatherCode: 95, cloudCoverHigh: 0 }).cloudDepth);
});

test('full translucent and opaque stratus retain cover but differ in light transmission', () => {
  const weather = { ...live, cloudCover: 100 };
  const opaque = getAtmosphere(weather, 'stratus');
  const thin = getAtmosphere(weather, 'stratus-translucidus');
  assert.equal(thin.cloudCover, 1);
  assert.equal(thin.lowCloudCover, opaque.lowCloudCover);
  assert.ok(thin.cloudOpticalDepth < opaque.cloudOpticalDepth);
  assert.ok(thin.skyMute < opaque.skyMute);
  assert.ok(thin.sunVisibility > opaque.sunVisibility);
});

test('broken lower fair-weather deck selects stratocumulus while showers remain deep', () => {
  const weather = { ...live, cloudCover: 70, cloudCoverLow: 70, cloudCoverMid: 0, cloudCoverHigh: 0 };
  const fair = getAtmosphere(weather);
  const shower = getAtmosphere({ ...weather, condition: 'rain', weatherCode: 80 });
  assert.equal(fair.cloudProfile, 'stratocumulus');
  assert.equal(shower.cloudProfile, 'cumulus');
  assert.ok(shower.cloudDepth > fair.cloudDepth);
});

test('all manual profiles respect explicit zero coverage without changing live API data', () => {
  const profiles = ['cumulus', 'stratus', 'stratus-fractus', 'stratus-undulatus', 'stratus-translucidus', 'stratocumulus', 'cirrus', 'mixed'];
  const before = JSON.stringify(live);
  for (const clouds of profiles) {
    const manual = getDebugWeather(live, settings({ clouds, cloudCover: 0 }));
    const atmosphere = getAtmosphere(manual, clouds);
    assert.equal(atmosphere.cloudProfile, clouds);
    assert.equal(atmosphere.cloudCover, 0, clouds);
    assert.equal(atmosphere.lowCloudCover, 0, clouds);
    assert.equal(atmosphere.highCloudCover, 0, clouds);
    assert.equal(JSON.stringify(live), before, clouds);
    assert.equal(getDebugWeather(live, DEFAULT_DEBUG_SETTINGS), live, clouds);
  }
});

test('manual zero total overrides measured cloud layers without mutating the live reading', () => {
  const input = Object.freeze({ ...live, cloudCover: 100, cloudCoverLow: 100, cloudCoverHigh: 0 });
  const manual = getDebugWeather(input, settings({ cloudCover: 0 }));
  const atmosphere = getAtmosphere(manual);
  assert.equal(manual.cloudCover, 0);
  assert.equal(manual.cloudCoverLow, undefined);
  assert.equal(atmosphere.lowCloudCover, 0);
  assert.equal(atmosphere.highCloudCover, 0);
  assert.equal(input.cloudCoverLow, 100);
  assert.equal(input.cloudCover, 100);
});

test('manual cloud cover wins at the storm threshold and resetting restores the forecast fallback', () => {
  for (const weatherCode of [95, 80, 81, 82, 85, 86]) {
    const condition = weatherCode === 95 ? 'thunderstorm' : 'rain';
    const input = { ...live, condition, weatherCode, cloudCover: 0, cloudCoverLow: 0 };
    for (const cloudCover of [0, 5, 14, 15, 20, 100]) {
      const preview = getDebugWeather(input, settings({ cloudCover }));
      assert.equal(getAtmosphere(preview).lowCloudCover, cloudCover / 100);
      const storm = getDebugWeather(input, settings({ weather: 'thunderstorm', cloudCover }));
      assert.equal(getAtmosphere(storm).lowCloudCover, cloudCover / 100);
    }
    assert.equal(getAtmosphere(getDebugWeather(input, DEFAULT_DEBUG_SETTINGS)).lowCloudCover, 0.55);
  }
});

test('reset returns the exact unmodified live reading', () => {
  const manual = settings({ weather: 'rain', clouds: 'stratus', cloudCover: 20, windSpeed: 3 });
  assert.equal(isWeatherDebugActive(manual), true);
  assert.notEqual(getDebugWeather(live, manual), live);
  assert.equal(isWeatherDebugActive(DEFAULT_DEBUG_SETTINGS), false);
  assert.equal(getDebugWeather(live, DEFAULT_DEBUG_SETTINGS), live);
  assert.equal(live.cloudCoverLow, 40);
  assert.equal(live.windSpeed, 8);
});

test('a time-only preview is active and keeps the original live weather', () => {
  const timeOnly = settings({ time: 'midday' });
  assert.equal(isWeatherDebugActive(timeOnly), true);
  assert.equal(getDebugWeather(live, timeOnly), live);
  assert.equal(getDebugWeather(null, timeOnly), null);
});

test('weather presets keep the measured or manual temperature including zero', () => {
  const frost = { ...live, temperature: -1.5 };
  for (const weather of ['clear', 'partly-cloudy', 'overcast', 'fog', 'drizzle', 'rain', 'snow', 'thunderstorm']) {
    assert.equal(getDebugWeather(frost, settings({ weather })).temperature, -1.5);
    assert.equal(getDebugWeather(frost, settings({ weather, temperature: 0 })).temperature, 0);
  }
  assert.equal(getDebugWeather(live, settings({ temperature: -5 })).condition, live.condition);
  assert.equal(getDebugWeather(null, settings({ snowCover: 1 })), null);
  assert.equal(getDebugWeather(null, settings({ weather: 'clear' })).temperature,
    getDebugWeather(null, settings({ weather: 'snow' })).temperature);
});

test('time presets follow the selected date and coordinates across the seasons', () => {
  const sky = getSolarVisuals(new Date('2026-12-05T11:23:00Z'));
  assert.equal(getDebugTime(DEFAULT_DEBUG_SETTINGS, sky, {}), sky);
  for (const date of [null, '2026-03-20', '2026-06-21', '2026-09-22']) {
    const day = date ?? '2026-12-05';
    const presets = getTimePresets(day, sky.latitude, sky.longitude);
    for (const time of ['night', 'sunrise', 'morning', 'midday', 'afternoon', 'sunset', 'dusk']) {
      const preview = getDebugTime(settings({ time, date }), sky, presets);
      assert.equal(preview.period, time, day);
      assert.equal(preview.calendarDate, day);
      assert.equal(preview.date.toISOString().slice(0, 10), day);
    }
  }
  const polar = getTimePresets('2026-12-21', 89, 0);
  assert.ok(polar.night);
  assert.equal(polar.sunrise, undefined);
});

test('manual UTC dates and the forecast calendar stay independent of the browser zone', () => {
  const instant = new Date('2027-02-28T23:15:00Z');
  const sky = getSolarVisuals(instant, 50, 14, 3600);
  assert.equal(sky.calendarDate, '2027-03-01');
  assert.equal(sky.calendarMonth, 2);
  assert.equal(sky.localDay, Date.parse('2027-03-01') / 86_400_000);
  assert.equal(sky.localHour, 0.25);
  const date = '2027-02-28';
  const manual = getDebugTime(settings({ date, time: 'custom', hour: 23.25 }), sky, {});
  assert.equal(manual.date.toISOString(), instant.toISOString());
  assert.equal(manual.calendarMonth, 1);
  assert.equal(manual.localDay, sky.localDay - 1);
  assert.equal(manual.localHour, 23.25);
  assert.equal(getDebugTime(settings({ date }), sky, {}).calendarDate, date);
  const west = getSolarVisuals(new Date('2026-12-01T01:00:00Z'), 40, -74, -18000);
  assert.equal(west.calendarDate, '2026-11-30');
});

test('the preview clock starts at the selected instant and follows fractional steps across midnight', () => {
  const cycle = { origin: Date.parse('2026-12-31T23:57:00Z'), startSecond: 10.9, minutes: 60 };
  assert.equal(cycleInstant(cycle, 10.9).getTime(), cycle.origin);
  assert.equal(cycleInstant(cycle, 11).toISOString(), '2027-01-01T00:03:00.000Z');
  assert.equal(cycleInstant({ ...cycle, startSecond: 0 }, 0).getTime(), cycle.origin);
});
