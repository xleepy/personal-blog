'use client';

import { createContext, useContext, useEffect, useState } from 'react';

import { fetchWeather } from '../api/forecast';
import { observeLocationAccess, requestDeviceLocation } from './geolocation';
import { WEATHER_FALLBACK_LOCATION } from './location';
import type { WeatherCoordinates, WeatherData, WeatherState } from './types';

const REFRESH_INTERVAL = 15 * 60 * 1000;

const INITIAL_STATE: WeatherState = {
  weather: null,
  location: null,
  status: 'loading',
  source: null,
  updatedAt: null,
};

export const WeatherContext = createContext<WeatherState | null>(null);

async function loadForecastForLocation(
  location: WeatherCoordinates | null,
  signal: AbortSignal,
): Promise<{ weather: WeatherData; source: NonNullable<WeatherState['source']> }> {
  const coordinates = location ?? WEATHER_FALLBACK_LOCATION;
  const source = location ? 'location' : 'prague';
  try {
    const weather = await fetchWeather(coordinates, signal);
    return { weather, source };
  } catch (error) {
    if (signal.aborted || !location) {
      throw error;
    }
  }

  const weather = await fetchWeather(WEATHER_FALLBACK_LOCATION, signal);
  return { weather, source: 'prague' };
}

export function useWeatherState(): WeatherState {
  const [state, setState] = useState<WeatherState>(INITIAL_STATE);

  useEffect(() => {
    let currentState = INITIAL_STATE;
    let locationAllowed: boolean | undefined;
    let controller: AbortController | undefined;
    let timer: number | undefined;
    let fetching = false;

    function publish(next: WeatherState) {
      currentState = next;
      setState(next);
    }

    function publishLoading(location = currentState.location) {
      const status = currentState.weather ? 'refreshing' : 'loading';
      publish({ ...currentState, status, location });
    }

    function refreshIfStale() {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const { status, updatedAt } = currentState;
      if (status === 'loading' || status === 'refreshing') {
        return;
      }
      if (timer === undefined || updatedAt === null || Date.now() - updatedAt >= REFRESH_INTERVAL) {
        refresh();
      }
    }

    function scheduleRefresh() {
      // The timer already measured the interval, even if the system clock moved back.
      const scheduled = window.setTimeout(() => {
        if (timer === scheduled) {
          timer = undefined;
          refreshIfStale();
        }
      }, REFRESH_INTERVAL);
      timer = scheduled;
    }

    function onLocationAccess(allowed: boolean) {
      if (locationAllowed === allowed) {
        return;
      }
      locationAllowed = allowed;
      if (!allowed) {
        // A forecast also contains coordinates. Never retain it as stale after revocation.
        if (fetching && !currentState.location) {
          // A timeout already started the Prague request while permission was pending.
          publish(INITIAL_STATE);
          return;
        }
        if (currentState.source === 'prague' && currentState.status === 'ready') {
          controller?.abort();
          publish({ ...currentState, location: null });
          return;
        }
        currentState = INITIAL_STATE;
      }
      refresh();
    }

    function refresh() {
      window.clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      fetching = false;
      publishLoading();

      async function loadForecast(location: WeatherCoordinates | null) {
        fetching = true;
        let result;
        try {
          result = await loadForecastForLocation(location, signal);
        } catch {
          // A failed refresh keeps the previous observation until the next attempt.
        }
        if (signal.aborted) {
          return;
        }
        fetching = false;
        if (currentState.location !== location) {
          // Permission arrived while Prague was loading. Discard either outcome.
          publishLoading();
          void loadForecast(currentState.location);
          return;
        }

        if (result) {
          publish({ ...currentState, ...result, status: 'ready', updatedAt: Date.now() });
        } else {
          publish({ ...currentState, status: currentState.weather ? 'stale' : 'unavailable' });
        }
        scheduleRefresh();
      }

      function onLocation(location: WeatherCoordinates | null) {
        if (!locationAllowed) {
          return;
        }
        window.clearTimeout(timer);
        publishLoading(location);
        if (!fetching) {
          void loadForecast(location);
        }
      }

      if (!locationAllowed) {
        void loadForecast(null);
        return;
      }
      requestDeviceLocation(signal, { onLocation, onDenied: () => onLocationAccess(false) });
    }

    const unsubscribe = observeLocationAccess(onLocationAccess);
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);

    return () => {
      unsubscribe();
      controller?.abort();
      window.clearTimeout(timer);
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
