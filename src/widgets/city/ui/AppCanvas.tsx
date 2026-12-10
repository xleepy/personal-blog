'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useThree } from '@react-three/fiber';
import { useWeather } from '@/entities/weather';
import { useTimeOfDay } from './useTimeOfDay';
import {
  Lightning,
  Rain,
  SceneBackground,
  Sky,
  Snow,
} from './canvas';
import { getAtmosphere } from './canvas/atmosphere';
import { cycleInstant, DEFAULT_DEBUG_SETTINGS, getDebugTime, getDebugWeather, getTimePresets, isWeatherDebugActive, type WeatherDebugSettings } from './canvas/debug';
import { getCityTime, getSolarVisuals } from './canvas/solar';
import type { StreetReading } from './canvas/metropolis/StreetActivity';
import { Metropolis } from './canvas/Metropolis';
import { blendColor } from './canvas/utils';
import { WeatherCanvas } from './canvas/WeatherCanvas';

const WeatherDebugPanel = process.env.NODE_ENV === 'development'
  ? dynamic(() => import('./WeatherDebugPanel'), { ssr: false })
  : null;

const SKY_FRAME_INTERVAL = 1000 / 24;
const PREVIEW_CLOCK_INTERVAL = 100;

function SkyFrameBudget({ reducedMotion }: { reducedMotion: boolean }) {
  const invalidate = useThree((state) => state.invalidate);

  // The interval is stopped in reduced motion. Draw once after new scene props commit.
  useEffect(() => {
    if (reducedMotion) {
      invalidate();
    }
  });

  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearInterval(timer);
      if (document.hidden) {
        return;
      }
      invalidate();
      if (!reducedMotion) {
        timer = window.setInterval(() => invalidate(), SKY_FRAME_INTERVAL);
      }
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.clearInterval(timer);
    };
  }, [invalidate, reducedMotion]);

  return null;
}

