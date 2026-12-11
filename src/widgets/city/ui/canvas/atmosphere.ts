import { MathUtils } from 'three';
import type { WeatherCondition, WeatherData } from '@/entities/weather';
import { DEFAULT_WEATHER_VISUALS, WEATHER_VISUALS } from './constants';
import type { CloudProfile } from './types';

export type AtmosphericWeather = WeatherData & { manualCloudCover?: boolean };

const COVER = {
  clear: 0.04,
  'partly-cloudy': 0.42,
  overcast: 0.98,
  fog: 1,
  drizzle: 0.95,
  rain: 0.98,
  snow: 0.96,
  thunderstorm: 1,
};
const LAYERED_CONDITIONS = new Set<WeatherCondition>(['overcast', 'fog', 'drizzle', 'rain', 'snow']);
const SHOWER_CODES = [80, 81, 82, 85, 86];
const FALLBACK_RAIN_RATE: Partial<Record<WeatherCondition, number>> = { drizzle: 0.2, rain: 2, thunderstorm: 6 };

const DEFAULT_CLOUD_SHAPE = {
  cloudFlatness: 0,
  cloudRaggedness: 0,
  cloudWaves: 0,
  cloudOpticalDepth: 1,
  cloudDepth: 0.24,
};
const STRATUS_SHAPE = { cloudFlatness: 1, cloudDepth: 0.28 };
const CLOUD_SHAPES: Record<CloudProfile, Partial<typeof DEFAULT_CLOUD_SHAPE>> = {
  cumulus: {},
  cirrus: {},
  mixed: {},
  stratus: STRATUS_SHAPE,
  'stratus-fractus': { ...STRATUS_SHAPE, cloudRaggedness: 1, cloudOpticalDepth: 0.75, cloudDepth: 0.16 },
  'stratus-undulatus': { ...STRATUS_SHAPE, cloudWaves: 1 },
  'stratus-translucidus': { ...STRATUS_SHAPE, cloudOpticalDepth: 0.08, cloudDepth: 0.1 },
  stratocumulus: { cloudFlatness: 0.55, cloudWaves: 0.2, cloudDepth: 0.18 },
};

function selectCloudProfile({ lowCloudCover, highCloudCover, condition, convective }: {
  lowCloudCover: number;
  highCloudCover: number;
  condition: WeatherCondition | undefined;
  convective: boolean;
}): CloudProfile {
  // Layer coverage suggests altitude. Weather conditions help choose the cloud shape.
  const highOnly = lowCloudCover < 0.08 && highCloudCover > 0.08;
  if (highOnly) {
    return 'cirrus';
  }

  const layeredWeather = condition !== undefined && LAYERED_CONDITIONS.has(condition);
  if (!convective && layeredWeather) {
    return 'stratus';
  }

  const distinctLayers = highCloudCover > 0.25 && lowCloudCover > 0.08;
  if (distinctLayers) {
    return 'mixed';
  }

  if (!convective && lowCloudCover > 0.6) {
    return 'stratocumulus';
  }
  return 'cumulus';
}

function cloudFraction(percent?: number) {
  return percent !== undefined && Number.isFinite(percent) ? percent / 100 : undefined;
}

function getCloudLayers(weather: AtmosphericWeather | null, { cloudCover, cloudOverride, convective }: {
  cloudCover: number;
  cloudOverride: CloudProfile | 'auto';
  convective: boolean;
}) {
  if (weather && cloudOverride !== 'auto') {
    const cirrus = cloudOverride === 'cirrus';
    const mixedHighCover = cloudOverride === 'mixed' ? cloudCover * 0.65 : 0;
    return {
      cloudProfile: cloudOverride,
      lowCloudCover: cirrus ? 0 : cloudCover,
      highCloudCover: cirrus ? cloudCover : mixedHighCover,
    };
  }

  const low = cloudFraction(weather?.cloudCoverLow);
  const mid = cloudFraction(weather?.cloudCoverMid);
  const high = cloudFraction(weather?.cloudCoverHigh);
  const hasCompleteLayers = low !== undefined && mid !== undefined && high !== undefined;

  // Incomplete layers cannot establish a clear lower sky. Use total cover in that case.
  const observedLowCover = hasCompleteLayers ? Math.max(low, mid) : cloudCover;
  // Retain a substantial lower cloud body when showers and layer estimates disagree.
  const needsConvectiveBody = convective && !weather?.manualCloudCover && observedLowCover < 0.15;
  const lowCloudCover = needsConvectiveBody ? Math.max(cloudCover, 0.55) : observedLowCover;
  const highCloudCover = high ?? cloudCover * 0.2;
  const cloudProfile = selectCloudProfile({
    lowCloudCover,
    highCloudCover,
    condition: weather?.condition,
    convective,
  });
  return { cloudProfile, lowCloudCover, highCloudCover };
}

