import type { WeatherCondition } from '@/hooks/useWeather';
import type { WeatherVisuals } from '../types';

export type Outfit = 'shirt' | 'coat' | 'raincoat';

export function getCityAppearance({ month, latitude, temperature, condition, precipitation }: {
  month: number;
  latitude: number;
  temperature?: number;
  condition?: WeatherCondition;
  precipitation: WeatherVisuals['precipitation'];
}) {
  const winter = latitude < 0 ? month >= 5 && month <= 7 : month === 11 || month <= 1;
  const raining = precipitation === 'rain';
  const snowing = precipitation === 'snow';
  const cold = temperature === undefined ? winter : temperature <= 6;
  const freezingWinter = winter && temperature !== undefined && temperature <= 0;
  const fog = condition === 'fog';
  const grip = fog ? 0.57 : snowing ? 0.66 : raining ? 0.78 : 1;
  const outfit: Outfit = raining ? 'raincoat' : snowing || cold ? 'coat' : 'shirt';

  return {
    grip,
    minimumHeadlamps: fog ? 0.86 : (1 - grip) * 1.15,
    outfit,
    snowCover: snowing || (freezingWinter && !raining),
    holidaySeason: month === 11 || month === 0,
    parkActivity: raining ? 0.52 : fog ? 0.58 : snowing ? 0.78 : cold ? 0.87 : 1,
  };
}
