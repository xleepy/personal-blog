import { WEATHER_FALLBACK_LOCATION, type WeatherCondition, type WeatherData } from '@/entities/weather';
import type { CloudProfile, TimeOfDay } from './types';
import type { CityView } from './Metropolis';
import type { AtmosphericWeather } from './atmosphere';
import { getSolarPosition, getSolarVisuals, solarPeriod } from './solar';

export type WeatherDebugSettings = {
  city: CityView;
  cycle: { origin: number; startSecond: number; minutes: number } | null;
  weather: 'live' | WeatherCondition | 'unavailable';
  time: 'live' | TimeOfDay | 'custom';
  hour: number;
  date: string | null;
  temperature: number | null;
  snowCover: number | null;
  weatherReset: number;
  clouds: 'auto' | CloudProfile;
  cloudCover: number | null;
  precipitation: number | null;
  windSpeed: number | null;
  windDirection: number | null;
};

export const SOCIAL_DEMO_SEED = 4470;

export const DEFAULT_DEBUG_SETTINGS: WeatherDebugSettings = {
  city: {
    zoom: 1,
    focus: 'stop',
    speed: 1,
    seed: 42,
    restart: 0,
    steps: 0,
  },
  cycle: null,

  weather: 'live',
  time: 'live',
  hour: 11,
  date: null,

  clouds: 'auto',
  temperature: null,
  snowCover: null,
  weatherReset: 0,
  cloudCover: null,
  precipitation: null,
  windSpeed: null,
  windDirection: null,
};

const PRESETS: Record<WeatherCondition, { code: number; cover: number; rain: number; wind: number }> = {
  clear: { code: 0, cover: 0, rain: 0, wind: 5 },
  'partly-cloudy': { code: 2, cover: 45, rain: 0, wind: 12 },
  overcast: { code: 3, cover: 100, rain: 0, wind: 15 },
  fog: { code: 45, cover: 100, rain: 0, wind: 0 },
  drizzle: { code: 53, cover: 95, rain: 0.2, wind: 8 },
  rain: { code: 63, cover: 100, rain: 2, wind: 20 },
  snow: { code: 73, cover: 100, rain: 0.6, wind: 8 },
  thunderstorm: { code: 95, cover: 100, rain: 6, wind: 40 },
};

function hasWeatherOverride(settings: WeatherDebugSettings) {
  const overridesPreset = settings.weather !== 'live' || settings.clouds !== 'auto';
  if (overridesPreset) {
    return true;
  }

  return settings.temperature !== null
    || settings.cloudCover !== null
    || settings.precipitation !== null
    || settings.windSpeed !== null
    || settings.windDirection !== null;
}

export function isWeatherDebugActive(settings: WeatherDebugSettings) {
  const hasClockOverride = settings.cycle !== null
    || settings.time !== 'live'
    || settings.date !== null;
  return hasClockOverride || settings.snowCover !== null || hasWeatherOverride(settings);
}

function previewCloudCover(profile: CloudProfile) {
  if (profile === 'stratocumulus') {
    return 70;
  }
  const solidStratus = profile.startsWith('stratus') && profile !== 'stratus-fractus';
  return solidStratus ? 100 : 45;
}

function previewForecast(live: WeatherData | null, weather: 'live' | WeatherCondition): WeatherData {
  if (weather === 'live' && live) {
    return live;
  }
  const condition = weather === 'live' ? 'clear' : weather;
  const preset = PRESETS[condition];

  return {
    condition,
    weatherCode: preset.code,
    temperature: live?.temperature ?? 0,
    humidity: condition === 'fog' ? 100 : 65,
    cloudCover: preset.cover,
    precipitation: preset.rain,
    windSpeed: preset.wind,
    windDirection: 270,
    latitude: live?.latitude ?? WEATHER_FALLBACK_LOCATION.latitude,
    longitude: live?.longitude ?? WEATHER_FALLBACK_LOCATION.longitude,
  };
}

export function getDebugWeather(live: WeatherData | null, settings: WeatherDebugSettings): AtmosphericWeather | null {
  if (settings.weather === 'unavailable') {
    return null;
  }
  if (!hasWeatherOverride(settings)) {
    return live;
  }

  const base = previewForecast(live, settings.weather);
  const defaultCover = settings.clouds === 'auto'
    ? base.cloudCover
    : Math.max(base.cloudCover ?? 0, previewCloudCover(settings.clouds));
  const replacesLayers = settings.cloudCover !== null;

  return {
    ...base,
    temperature: settings.temperature ?? base.temperature,
    cloudCover: settings.cloudCover ?? defaultCover,
    manualCloudCover: replacesLayers,
    // A manual total replaces the observed layers, so the coverage slider has a predictable effect.
    cloudCoverLow: replacesLayers ? undefined : base.cloudCoverLow,
    cloudCoverMid: replacesLayers ? undefined : base.cloudCoverMid,
    cloudCoverHigh: replacesLayers ? undefined : base.cloudCoverHigh,
    precipitation: settings.precipitation ?? base.precipitation,
    windSpeed: settings.windSpeed ?? base.windSpeed,
    windDirection: settings.windDirection ?? base.windDirection,
  };
}

export type TimePresets = Partial<Record<TimeOfDay, Date>>;

export function isNamedTimePreset(time: WeatherDebugSettings['time']): time is TimeOfDay {
  return time !== 'live' && time !== 'custom';
}

// Use the same solar boundaries as the renderer. Some dates at high latitudes
// have no sunrise, sunset or night, so only offer periods that actually occur.
export function getTimePresets(date: string, latitude: number, longitude: number): TimePresets {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const presets: TimePresets = {};
  const bestDistance: Partial<Record<TimeOfDay, number>> = {};

  for (let minute = 0; minute < 1440; minute += 5) {
    const instant = new Date(midnight + minute * 60_000);
    const sun = getSolarPosition(instant, latitude, longitude);
    const period = solarPeriod(sun);
    const distance = {
      night: Math.min(sun.solarHour, 24 - sun.solarHour),
      sunrise: Math.abs(sun.elevation + 1),
      morning: Math.abs(sun.solarHour - 8.5),
      midday: Math.abs(sun.solarHour - 12),
      afternoon: Math.abs(sun.solarHour - 15.5),
      sunset: Math.abs(sun.elevation - 1),
      dusk: Math.abs(sun.elevation + 6),
    }[period];
    if (distance >= (bestDistance[period] ?? Infinity)) {
      continue;
    }
    bestDistance[period] = distance;
    presets[period] = instant;
  }

  return presets;
}

export function getDebugTime(settings: WeatherDebugSettings, live: ReturnType<typeof getSolarVisuals>, presets: TimePresets) {
  if (settings.time === 'live' && settings.date === null) {
    return live;
  }

  if (isNamedTimePreset(settings.time)) {
    const preset = presets[settings.time];
    if (preset) {
      return getSolarVisuals(preset, live.latitude, live.longitude);
    }
  }

  const date = settings.date ?? live.calendarDate;
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const currentTime = live.date.getTime() % 86_400_000;
  const time = settings.time === 'custom' ? settings.hour * 3_600_000 : currentTime;
  const instant = new Date(midnight + time);
  return getSolarVisuals(instant, live.latitude, live.longitude);
}

// Both the renderer and the fixed simulation ticks use the same starting instant.
export function cycleInstant(cycle: NonNullable<WeatherDebugSettings['cycle']>, seconds: number) {
  const elapsed = Math.max(0, seconds - cycle.startSecond);
  return new Date(cycle.origin + elapsed * cycle.minutes * 60_000);
}
