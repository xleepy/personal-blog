import type { WeatherCondition } from '@/hooks/useWeather';
import type { WeatherVisuals } from '../types';

export type Outfit = 'shirt' | 'coat' | 'raincoat';
type Precipitation = WeatherVisuals['precipitation'];

const PRECIPITATION_GRIP: Record<Precipitation, number> = { none: 1, rain: 0.78, snow: 0.66 };

function getParkActivity(precipitation: Precipitation, { fog, cold }: { fog: boolean; cold: boolean }) {
  if (precipitation === 'rain') return 0.52;
  if (fog) return 0.58;
  if (precipitation === 'snow') return 0.78;
  return cold ? 0.87 : 1;
}

export function getCityAppearance({ month, latitude, temperature, condition, precipitation }: {
  month: number;
  latitude: number;
  temperature?: number;
  condition?: WeatherCondition;
  precipitation: Precipitation;
}) {
  const southernWinter = month >= 5 && month <= 7;
  const northernWinter = month === 11 || month <= 1;
  const winter = latitude < 0 ? southernWinter : northernWinter;
  const raining = precipitation === 'rain';
  const snowing = precipitation === 'snow';
  const cold = temperature === undefined ? winter : temperature <= 6;
  const freezingWinter = winter && temperature !== undefined && temperature <= 0;
  const fog = condition === 'fog';
  const grip = fog ? 0.57 : PRECIPITATION_GRIP[precipitation];
  const defaultOutfit = snowing || cold ? 'coat' : 'shirt';
  const outfit: Outfit = raining ? 'raincoat' : defaultOutfit;

  return {
    grip,
    minimumHeadlamps: fog ? 0.86 : (1 - grip) * 1.15,
    outfit,
    snowCover: snowing || (freezingWinter && !raining),
    holidaySeason: month === 11 || month === 0,
    parkActivity: getParkActivity(precipitation, { fog, cold }),
  };
}
