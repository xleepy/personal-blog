import type { RoadWeather } from './roadWetness';

export const PUDDLE_RIPPLE_LIFETIME = 0.84;
export const PUDDLE_CLOCK_PERIOD = 64;

export type PuddleRain = {
  source: string;
  start: number;
  end: number | null;
  density: number;
};

export function advancePuddleRain(
  prior: PuddleRain | null,
  weather: RoadWeather | undefined,
  { previousSeconds, seconds, reducedMotion }: {
    previousSeconds: number;
    seconds: number;
    reducedMotion: boolean;
  },
): PuddleRain | null {
  if (!weather || reducedMotion) {
    return null;
  }
  const { source, rainRate } = weather;
  const previous = prior?.source === source ? prior : null;
  const rate = rainRate ?? 0;

  if (rate > 0) {
    const density = Math.sqrt(rate / (rate + 2));
    if (previous?.end === null) {
      return previous.density === density ? previous : { ...previous, density };
    }
    return { source, start: previousSeconds, end: null, density };
  }

  if (!previous) {
    return null;
  }
  const rainEndedAt = previous.end ?? previousSeconds;
  if (seconds - rainEndedAt >= PUDDLE_RIPPLE_LIFETIME) {
    return null;
  }

  return previous.end === rainEndedAt ? previous : { ...previous, end: rainEndedAt };
}

export function puddleImpactAges(rain: PuddleRain, seconds: number) {
  const youngest = rain.end === null ? 0 : Math.max(0, seconds - rain.end);
  const oldest = Math.min(PUDDLE_RIPPLE_LIFETIME, seconds - rain.start);
  return { youngest, oldest };
}