export const AppCanvas = () => {
  const { weather: liveWeather, location } = useWeather();
  const [debug, setDebug] = useState(DEFAULT_DEBUG_SETTINGS);
  const [cycleSeconds, setCycleSeconds] = useState(0);
  const lastReading = useRef<StreetReading | null>(null);
  const observer = useRef<((reading: StreetReading) => void) | null>(null);
  const cityTiltRef = useRef(0);
  const displayStreet = useCallback((report: typeof observer.current) => {
    observer.current = report;
    // A paused city may have drawn its only frame before the lazy panel mounted.
    if (report && lastReading.current) {
      report(lastReading.current);
    }
  }, []);
  const elapsed = useRef(0);
  const nextClockUpdate = useRef(0);
  const [snowPercent, setSnowPercent] = useState(0);
  const [reducedMotion, setReducedMotion] = useState<boolean | null>(null);
  const weather = process.env.NODE_ENV === 'development' ? getDebugWeather(liveWeather, debug) : liveWeather;
  const visuals = getAtmosphere(weather, process.env.NODE_ENV === 'development' ? debug.clouds : 'auto');
  const coordinates = liveWeather ?? location;
  const liveTime = useTimeOfDay(coordinates?.latitude, coordinates?.longitude, liveWeather?.utcOffsetSeconds);
  const date = debug.date ?? liveTime.calendarDate;
  const { latitude, longitude } = liveTime;
  const presets = useMemo(() => process.env.NODE_ENV === 'development'
    ? getTimePresets(date, latitude, longitude) : {}, [date, latitude, longitude]);
  const cycle = process.env.NODE_ENV === 'development' ? debug.cycle : null;
  const offset = debug.time === 'live' && !debug.date ? liveWeather?.utcOffsetSeconds ?? 0 : 0;
  const sky = useMemo(() => {
    if (process.env.NODE_ENV !== 'development') {
      return liveTime;
    }
    if (!cycle) {
      return getDebugTime(debug, liveTime, presets);
    }
    return getSolarVisuals(cycleInstant(cycle, cycleSeconds), latitude, longitude, offset);
  }, [cycle, debug, latitude, liveTime, longitude, offset, presets, cycleSeconds]);
  const sunlightAt = useMemo(() => {
    if (!cycle) {
      return undefined;
    }
    return (second: number) => getCityTime(cycleInstant(cycle, second), latitude, longitude, offset);
  }, [cycle, latitude, longitude, offset]);
  const view = process.env.NODE_ENV === 'development' ? debug.city : DEFAULT_DEBUG_SETTINGS.city;
  // A new forecast location or an explicit reset starts a fresh estimate.
  // Ordinary refreshes and changes to the preview keep snow cover and road wetness.
  const forecastSite = liveWeather ? `${liveWeather.latitude},${liveWeather.longitude}` : 'pending';
  const surfaceSource = `${forecastSite}/${debug.weatherReset}`;
  const { period, timeVisuals } = sky;
  const debugActive = process.env.NODE_ENV === 'development' && isWeatherDebugActive(debug);
  const fallbackTop = blendColor(timeVisuals.zenithColor, timeVisuals.cloudTint, visuals.skyMute);
  const fallbackHorizon = blendColor(timeVisuals.horizonColor, timeVisuals.cloudTint, visuals.skyMute);
  const isSnowing = visuals.precipitation === 'snow';
  const fallbackStyle = {
    bottom: 'var(--safe-area-bottom)',
    backgroundColor: 'var(--desktop-sky-color)',
    backgroundImage: (reducedMotion !== null && `linear-gradient(${fallbackTop}, ${fallbackHorizon})`) || undefined,
  };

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

  function handleClock(time: number, reading: StreetReading) {
    elapsed.current = time;
    // Changing the preview sky can itself request a frame. Sample by wall time
    // so accelerated playback cannot drive a render loop through React.
    const now = performance.now();
    if (!reducedMotion && view.speed > 0 && now < nextClockUpdate.current) {
      return;
    }
    nextClockUpdate.current = now + PREVIEW_CLOCK_INTERVAL;
    lastReading.current = reading;
    observer.current?.(reading);
    const display = reading.seconds;
    if (cycle && display !== cycleSeconds) {
      setCycleSeconds(display);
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
    const changedTime = next.time !== debug.time || next.date !== debug.date || next.hour !== debug.hour;
    setDebug(changedTime ? { ...next, cycle: null } : next);
  }

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 top-0 -z-10"
        aria-hidden="true"
        style={fallbackStyle}
      >
        {reducedMotion !== null && (
          <WeatherCanvas>
            <SkyFrameBudget reducedMotion={reducedMotion} />
            <SceneBackground timeVisuals={timeVisuals} visuals={visuals} />
            <Sky
              windSpeed={weather?.windSpeed}
              windDirection={weather?.windDirection}
              visuals={visuals}
              sky={sky}
              reducedMotion={reducedMotion}
              cityTiltRef={cityTiltRef}
            />
            <Metropolis
              sky={sky}
              visuals={visuals}
              weather={weather}
              reducedMotion={reducedMotion}
              view={view}
              cityTiltRef={cityTiltRef}
              surfaceSource={surfaceSource}
              snowOverride={debug.snowCover}
              sunlightAt={sunlightAt}
              onSeconds={(WeatherDebugPanel || undefined) && handleClock}
              onSnowPercent={(WeatherDebugPanel || undefined) && setSnowPercent}
            />
            {isSnowing && (
              <Snow
                intensity={visuals.rainIntensity}
                windSpeed={weather?.windSpeed}
                windDirection={weather?.windDirection}
                reducedMotion={reducedMotion}
                zoom={view.zoom}
              />
            )}
            {!isSnowing && (
              <Rain
                rate={visuals.rainRate}
                windSpeed={weather?.windSpeed}
                windDirection={weather?.windDirection}
                reducedMotion={reducedMotion}
                zoom={view.zoom}
              />
            )}
            <Lightning active={!reducedMotion && weather?.condition === 'thunderstorm'} />
          </WeatherCanvas>
        )}
      </div>
      {WeatherDebugPanel && (
        <WeatherDebugPanel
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
};
