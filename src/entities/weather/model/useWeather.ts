'use client';

import { createContext, useContext, useEffect, useState } from 'react';

import { fetchWeather } from '../api/forecast';
import { WEATHER_FALLBACK_LOCATION } from './location';
import type { WeatherData, WeatherState } from './types';

const REFRESH_INTERVAL = 15 * 60 * 1000;
const LOCATION_TIMEOUT_MS = 10_000;

const INITIAL_STATE: WeatherState = {
  weather: null,
  location: null,
  status: 'loading',
  source: null,
  updatedAt: null,
};

export const WeatherContext = createContext<WeatherState | null>(null);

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
    }, LOCATION_TIMEOUT_MS);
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
        { timeout: LOCATION_TIMEOUT_MS, maximumAge: REFRESH_INTERVAL },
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
        const coordinates = forecastLocation ?? WEATHER_FALLBACK_LOCATION;
        let source: WeatherState['source'] = forecastLocation ? 'location' : 'prague';
        let weather: WeatherData;

        try {
          weather = await fetchWeather(coordinates, signal);
        } catch {
          if (signal.aborted) {
            return;
          }

          if (source === 'prague') {
            throw new Error('Weather unavailable');
          }

          weather = await fetchWeather(WEATHER_FALLBACK_LOCATION, signal);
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