export function getAtmosphere(weather: AtmosphericWeather | null, cloudOverride: CloudProfile | 'auto' = 'auto') {
  const preset = weather ? WEATHER_VISUALS[weather.condition] : DEFAULT_WEATHER_VISUALS;

  // An unavailable observation uses a quiet neutral sky, without invented precipitation.
  const reportedCover = weather?.cloudCover;
  const fallbackCover = weather ? COVER[weather.condition] : 0.25;
  const cover = reportedCover === undefined ? fallbackCover : reportedCover / 100;
  const cloudCover = Math.max(0, Math.min(1, cover));

  const reportedShowers = weather?.weatherCode !== undefined && SHOWER_CODES.includes(weather.weatherCode);
  const convective = weather?.condition === 'thunderstorm' || reportedShowers;
  const { cloudProfile, lowCloudCover, highCloudCover } = getCloudLayers(weather, {
    cloudCover,
    cloudOverride,
    convective,
  });

  const precipitation = weather?.precipitation;
  const wetWeatherIntensity = precipitation === undefined
    ? preset.rainIntensity
    : Math.min(1.55, Math.sqrt(precipitation) * 0.8);
  const rainIntensity = preset.precipitation === 'none' ? 0 : wetWeatherIntensity;
  const forecastHasRain = weather !== null && preset.precipitation === 'rain';
  const rainRate = forecastHasRain
    ? precipitation ?? FALLBACK_RAIN_RATE[weather.condition] ?? 0
    : 0;
  const downpour = MathUtils.smoothstep(rainRate, 2, 12);
  const precipitationHaze = rainIntensity * 0.1 + downpour * 0.03;

  const isFog = weather?.condition === 'fog';
  const overcast = Math.max(0, (lowCloudCover - 0.5) * 2);
  const thin = cloudProfile === 'stratus-translucidus';
  const hazeFactor = thin ? 0.12 : 0.54;
  const lowCloudOpacity = thin ? 0.35 : 0.92;
  const fogTransmission = isFog ? 0.12 : 1;
  const cloudHorizonFade = weather?.condition === 'partly-cloudy'
    ? 0.8 * (1 - MathUtils.smoothstep(lowCloudCover, 0.75, 0.98))
    : 0;

  return {
    ...preset,
    cloudCover,
    lowCloudCover,
    highCloudCover,
    cloudHorizonFade,
    cloudProfile,
    ...DEFAULT_CLOUD_SHAPE,
    cloudDepth: convective ? 1 : DEFAULT_CLOUD_SHAPE.cloudDepth,
    ...CLOUD_SHAPES[cloudProfile],
    rainIntensity,
    rainRate,
    fogNear: MathUtils.lerp(preset.fogNear, 3.8, downpour),
    fogFar: MathUtils.lerp(preset.fogFar, 20, downpour),
    // Fog is scattering near the observer; it is independent of the cloud layer.
    skyMute: isFog ? 0.94 : Math.min(0.9, overcast * hazeFactor + precipitationHaze),
    celestialVisibility: isFog ? 0 : 1 - precipitationHaze,
    sunVisibility: (1 - lowCloudCover * lowCloudOpacity) * (1 - highCloudCover * 0.2) * fogTransmission,
    cloudOpacity: 0.75 + overcast * 0.25,
  };
}

export type Atmosphere = ReturnType<typeof getAtmosphere>;
