import { MathUtils } from 'three';
import type { WeatherVisuals } from '../types';

export type SnowConditions = {
  source: string;
  initial: number | null;
  changePerSecond: number;
  override: number | null;
};

// Cover is a fraction of the visible ground. The forecast describes falling
// precipitation, so estimate the ground only on the first available observation.
export function getSnowConditions({ source, winter, temperature, precipitation, intensity, override }: {
  source: string;
  winter: boolean;
  temperature?: number;
  precipitation: WeatherVisuals['precipitation'];
  intensity: number;
  override: number | null;
}): SnowConditions {
  if (temperature === undefined) {
    return { source, initial: null, changePerSecond: 0, override };
  }
  const snowfall = precipitation === 'snow' ? intensity : 0;
  const rain = precipitation === 'rain' ? intensity : 0;
  const freezing = temperature <= 0;
  const startsSnowCovered = winter && freezing && rain === 0;
  const initial = startsSnowCovered ? 1 : 0;

  // Compress hours into city seconds. Wet snow sticks less as it warms up.
  // Dry frost preserves existing cover without creating new snow.
  const settling = snowfall * (1 - MathUtils.smoothstep(temperature, 0, 3)) / 45;
  const thaw = MathUtils.clamp(temperature / 6, 0, 2) / 60;
  const wash = rain / 75;
  return { source, initial, changePerSecond: settling - thaw - wash, override };
}

export function advanceSnow(previous: number | null, conditions: SnowConditions, seconds: number) {
  if (conditions.override !== null) {
    return conditions.override;
  }
  const cover = previous ?? conditions.initial;
  if (cover === null) {
    return null;
  }
  return MathUtils.clamp(cover + seconds * conditions.changePerSecond, 0, 1);
}
