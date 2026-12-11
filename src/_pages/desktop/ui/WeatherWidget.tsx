'use client';

import {
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Sun,
  Wind,
  type Icon as FeatherIcon,
} from 'react-feather';
import { useWeather, type WeatherCondition } from '@/entities/weather';

const WEATHER_DISPLAY: Record<WeatherCondition, { icon: FeatherIcon; label: string }> = {
  clear: { icon: Sun, label: 'Clear' },
  'partly-cloudy': { icon: Cloud, label: 'Partly cloudy' },
  overcast: { icon: Cloud, label: 'Overcast' },
  fog: { icon: Wind, label: 'Fog' },
  drizzle: { icon: CloudDrizzle, label: 'Drizzle' },
  rain: { icon: CloudRain, label: 'Rain' },
  snow: { icon: CloudSnow, label: 'Snow' },
  thunderstorm: { icon: CloudLightning, label: 'Thunderstorm' },
};

function weatherLabel({ weather, status, source }: ReturnType<typeof useWeather>) {
  if (!weather) {
    return status === 'unavailable' ? 'Weather unavailable' : 'Loading weather…';
  }

  const parts = [WEATHER_DISPLAY[weather.condition].label];
  if (status === 'stale') {
    parts.push('Stale');
  }
  if (status === 'refreshing') {
    parts.push('Refreshing…');
  }
  if (source === 'prague') {
    parts.push('Prague fallback');
  }

  return parts.join(' · ');
}

export default function WeatherWidget() {
  const forecast = useWeather();
  const { weather, status } = forecast;

  const Icon = weather ? WEATHER_DISPLAY[weather.condition].icon : Cloud;
  const label = weatherLabel(forecast);

  const temperature = weather ? `${Math.round(weather.temperature)}°C` : '';
  const staleMark = status === 'stale' ? '*' : '';
  const reading = temperature ? `${temperature}${staleMark}` : '—°';
  const accessibleLabel = temperature ? `${temperature} · ${label}` : label;

  return (
    <div
      className="win98-weather-tray"
      role="status"
      title={label}
      aria-label={accessibleLabel}
    >
      <Icon aria-hidden="true" size={18} />
      <span className="font-bold">{reading}</span>
      <span className="hidden truncate sm:inline">{label}</span>
    </div>
  );
}
