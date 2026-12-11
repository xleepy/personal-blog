'use client';

import { createContext, useContext, useEffect, useState } from 'react';

export type WeatherCondition =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunderstorm';

export type WeatherData = {
  condition: WeatherCondition;
  temperature: number;
  utcOffsetSeconds?: number;
  humidity: number;
  windSpeed: number;
  weatherCode: number;
  cloudCover?: number;
  cloudCoverLow?: number;
  cloudCoverMid?: number;
  cloudCoverHigh?: number;
  precipitation?: number; // mm/hour equivalent
  windDirection?: number;
  latitude: number;
  longitude: number;
};

export type WeatherState = {
  weather: WeatherData | null;
  location: { latitude: number; longitude: number } | null;
  status: 'loading' | 'ready' | 'refreshing' | 'stale' | 'unavailable';
  source: 'location' | 'prague' | null;
  updatedAt: number | null;
};

const PRAGUE = { latitude: 50.0755, longitude: 14.4378 };
const REFRESH_INTERVAL = 15 * 60 * 1000;
const REQUEST_TIMEOUT = 10_000;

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

const INITIAL_STATE: WeatherState = {
  weather: null,
  location: null,
  status: 'loading',
  source: null,
  updatedAt: null,
};

export const WeatherContext = createContext<WeatherState | null>(null);

function mapWeatherCode(code: number): WeatherCondition {
  const condition = WEATHER_CONDITION_BY_CODE[code];
  if (!condition) {
    throw new Error('Unknown weather code');
  }

  return condition;
}

function readCloudCover(value: number): number | undefined {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined;
}

async function fetchWeather(latitude: number, longitude: number, signal: AbortSignal): Promise<WeatherData> {
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) {
    abort();
  }

  const timeout = window.setTimeout(abort, REQUEST_TIMEOUT);

  try {
    const url = `${OPEN_METEO_FORECAST_URL}?latitude=${latitude}&longitude=${longitude}`
      + `&timezone=auto&current=${OPEN_METEO_CURRENT_FIELDS}`;
    const response = await fetch(url, { signal: request.signal });

    if (!response.ok) {
      throw new Error('Weather fetch failed');
    }

    const { current, utc_offset_seconds: utcOffsetSeconds } = await response.json();
    const hasRequiredMeasurements = Boolean(current) && [
      current.weather_code,
      current.temperature_2m,
      current.relative_humidity_2m,
      current.wind_speed_10m,
    ].every(Number.isFinite);

    if (!hasRequiredMeasurements) {
      throw new Error('Invalid weather response');
    }

    const condition = mapWeatherCode(current.weather_code);
    const hasValidOffset = Number.isInteger(utcOffsetSeconds)
      && Math.abs(utcOffsetSeconds) <= 14 * SECONDS_PER_HOUR;

    const hasValidInterval = Number.isFinite(current.interval) && current.interval > 0;
    const intervalSeconds = hasValidInterval ? current.interval : DEFAULT_INTERVAL_SECONDS;

    const precipitation = Number.isFinite(current.precipitation)
      ? Math.max(0, current.precipitation) * SECONDS_PER_HOUR / intervalSeconds
      : undefined;

    const windDirection = Number.isFinite(current.wind_direction_10m)
      ? ((current.wind_direction_10m % 360) + 360) % 360
      : undefined;

    return {
      condition,
      temperature: current.temperature_2m,
      utcOffsetSeconds: hasValidOffset ? utcOffsetSeconds : undefined,
      humidity: current.relative_humidity_2m,
      windSpeed: current.wind_speed_10m,
      weatherCode: current.weather_code,
      cloudCover: readCloudCover(current.cloud_cover),
      cloudCoverLow: readCloudCover(current.cloud_cover_low),
      cloudCoverMid: readCloudCover(current.cloud_cover_mid),
      cloudCoverHigh: readCloudCover(current.cloud_cover_high),
      precipitation,
      windDirection,
      latitude,
      longitude,
    };
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

function getPosition(
  signal: AbortSignal,
  onLatePosition: (position: GeolocationPosition) => void,
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'));
      return;
    }

    if (signal.aborted) {
      reject(new DOMException('Location request cancelled', 'AbortError'));
      return;
    }

    let settled = false;
    let timedOut = false;

    const settle = (complete: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      complete();
    };

    const abort = () => {
      settle(() => reject(new DOMException('Location request cancelled', 'AbortError')));
    };

    // The native timeout can exclude time spent waiting for permission.
    const timeout = window.setTimeout(() => {
      timedOut = true;
      settle(() => reject(new Error('Location request timed out')));
    }, REQUEST_TIMEOUT);
    signal.addEventListener('abort', abort, { once: true });

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const canUseLatePosition = timedOut && !signal.aborted;
          if (canUseLatePosition) {
            onLatePosition(position);
            return;
          }
          settle(() => resolve(position));
        },
        (error) => settle(() => reject(error)),
        { timeout: REQUEST_TIMEOUT, maximumAge: REFRESH_INTERVAL },
      );
    } catch (error) {
      settle(() => reject(error));
    }
  });
}

