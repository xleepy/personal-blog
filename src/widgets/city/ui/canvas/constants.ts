import type { WeatherCondition } from '@/entities/weather';
import type { Precipitation } from './types';

type WeatherPreset = {
  rainIntensity: number;
  precipitation: Precipitation;
  fogNear: number;
  fogFar: number;
};

export const WEATHER_VISUALS: Record<WeatherCondition, WeatherPreset> = {
  clear: {
    rainIntensity: 0,
    precipitation: 'none',
    fogNear: 28,
    fogFar: 90,
  },
  'partly-cloudy': {
    rainIntensity: 0,
    precipitation: 'none',
    fogNear: 22,
    fogFar: 75,
  },
  overcast: {
    rainIntensity: 0,
    precipitation: 'none',
    fogNear: 10,
    fogFar: 42,
  },
  fog: {
    rainIntensity: 0,
    precipitation: 'none',
    fogNear: 1.5,
    fogFar: 18,
  },
  drizzle: {
    rainIntensity: 0.16,
    precipitation: 'rain',
    fogNear: 9,
    fogFar: 36,
  },
  rain: {
    rainIntensity: 1,
    precipitation: 'rain',
    fogNear: 6,
    fogFar: 30,
  },
  snow: {
    rainIntensity: 0.65,
    precipitation: 'snow',
    fogNear: 10,
    fogFar: 42,
  },
  thunderstorm: {
    rainIntensity: 1.55,
    precipitation: 'rain',
    fogNear: 4,
    fogFar: 24,
  },
};

export const DEFAULT_WEATHER_VISUALS = WEATHER_VISUALS.clear;
