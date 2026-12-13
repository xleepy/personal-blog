import type { WeatherCondition } from '@/entities/weather';
import type { Atmosphere } from './atmosphere';

export const DESKTOP_MARCH_STEPS = 24;
const MOBILE_MARCH_STEPS = 22;

export function getSkyMarchSteps(viewportWidth: number) {
  return viewportWidth < 600 ? MOBILE_MARCH_STEPS : DESKTOP_MARCH_STEPS;
}

export function getSkyPixelBudget(condition: WeatherCondition | undefined, clouds: Atmosphere, elevation: number) {
  // Broken lower clouds are expensive to trace. Preserve fine stars, wisps and overcast texture.
  const brokenClouds = condition === 'partly-cloudy' && clouds.lowCloudCover > 0
    && Math.max(clouds.cloudCover, clouds.lowCloudCover) < 0.9;
  return brokenClouds && elevation > 0 ? 576 * 324 : 640 * 360;
}

export function getSkyTargetScale(viewportWidth: number, viewportHeight: number, pixelBudget: number) {
  return Math.min(1, Math.sqrt(pixelBudget / (viewportWidth * viewportHeight)));
}

export function getSkyTargetDimension(viewportDimension: number, scale: number) {
  return Math.max(1, Math.floor(viewportDimension * scale));
}
