const WETTING_SECONDS = 6;
const DRYING_SECONDS = 36;

export type RoadWeather = { source: string; rainRate: number | null };
export type RoadWetness = { source: string; amount: number };

export function advanceRoadWetness(prior: RoadWetness | null, weather: RoadWeather | undefined, {
  seconds,
  reducedMotion,
}: { seconds: number; reducedMotion: boolean }): RoadWetness | null {
  if (!weather || weather.rainRate === null) {
    return prior;
  }
  const { source, rainRate } = weather;
  const target = Math.sqrt(rainRate / (rainRate + 1.5));

  // The first observation estimates an already exposed road. Reduced motion
  // shows that same static estimate because the city clock is paused.
  const needsImmediateEstimate = !prior || source !== prior.source || reducedMotion;
  if (needsImmediateEstimate) {
    return { source, amount: target };
  }

  // A manual pause keeps accumulated moisture until the next city tick.
  if (prior.amount === target || seconds === 0) {
    return prior;
  }
  if (prior.amount < target) {
    return { source, amount: Math.min(target, prior.amount + seconds / WETTING_SECONDS) };
  }
  return { source, amount: Math.max(target, prior.amount - seconds / DRYING_SECONDS) };
}
