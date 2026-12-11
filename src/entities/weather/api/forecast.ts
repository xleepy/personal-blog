import { isRecord } from '@/shared/lib/is-record';
import type { WeatherCondition, WeatherCoordinates, WeatherData } from '../model/types';

const FORECAST_TIMEOUT_MS = 10_000;
const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_CURRENT_FIELDS = [
  'temperature_2m',
  'weather_code',
  'relative_humidity_2m',
  'wind_speed_10m',
  'cloud_cover',
  'precipitation',
  'wind_direction_10m',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
].join(',');

const SECONDS_PER_HOUR = 3600;
const DEFAULT_INTERVAL_SECONDS = 900;
const WEATHER_CONDITION_BY_CODE: Partial<Record<number, WeatherCondition>> = {
  0: 'clear',
  1: 'partly-cloudy',
  2: 'partly-cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'fog',

  51: 'drizzle',
  53: 'drizzle',
  55: 'drizzle',
  56: 'drizzle',
  57: 'drizzle',

  61: 'rain',
  63: 'rain',
  65: 'rain',
  66: 'rain',
  67: 'rain',
  80: 'rain',
  81: 'rain',
  82: 'rain',

  71: 'snow',
  73: 'snow',
  75: 'snow',
  77: 'snow',
  85: 'snow',
  86: 'snow',

  95: 'thunderstorm',
  96: 'thunderstorm',
  97: 'thunderstorm',
  99: 'thunderstorm',
};

function mapWeatherCode(code: number): WeatherCondition {
  const condition = WEATHER_CONDITION_BY_CODE[code];
  if (!condition) {
    throw new Error('Unknown weather code');
  }

  return condition;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readCloudCover(value: unknown): number | undefined {
  return isFiniteNumber(value) ? Math.min(100, Math.max(0, value)) : undefined;
}

function readPrecipitationRate(amount: unknown, interval: unknown): number | undefined {
  if (!isFiniteNumber(amount)) {
    return undefined;
  }
  if (amount <= 0) {
    return 0;
  }

  const intervalSeconds = isFiniteNumber(interval) && interval > 0 ? interval : DEFAULT_INTERVAL_SECONDS;
  const rate = amount * (SECONDS_PER_HOUR / intervalSeconds);
  return Number.isFinite(rate) ? rate : undefined;
}

function readForecast(payload: unknown, { latitude, longitude }: WeatherCoordinates): WeatherData {
  if (!isRecord(payload) || !isRecord(payload.current)) {
    throw new Error('Invalid weather response');
  }

  const { current, utc_offset_seconds: utcOffsetSeconds } = payload;
  const {
    weather_code: weatherCode,
    temperature_2m: temperature,
    relative_humidity_2m: humidity,
    wind_speed_10m: windSpeed,
    wind_direction_10m: windDirection,
  } = current;
  const hasValidMeasurements = isFiniteNumber(weatherCode)
    && isFiniteNumber(temperature)
    && isFiniteNumber(humidity) && humidity >= 0 && humidity <= 100
    && isFiniteNumber(windSpeed) && windSpeed >= 0;
  if (!hasValidMeasurements) {
    throw new Error('Invalid weather response');
  }

  const condition = mapWeatherCode(weatherCode);
  const hasValidOffset = isFiniteNumber(utcOffsetSeconds) && Number.isInteger(utcOffsetSeconds)
    && Math.abs(utcOffsetSeconds) <= 14 * SECONDS_PER_HOUR;

  return {
    condition,
    temperature,
    utcOffsetSeconds: hasValidOffset ? utcOffsetSeconds : undefined,
    humidity,
    windSpeed,
    weatherCode,
    cloudCover: readCloudCover(current.cloud_cover),
    cloudCoverLow: readCloudCover(current.cloud_cover_low),
    cloudCoverMid: readCloudCover(current.cloud_cover_mid),
    cloudCoverHigh: readCloudCover(current.cloud_cover_high),
    precipitation: readPrecipitationRate(current.precipitation, current.interval),
    windDirection: isFiniteNumber(windDirection) ? ((windDirection % 360) + 360) % 360 : undefined,
    latitude,
    longitude,
  };
}

export async function fetchWeather(coordinates: WeatherCoordinates, signal: AbortSignal): Promise<WeatherData> {
  const { latitude, longitude } = coordinates;
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) {
    abort();
  }

  const timeout = window.setTimeout(abort, FORECAST_TIMEOUT_MS);

  try {
    const url = `${OPEN_METEO_FORECAST_URL}?latitude=${latitude}&longitude=${longitude}`
      + `&timezone=auto&current=${OPEN_METEO_CURRENT_FIELDS}`;
    const response = await fetch(url, { signal: request.signal });

    if (!response.ok) {
      throw new Error('Weather fetch failed');
    }

    const payload: unknown = await response.json();
    return readForecast(payload, coordinates);
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
