'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useWeather } from '@/entities/weather';
import { getAtmosphere } from './canvas/atmosphere';
import {
  cycleInstant,
  DEFAULT_DEBUG_SETTINGS,
  getDebugTime,
  getDebugWeather,
  getTimePresets,
  isWeatherDebugActive,
  type WeatherDebugSettings,
} from './canvas/debug';
import type { StreetReading } from './canvas/metropolis/StreetActivity';
import { getCityTime, getSolarVisuals } from './canvas/solar';
import { blendColor } from './canvas/utils';
import { WeatherCanvas } from './canvas/WeatherCanvas';
import {
  createWeatherPerformance,
  type WeatherPerformanceSceneInputs,
  type WeatherPerformanceSceneState,
} from './canvas/weatherPerformance';
import { useTimeOfDay } from './useTimeOfDay';

const WeatherDebugPanel = process.env.NODE_ENV === 'development'
  ? dynamic(() => import('./WeatherDebugPanel'), { ssr: false })
  : null;

const PREVIEW_CLOCK_INTERVAL = 100;

export const AppCanvas = memo(function AppCanvas({ covered }: { covered: boolean }) {
  const { weather: liveWeather, location } = useWeather();
  const [reducedMotion, setReducedMotion] = useState<boolean | null>(null);

  const [debug, setDebug] = useState(DEFAULT_DEBUG_SETTINGS);
  const [cycleSeconds, setCycleSeconds] = useState(0);
  const [snowPercent, setSnowPercent] = useState(0);
  const [profiler] = useState(() => {
    return process.env.NODE_ENV === 'development' ? createWeatherPerformance() : null;
  });

  const elapsed = useRef(0);
  const nextClockUpdate = useRef(0);
  const lastReading = useRef<StreetReading | null>(null);
  const observer = useRef<((reading: StreetReading) => void) | null>(null);

  const displayStreet = useCallback((report: typeof observer.current) => {
    observer.current = report;
    // A paused city may have drawn its only frame before the lazy panel mounted.
    if (report && lastReading.current) {
      report(lastReading.current);
    }
  }, []);

  const weather = useMemo(() => {
    return process.env.NODE_ENV === 'development' ? getDebugWeather(liveWeather, debug) : liveWeather;
  }, [liveWeather, debug]);
  const cloudProfile = process.env.NODE_ENV === 'development' ? debug.clouds : 'auto';
  const visuals = useMemo(() => getAtmosphere(weather, cloudProfile), [weather, cloudProfile]);

  const coordinates = liveWeather ?? location;
  const liveTime = useTimeOfDay(
    coordinates?.latitude,
    coordinates?.longitude,
    liveWeather?.utcOffsetSeconds,
  );
  const { latitude, longitude } = liveTime;
  const date = debug.date ?? liveTime.calendarDate;
  const presets = useMemo(() => {
    if (process.env.NODE_ENV !== 'development') {
      return {};
    }
    return getTimePresets(date, latitude, longitude);
  }, [date, latitude, longitude]);

  const cycle = process.env.NODE_ENV === 'development' ? debug.cycle : null;
  const usesForecastTimezone = debug.time === 'live' && !debug.date;
  const offset = usesForecastTimezone ? liveWeather?.utcOffsetSeconds ?? 0 : 0;
  const sky = useMemo(() => {
    if (process.env.NODE_ENV !== 'development') {
      return liveTime;
    }
    if (!cycle) {
      return getDebugTime(debug, liveTime, presets);
    }
    return getSolarVisuals(cycleInstant(cycle, cycleSeconds), latitude, longitude, offset);
  }, [cycle, cycleSeconds, debug, latitude, liveTime, longitude, offset, presets]);
  const sunlightAt = useMemo(() => {
    if (!cycle) {
      return undefined;
    }
    return (second: number) => getCityTime(cycleInstant(cycle, second), latitude, longitude, offset);
  }, [cycle, latitude, longitude, offset]);

  const view = process.env.NODE_ENV === 'development' ? debug.city : DEFAULT_DEBUG_SETTINGS.city;
  const debugActive = process.env.NODE_ENV === 'development' && isWeatherDebugActive(debug);

  // A new forecast location or an explicit reset starts a fresh estimate.
  // Ordinary refreshes and changes to the preview keep snow cover and road wetness.
  const forecastSite = liveWeather ? `${liveWeather.latitude},${liveWeather.longitude}` : 'pending';
  const surfaceSource = `${forecastSite}/${debug.weatherReset}`;

  const { period, timeVisuals } = sky;
  const fallbackTop = blendColor(timeVisuals.zenithColor, timeVisuals.cloudTint, visuals.skyMute);
  const fallbackHorizon = blendColor(timeVisuals.horizonColor, timeVisuals.cloudTint, visuals.skyMute);
  const motionPreferenceKnown = reducedMotion !== null;
  const fallbackStyle = {
    bottom: 'var(--safe-area-bottom)',
    backgroundColor: 'var(--desktop-sky-color)',
    backgroundImage: motionPreferenceKnown ? `linear-gradient(${fallbackTop}, ${fallbackHorizon})` : undefined,
  };
  const performanceInputs: WeatherPerformanceSceneInputs | null = profiler ? {
    weather,
    clouds: {
      cloudProfile: visuals.cloudProfile,
      cloudCover: visuals.cloudCover,
      lowCloudCover: visuals.lowCloudCover,
      highCloudCover: visuals.highCloudCover,
    },
    settings: debug,
    solarLocation: { latitude, longitude, utcOffsetSeconds: offset },
    reducedMotion: reducedMotion ?? false,
  } : null;

  useEffect(() => () => profiler?.cancelRecording(), [profiler]);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (debugActive) {
      document.documentElement.setAttribute('data-sky-debug', 'true');
    } else {
      document.documentElement.removeAttribute('data-sky-debug');
    }
    return () => document.documentElement.removeAttribute('data-sky-debug');
  }, [debugActive]);

  useEffect(() => {
    document.documentElement.setAttribute('data-time', period);
  }, [period]);

  useEffect(() => {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--desktop-sky-color', fallbackTop);
    return () => {
      rootStyle.removeProperty('--desktop-sky-color');
    };
  }, [fallbackTop]);

  useEffect(() => {
    document.documentElement.setAttribute('data-weather', weather?.condition ?? 'unavailable');
  }, [weather?.condition]);

  function readPerformanceSceneState(): WeatherPerformanceSceneState {
    const street = lastReading.current?.frame;
    return {
      instant: sky.date.toISOString(),
      localDate: sky.calendarDate,
      simulationSeconds: elapsed.current,
      trafficSeconds: street?.trafficSeconds ?? null,
      snowCover: street?.snowCover ?? null,
      roadWetness: street?.roadWetness?.amount ?? null,
    };
  }

  function handleClock(time: number, reading: StreetReading) {
    elapsed.current = time;
    lastReading.current = reading;

    // Changing the preview sky can itself request a frame. Sample by wall time
    // so accelerated playback cannot drive a render loop through React.
    const now = performance.now();
    const cityIsRunning = !reducedMotion && view.speed > 0;
    if (cityIsRunning && now < nextClockUpdate.current) {
      return;
    }

    nextClockUpdate.current = now + PREVIEW_CLOCK_INTERVAL;
    observer.current?.(reading);

    if (cycle && reading.seconds !== cycleSeconds) {
      setCycleSeconds(reading.seconds);
    }
  }

  function handleDebugChange(next: WeatherDebugSettings) {
    if (next.city.restart !== debug.city.restart) {
      elapsed.current = 0;
      lastReading.current = null;
      nextClockUpdate.current = 0;
      setCycleSeconds(0);
    } else if (next.cycle && next.cycle !== debug.cycle) {
      setCycleSeconds(elapsed.current);
    }

    const changedTimeSelection = next.time !== debug.time
      || next.date !== debug.date
      || next.hour !== debug.hour;
    setDebug(changedTimeSelection ? { ...next, cycle: null } : next);
  }

  const performanceProbe = profiler && performanceInputs && {
    profiler,
    sceneInputs: performanceInputs,
    readSceneState: readPerformanceSceneState,
  };
  const debugClockObserver = WeatherDebugPanel ? handleClock : undefined;
  const debugSnowObserver = WeatherDebugPanel ? setSnowPercent : undefined;

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 top-0 -z-10"
        aria-hidden="true"
        style={fallbackStyle}
      >
        {motionPreferenceKnown && (
          <WeatherCanvas
            covered={covered}
            reducedMotion={reducedMotion}
            sky={sky}
            visuals={visuals}
            weather={weather}
            view={view}
            surfaceSource={surfaceSource}
            snowOverride={debug.snowCover}
            sunlightAt={sunlightAt}
            onSeconds={debugClockObserver}
            onSnowPercent={debugSnowObserver}
            performanceProbe={performanceProbe}
          />
        )}
      </div>
      {WeatherDebugPanel && profiler && (
        <WeatherDebugPanel
          profiler={profiler}
          settings={debug}
          displayStreet={displayStreet}
          getElapsed={() => elapsed.current}
          onChange={handleDebugChange}
          weather={weather}
          reducedMotion={!!reducedMotion}
          date={date}
          presets={presets}
          instant={sky.date}
          snowPercent={snowPercent}
        />
      )}
    </>
  );
});