export function useWeatherState(): WeatherState {
  const [state, setState] = useState<WeatherState>(INITIAL_STATE);

  useEffect(() => {
    let cancelled = false;
    let requestInProgress = false;
    let controller: AbortController | null = null;
    let currentState = INITIAL_STATE;

    function publish(next: WeatherState) {
      if (cancelled) {
        return;
      }

      currentState = next;
      setState(next);
    }

    function rememberPosition({ coords }: GeolocationPosition) {
      if (cancelled || currentState.location) {
        return false;
      }

      // Round to the surrounding area before storing or sending device coordinates.
      const latitude = Number(coords.latitude.toFixed(2));
      const longitude = Number(coords.longitude.toFixed(2));
      publish({ ...currentState, location: { latitude, longitude } });
      return true;
    }

    async function load() {
      if (requestInProgress || cancelled) {
        return;
      }

      requestInProgress = true;
      controller = new AbortController();
      const { signal } = controller;

      let forecastLocation = currentState.location;

      // A late permission grant makes an in-flight Prague forecast obsolete.
      const forecastMatchesCurrentLocation = () => forecastLocation === currentState.location;
      publish({ ...currentState, status: currentState.weather ? 'refreshing' : 'loading' });

      try {
        if (!currentState.location) {
          try {
            const position = await getPosition(signal, (latePosition) => {
              const locationWasSaved = rememberPosition(latePosition);
              if (locationWasSaved && !requestInProgress) {
                void load();
              }
            });
            rememberPosition(position);
          } catch {
            if (signal.aborted) {
              return;
            }
          }
        }

        forecastLocation = currentState.location;
        const coordinates = forecastLocation ?? PRAGUE;
        let source: WeatherState['source'] = forecastLocation ? 'location' : 'prague';
        let weather: WeatherData;

        try {
          weather = await fetchWeather(coordinates.latitude, coordinates.longitude, signal);
        } catch {
          if (signal.aborted) {
            return;
          }

          if (source === 'prague') {
            throw new Error('Weather unavailable');
          }

          weather = await fetchWeather(PRAGUE.latitude, PRAGUE.longitude, signal);
          source = 'prague';
        }

        if (forecastMatchesCurrentLocation()) {
          publish({ ...currentState, weather, status: 'ready', source, updatedAt: Date.now() });
        }
      } catch {
        const shouldPublishFailure = !signal.aborted && forecastMatchesCurrentLocation();
        if (shouldPublishFailure) {
          publish({ ...currentState, status: currentState.weather ? 'stale' : 'unavailable' });
        }
      } finally {
        requestInProgress = false;

        const needsLocationForecast = forecastLocation === null
          && currentState.location !== null
          && !signal.aborted;
        if (needsLocationForecast) {
          void load();
        }
      }
    }

    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }

      const { updatedAt } = currentState;
      const forecastIsStale = updatedAt === null || Date.now() - updatedAt >= REFRESH_INTERVAL;
      if (forecastIsStale) {
        void load();
      }
    };

    void load();

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load();
      }
    }, REFRESH_INTERVAL);

    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);

    return () => {
      cancelled = true;
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, []);

  return state;
}

export function useWeather(): WeatherState {
  const state = useContext(WeatherContext);

  if (!state) {
    throw new Error('useWeather must be used within WeatherProvider');
  }

  return state;
}
