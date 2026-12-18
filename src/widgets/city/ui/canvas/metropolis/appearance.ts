import { MathUtils } from 'three';
import type { WeatherCondition } from '@/entities/weather';
import type { Precipitation } from '../types';

export type Outfit = 'shirt' | 'coat' | 'raincoat';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

// Shift the local calendar so each three-month group starts on a season boundary.
const SEASONS: readonly Season[] = ['winter', 'spring', 'summer', 'autumn'];

export function pedestrianActivity(daylight: number, localHour: number) {
  const morning = MathUtils.smoothstep(localHour, 4.5, 8);
  const evening = 1 - MathUtils.smoothstep(localHour, 21, 24);
  // The late-night lull follows the local clock even during a bright northern summer.
  return MathUtils.lerp(0.28, 1, morning * evening) * MathUtils.lerp(0.65, 1, daylight);
}

function outdoorConditions(precipitation: Precipitation, rainRate: number, cold: boolean) {
  if (precipitation === 'rain') {
    // Keep ordinary rain at 2 mm/h. Even drizzle leaves the benches too wet for a rest.
    const drizzle = 1 - MathUtils.smoothstep(rainRate, 0, 2);
    const downpour = MathUtils.smoothstep(rainRate, 2, 8);
    return {
      grip: 0.78 + 0.14 * drizzle - 0.17 * downpour,
      parkActivity: 0.52 + 0.08 * drizzle - 0.22 * downpour,
    };
  }
  if (precipitation === 'snow') {
    return { grip: 0.66, parkActivity: 0.78 };
  }
  return { grip: 1, parkActivity: cold ? 0.87 : 1 };
}

export function getCityAppearance({ month, latitude, temperature, condition, precipitation, rainRate = 2, windSpeed = 0 }: {
  month: number;
  latitude: number;
  temperature?: number;
  condition?: WeatherCondition;
  precipitation: Precipitation;
  rainRate?: number;
  windSpeed?: number;
}) {
  const hemisphereOffset = latitude < 0 ? 6 : 0;
  const monthsSinceDecember = (month + 1 + hemisphereOffset) % 12;
  const season = SEASONS[Math.floor(monthsSinceDecember / 3)];
  const winter = season === 'winter';
  const falling = precipitation === 'rain' && rainRate === 0 ? 'none' : precipitation;
  const raining = falling === 'rain';
  const snowing = falling === 'snow';
  const cold = temperature === undefined ? winter : temperature <= 6;
  const fog = condition === 'fog';
  const outdoors = outdoorConditions(falling, rainRate, cold);
  const grip = fog ? 0.57 : outdoors.grip;
  const parkActivity = fog && !raining ? 0.58 : outdoors.parkActivity;
  const wind = MathUtils.smoothstep(windSpeed, 18, 50);
  const defaultOutfit = snowing || cold ? 'coat' : 'shirt';
  const outfit: Outfit = raining ? 'raincoat' : defaultOutfit;

  const hot = !raining && !snowing && temperature !== undefined && temperature >= 29;
  return {
    grip,
    hot,
    snowing,
    downpour: raining && rainRate >= 5,
    wind,
    raining,
    minimumHeadlamps: fog ? 0.86 : (1 - grip) * 1.15,
    outfit,
    season,
    winter,
    holidaySeason: month === 11 || month === 0,
    parkActivity: parkActivity * (1 - 0.28 * wind),
    seekShelter: hot || (raining && (rainRate >= 2 || windSpeed >= 32)),
  };
}
